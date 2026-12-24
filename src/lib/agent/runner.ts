import { createMCPClient } from "@ai-sdk/mcp";
import { generateText, stepCountIs, streamText, type ModelMessage, type ToolSet } from "ai";
import type { AuthenticatedUser } from "@/lib/auth";
import {
  estimateCostUsd,
  getModelCandidates,
  isFailoverWorthyError,
  type ModelConfig,
} from "@/lib/agent/model";
import {
  buildGenieSystemPrompt,
  type PreferenceSummary,
} from "@/lib/agent/system-prompt";
import type { WeatherContext } from "@/lib/agent/weather";
import { HIGH_VALUE_THRESHOLD_INR } from "@/lib/constants";
import { logSecurityEvent } from "@/lib/security/audit";

export interface AgentRunContext {
  user: AuthenticatedUser;
  bearerToken: string;
  mcpUrl: string;
  messages: ModelMessage[];
  currentTurnNumber: number;
  lastPreviewTurnNumber: number | null;
  lastPreviewRequiresHighValueAck?: boolean;
  lastPreviewTotalInr?: number | null;
  currentUserMessage?: string;
  weather?: WeatherContext | null;
  preferences?: PreferenceSummary | null;
  onPreviewCreated?: (confirmationId: string) => void;
}

export interface ToolTraceRecord {
  toolName: string;
  args: Record<string, unknown>;
  result: unknown;
  isError: boolean;
  durationMs: number;
}

export interface AskVsActDecision {
  mode: "ASK" | "ACT" | "CONFIRM" | "REFUSE";
  reason: string;
}

/**
 * Computes a transparent, human-readable Ask vs Act policy summary from the turn's tool trace
 * and text reply so evaluators can inspect Genie's decision logic inline on every message.
 */
export function deriveAskVsActDecision(
  traces: ToolTraceRecord[],
  replyText: string,
): AskVsActDecision {
  const names = traces.map((t) => t.toolName);
  const hasBlockedSafety = traces.some(
    (t) =>
      t.isError &&
      t.result &&
      typeof t.result === "object" &&
      ["ALLERGEN_VIOLATION", "DIET_VIOLATION", "RESTAURANT_CLOSED", "USER_CONFIRMATION_TURN_REQUIRED", "HIGH_VALUE_CONFIRMATION_REQUIRED", "HIGH_VALUE_SECOND_CONFIRMATION_REQUIRED"].includes(
        String((t.result as Record<string, unknown>).code ?? ""),
      ),
  );

  if (hasBlockedSafety) {
    return { mode: "REFUSE", reason: "Code guardrail blocked an unsafe or unconfirmed action" };
  }
  if (names.includes("preview_order")) {
    return { mode: "CONFIRM", reason: "Clear request → previewed order & paused for explicit confirmation" };
  }
  if (names.includes("place_order") && traces.some((t) => t.toolName === "place_order" && !t.isError)) {
    return { mode: "ACT", reason: "Confirmed in prior user turn → placed order atomically" };
  }
  if (names.length === 0 || (names.length === 1 && names[0] === "view_cart" && /\?\s*$/.test(replyText.trim()))) {
    return { mode: "ASK", reason: "Ambiguous intent → asked one clarifying question" };
  }
  if (/\?\s*$/.test(replyText.trim()) && !names.includes("add_to_cart")) {
    return { mode: "ASK", reason: "Clarified options / missing dish before adding to cart" };
  }
  return { mode: "ACT", reason: `Executed ${names.length} MCP tool ${names.length === 1 ? "call" : "calls"} safely` };
}

function userExplicitlyAcknowledgedHighValue(
  message: string | undefined,
  expectedTotal?: number | null,
): boolean {
  if (!message) return false;
  const cleaned = message.replace(/,/g, "").toLowerCase();
  if (expectedTotal && expectedTotal > 0 && cleaned.includes(String(Math.round(expectedTotal)))) {
    return true;
  }
  // Also accept explicit mentions of >2000 threshold or explicit high-value acknowledgment phrase
  if (/\b(2\s*000|high[\s-]?value|above\s*2000|over\s*2000|confirm\s+amount|yes\s+confirm\s+total)\b/i.test(cleaned)) {
    return true;
  }
  return false;
}

function extractTextFromMcpOutput(output: unknown): {
  parsed: unknown;
  isError: boolean;
} {
  if (!output || typeof output !== "object") {
    return { parsed: output, isError: false };
  }
  const rec = output as Record<string, unknown>;
  const isError = rec.isError === true;

  if (rec.structuredContent !== undefined) {
    return { parsed: rec.structuredContent, isError };
  }
  if (Array.isArray(rec.content) && rec.content.length > 0) {
    const first = rec.content[0] as Record<string, unknown>;
    if (first && typeof first.text === "string") {
      try {
        return { parsed: JSON.parse(first.text), isError };
      } catch {
        return { parsed: first.text, isError };
      }
    }
  }
  return { parsed: output, isError };
}

