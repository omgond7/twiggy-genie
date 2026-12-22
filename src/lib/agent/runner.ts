import { createMCPClient } from "@ai-sdk/mcp";
import { generateText, stepCountIs, streamText, type ModelMessage, type ToolSet } from "ai";
import type { AuthenticatedUser } from "@/lib/auth";
import {
  estimateCostUsd,
  getActiveModelConfig,
  getLanguageModel,
} from "@/lib/agent/model";
import {
  buildGenieSystemPrompt,
  type PreferenceSummary,
} from "@/lib/agent/system-prompt";
import type { WeatherContext } from "@/lib/agent/weather";
import { logSecurityEvent } from "@/lib/security/audit";

export interface AgentRunContext {
  user: AuthenticatedUser;
  bearerToken: string;
  mcpUrl: string;
  messages: ModelMessage[];
  currentTurnNumber: number;
  lastPreviewTurnNumber: number | null;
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
 * Wraps the live MCP tools with an extra server-side confirmation turn-gate:
 * even if an LLM is tricked by a prompt injection into calling `place_order`
 * during the same user turn as `preview_order` (or before any preview turn),
 * this code wrapper blocks it unconditionally.
 */
function wrapMcpToolsWithTurnGate(
  rawTools: ToolSet,
  ctx: AgentRunContext,
  options: {
    onTrace?: (trace: ToolTraceRecord) => void;
    onPreview?: (confirmationId: string) => void;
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
        }

        const rawOutput = await (origExecute as (a: unknown, o: unknown) => Promise<unknown>)(
          input,
          execOptions,
        );
        const { parsed, isError } = extractTextFromMcpOutput(rawOutput);
        const durationMs = Date.now() - started;

        if (toolName === "preview_order" && !isError && parsed && typeof parsed === "object") {
          previewCalledThisTurn = true;
          const cfm = (parsed as Record<string, unknown>).confirmation_id;
          if (typeof cfm === "string") {
            options.onPreview?.(cfm);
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
    onPreview?: (confirmationId: string) => void;
    onOrderPlaced?: (order: unknown) => void;
    onCartChanged?: () => void;
  } = {},
) {
  const mcpClient = await connectUserMcpClient(ctx.mcpUrl, ctx.bearerToken);
  const rawTools = (await mcpClient.tools()) as unknown as ToolSet;
  const tools = wrapMcpToolsWithTurnGate(rawTools, ctx, callbacks);

  const model = getLanguageModel();
  const system = buildGenieSystemPrompt(ctx.user, {
    weather: ctx.weather,
    preferences: ctx.preferences,
  });

  const result = streamText({
    model,
    system,
    messages: ctx.messages,
    tools,
    stopWhen: stepCountIs(10),
    temperature: 0.2,
  });

  return {
    result,
    close: async () => {
      await mcpClient.close().catch(() => {});
    },
  };
}

/**
 * Non-streaming helper used by scripts/eval.ts to execute end-to-end intents cleanly
 * with full latency, token usage, cost, and tool trace telemetry.
 */
export async function runGenieOnce(ctx: AgentRunContext) {
  const start = Date.now();
  const traces: ToolTraceRecord[] = [];
  const mcpClient = await connectUserMcpClient(ctx.mcpUrl, ctx.bearerToken);

  try {
    const rawTools = (await mcpClient.tools()) as unknown as ToolSet;
    const tools = wrapMcpToolsWithTurnGate(rawTools, ctx, {
      onTrace: (t) => traces.push(t),
    });

    const modelConfig = getActiveModelConfig();
    const model = getLanguageModel();
    const system = buildGenieSystemPrompt(ctx.user, {
      weather: ctx.weather,
      preferences: ctx.preferences,
    });

    const res = await generateText({
      model,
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

    return {
      text,
      traces,
      latencyMs: Date.now() - start,
      inputTokens,
      outputTokens,
      costUsd: estimateCostUsd(inputTokens, outputTokens, modelConfig),
      modelId: modelConfig.modelId,
      provider: modelConfig.provider,
    };
  } finally {
    await mcpClient.close().catch(() => {});
  }
}