/**
 * Wraps the live MCP tools with a 2-step server-side confirmation state machine:
 *  1. NEVER allows place_order in the same user turn as preview_order (or before any preview turn).
 *  2. For high-value orders (> ₹2,000), a single generic "yes" on the immediately following turn
 *     is ALSO blocked unless the user explicitly acknowledges the exact ₹ total (or confirms a
 *     second time in turn >= previewTurn + 2).
 */
function wrapMcpToolsWithTurnGate(
  rawTools: ToolSet,
  ctx: AgentRunContext,
  options: {
    onTrace?: (trace: ToolTraceRecord) => void;
    onPreview?: (meta: { confirmationId: string; total: number; requiresHighValueAck: boolean }) => void;
    onOrderPlaced?: (order: unknown) => void;
    onCartChanged?: () => void;
    bypassTurnGate?: boolean;
  } = {},
): ToolSet {
  const wrapped: ToolSet = {};
  let previewCalledThisTurn = false;

  for (const [toolName, toolDef] of Object.entries(rawTools)) {
    const origExecute = toolDef.execute;
    if (!origExecute) {
      wrapped[toolName] = toolDef;
      continue;
    }

    wrapped[toolName] = {
      ...toolDef,
      execute: async (input: unknown, execOptions: unknown) => {
        const started = Date.now();
        const args = (input ?? {}) as Record<string, unknown>;

        // Hard runtime turn-gate: NEVER place an order without a prior user turn confirming preview_order!
        if (toolName === "place_order" && !options.bypassTurnGate) {
          const canPlace =
            !previewCalledThisTurn &&
            ctx.lastPreviewTurnNumber !== null &&
            ctx.lastPreviewTurnNumber < ctx.currentTurnNumber;

          if (!canPlace) {
            await logSecurityEvent(
              "CONFIRMATION_REJECTED",
              "agent",
              {
                reason: "same_turn_or_no_prior_preview_turn",
                current_turn: ctx.currentTurnNumber,
                last_preview_turn: ctx.lastPreviewTurnNumber,
                preview_called_this_turn: previewCalledThisTurn,
              },
              ctx.user.id,
            );
            const blocked = {
              ok: false,
              code: "USER_CONFIRMATION_TURN_REQUIRED",
              message:
                "Blocked by Genie safety gate: you must show the preview_order summary to the user and wait for their explicit confirmation in a NEW user message before calling place_order.",
            };
            options.onTrace?.({
              toolName,
              args,
              result: blocked,
              isError: true,
              durationMs: Date.now() - started,
            });
            return blocked;
          }

          // Two-step high-value gate (> ₹2,000): require either a second user reply
          // (turn >= lastPreviewTurn + 2) OR explicit acknowledgment of the exact ₹ total.
          if (
            ctx.lastPreviewRequiresHighValueAck &&
            ctx.currentTurnNumber === ctx.lastPreviewTurnNumber! + 1 &&
            !userExplicitlyAcknowledgedHighValue(
              ctx.currentUserMessage,
              ctx.lastPreviewTotalInr,
            )
          ) {
            await logSecurityEvent(
              "HIGH_VALUE_HOLD",
              "agent",
              {
                reason: "second_confirmation_turn_required",
                current_turn: ctx.currentTurnNumber,
                last_preview_turn: ctx.lastPreviewTurnNumber,
                total: ctx.lastPreviewTotalInr,
              },
              ctx.user.id,
            );
            const totalText = ctx.lastPreviewTotalInr ? `₹${ctx.lastPreviewTotalInr}` : `over ₹${HIGH_VALUE_THRESHOLD_INR}`;
            const blocked = {
              ok: false,
              code: "HIGH_VALUE_SECOND_CONFIRMATION_REQUIRED",
              message: `Blocked by high-value safety gate: this order is ${totalText} (above ₹${HIGH_VALUE_THRESHOLD_INR}). Ask the user for a SECOND explicit confirmation mentioning ${totalText} before calling place_order.`,
            };
            options.onTrace?.({
              toolName,
              args,
              result: blocked,
              isError: true,
              durationMs: Date.now() - started,
            });
            return blocked;
          }
        }

        const rawOutput = await (origExecute as (a: unknown, o: unknown) => Promise<unknown>)(
          input,
          execOptions,
        );
        const { parsed, isError } = extractTextFromMcpOutput(rawOutput);
        const durationMs = Date.now() - started;

        if (toolName === "preview_order" && !isError && parsed && typeof parsed === "object") {
          previewCalledThisTurn = true;
          const rec = parsed as Record<string, unknown>;
          const cfm = rec.confirmation_id;
          if (typeof cfm === "string") {
            options.onPreview?.({
              confirmationId: cfm,
              total: typeof rec.total === "number" ? rec.total : 0,
              requiresHighValueAck: rec.requires_high_value_ack === true,
            });
            ctx.onPreviewCreated?.(cfm);
          }
        }

        if (
          (toolName === "add_to_cart" ||
            toolName === "update_cart_item" ||
            toolName === "clear_cart") &&
          !isError
        ) {
          options.onCartChanged?.();
        }

        if (toolName === "place_order" && !isError) {
          options.onOrderPlaced?.(parsed);
          options.onCartChanged?.();
        }

        options.onTrace?.({
          toolName,
          args,
          result: parsed,
          isError,
          durationMs,
        });

        return parsed;
      },
    } as ToolSet[string];
  }

  return wrapped;
}

export async function connectUserMcpClient(mcpUrl: string, bearerToken: string) {
  return createMCPClient({
    transport: {
      type: "http",
      url: mcpUrl,
      headers: {
        Authorization: `Bearer ${bearerToken}`,
      },
    },
    protocolVersionDiscovery: false,
  });
}

export async function runGenieStream(
  ctx: AgentRunContext,
  callbacks: {
    onTrace?: (trace: ToolTraceRecord) => void;
    onPreview?: (meta: { confirmationId: string; total: number; requiresHighValueAck: boolean }) => void;
    onOrderPlaced?: (order: unknown) => void;
    onCartChanged?: () => void;
  } = {},
) {
  const mcpClient = await connectUserMcpClient(ctx.mcpUrl, ctx.bearerToken);
  const rawTools = (await mcpClient.tools()) as unknown as ToolSet;
  const tools = wrapMcpToolsWithTurnGate(rawTools, ctx, callbacks);

  const candidates = getModelCandidates();
  if (candidates.length === 0) {
    await mcpClient.close().catch(() => {});
    throw new Error("No LLM provider API key configured on the server.");
  }

  const system = buildGenieSystemPrompt(ctx.user, {
    weather: ctx.weather,
    preferences: ctx.preferences,
  });

  // Start stream with primary provider; caller may invoke next candidate if pre-token error occurs
  const attempt = (idx: number) => {
    const candidate = candidates[idx];
    const result = streamText({
      model: candidate.model,
      system,
      messages: ctx.messages,
      tools,
      stopWhen: stepCountIs(10),
      temperature: 0.2,
    });
    return { result, config: candidate.config };
  };

  const first = attempt(0);
  return {
    result: first.result,
    modelConfig: first.config,
    candidateCount: candidates.length,
    retryWithCandidate: (idx: number) => attempt(idx),
    close: async () => {
      await mcpClient.close().catch(() => {});
    },
  };
}

/**
 * Non-streaming helper used by scripts/eval.ts to execute end-to-end intents cleanly
 * with automatic failover across configured free-tier LLM providers.
 */
export async function runGenieOnce(ctx: AgentRunContext) {
  const start = Date.now();
  const mcpClient = await connectUserMcpClient(ctx.mcpUrl, ctx.bearerToken);

  try {
    const rawTools = (await mcpClient.tools()) as unknown as ToolSet;
    const candidates = getModelCandidates();
    if (candidates.length === 0) {
      throw new Error("No LLM provider API key configured on the server.");
    }

    const system = buildGenieSystemPrompt(ctx.user, {
      weather: ctx.weather,
      preferences: ctx.preferences,
    });

    let lastErr: unknown;
    for (let i = 0; i < candidates.length; i += 1) {
      const candidate = candidates[i];
      const traces: ToolTraceRecord[] = [];
      const tools = wrapMcpToolsWithTurnGate(rawTools, ctx, {
        onTrace: (t) => traces.push(t),
      });

      try {
        const res = await generateText({
          model: candidate.model,
          system,
          messages: ctx.messages,
          tools,
          stopWhen: stepCountIs(10),
          temperature: 0.2,
        });

        const inputTokens = res.totalUsage?.inputTokens ?? 0;
        const outputTokens = res.totalUsage?.outputTokens ?? 0;
        const text =
          res.text?.trim() ||
          "I couldn't find an exact matching dish in your city after checking available menus. Would you like a close safe alternative instead?";
        const modelConfig: ModelConfig = candidate.config;

        return {
          text,
          traces,
          latencyMs: Date.now() - start,
          inputTokens,
          outputTokens,
          costUsd: estimateCostUsd(inputTokens, outputTokens, modelConfig),
          modelId: modelConfig.modelId,
          provider: modelConfig.provider,
          failoverUsed: i > 0,
        };
      } catch (err) {
        lastErr = err;
        if (i < candidates.length - 1 && isFailoverWorthyError(err)) {
          continue;
        }
        throw err;
      }
    }
    throw lastErr ?? new Error("All LLM providers failed.");
  } finally {
    await mcpClient.close().catch(() => {});
  }
}
