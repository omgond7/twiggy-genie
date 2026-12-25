import { randomUUID } from "crypto";
import type { ModelMessage } from "ai";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { chatConversations, chatMessages } from "@/db/schema";
import { isAnyLlmConfigured, isFailoverWorthyError } from "@/lib/agent/model";
import {
  deriveAskVsActDecision,
  runGenieStream,
  type ToolTraceRecord,
} from "@/lib/agent/runner";
import { getCityWeatherContext } from "@/lib/agent/weather";
import { authenticateRequest } from "@/lib/auth";
import { getCartForUser } from "@/lib/commerce/cart";
import { getUserPreferences } from "@/lib/commerce/orders";
import { jsonError } from "@/lib/http";
import { logSecurityEvent } from "@/lib/security/audit";
import { assertRateLimit } from "@/lib/security/rate-limit";
import {
  detectUserInjectionAttempt,
  verifyOutputCompliance,
} from "@/lib/security/sanitizer";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ChatRequestSchema = z.object({
  conversation_id: z.string().optional(),
  message: z.string().min(1).max(2000),
});

interface StoredParts {
  text: string;
  traces?: ToolTraceRecord[];
  orders?: unknown[];
}

export async function POST(req: Request) {
  let authUser;
  let bearerToken;
  try {
    const auth = await authenticateRequest(req);
    authUser = auth.user;
    bearerToken = auth.token;
  } catch (err) {
    return jsonError(err);
  }

  let parsed;
  try {
    assertRateLimit(req, "chat", 45, 60_000, authUser.id);
    parsed = ChatRequestSchema.parse(await req.json());
  } catch (err) {
    return jsonError(err);
  }

  // Audit direct prompt-injection attempts for security telemetry (never crashes chat)
  const userInjection = detectUserInjectionAttempt(parsed.message);
  if (userInjection.flagged) {
    await logSecurityEvent(
      "USER_INJECTION_ATTEMPT",
      "agent",
      { reasons: userInjection.reasons, message_length: parsed.message.length },
      authUser.id,
    );
  }

  if (!isAnyLlmConfigured()) {
    return new Response(
      JSON.stringify({
        error: {
          code: "INTERNAL_ERROR",
          message:
            "No LLM API key configured on the server. Set GEMINI_API_KEY, GROQ_API_KEY, or OPENROUTER_API_KEY in .env.local.",
        },
      }),
      { status: 503, headers: { "Content-Type": "application/json" } },
    );
  }

  // Load or create conversation
  let conv;
  if (parsed.conversation_id) {
    const [found] = await db
      .select()
      .from(chatConversations)
      .where(
        and(
          eq(chatConversations.id, parsed.conversation_id),
          eq(chatConversations.userId, authUser.id),
        ),
      )
      .limit(1);
    conv = found;
  }

  if (!conv) {
    const title = parsed.message.trim().slice(0, 60);
    const [created] = await db
      .insert(chatConversations)
      .values({
        id: `conv_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
        userId: authUser.id,
        title: title.length > 0 ? title : "New order chat",
      })
      .returning();
    conv = created;
  }

  const nextTurnNumber = conv.turnCount + 1;
  const historyRows = await db
    .select()
    .from(chatMessages)
    .where(eq(chatMessages.conversationId, conv.id))
    .orderBy(asc(chatMessages.createdAt));

  // Persist user message immediately
  await db.insert(chatMessages).values({
    id: `msg_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
    conversationId: conv.id,
    role: "user",
    partsJson: { text: parsed.message } satisfies StoredParts,
    turnNumber: nextTurnNumber,
  });

  await db
    .update(chatConversations)
    .set({ turnCount: nextTurnNumber, updatedAt: new Date() })
    .where(eq(chatConversations.id, conv.id));

  // Reconstruct clean model conversation history WITH structured dish/cart/confirmation IDs
  // and detect whether the most recent preview requires high-value second confirmation.
  const modelMessages: ModelMessage[] = [];
  let lastPreviewRequiresHighValueAck = false;
  let lastPreviewTotalInr: number | null = null;

  for (const row of historyRows.slice(-16)) {
    const parts = row.partsJson as StoredParts;
    if (!parts?.text) continue;
    let content = parts.text;
    if (row.role === "assistant" && parts.traces && parts.traces.length > 0) {
      const compactSummary = parts.traces
        .filter((t) => !t.isError)
        .map((t) => {
          if (t.result && typeof t.result === "object") {
            const r = t.result as Record<string, unknown>;
            if (t.toolName === "preview_order") {
              lastPreviewRequiresHighValueAck = r.requires_high_value_ack === true;
              lastPreviewTotalInr = typeof r.total === "number" ? r.total : null;
              return `[preview_order confirmation_id=${r.confirmation_id} total=${r.total} requires_high_value_ack=${r.requires_high_value_ack}]`;
            }
            if (t.toolName === "place_order") {
              lastPreviewRequiresHighValueAck = false;
              lastPreviewTotalInr = null;
              return `[place_order order_id=${r.order_id} status=${r.status} total=${r.total}]`;
            }
            if (
              (t.toolName === "add_to_cart" || t.toolName === "update_cart_item" || t.toolName === "view_cart") &&
              Array.isArray(r.items)
            ) {
              const itemsBrief = (r.items as Array<Record<string, unknown>>)
                .map((i) => `${i.dish_id}:${i.name}x${i.quantity}@₹${i.unit_price}`)
                .join(", ");
              const rest = (r.restaurant as Record<string, unknown> | null)?.id ?? "none";
              return `[${t.toolName} restaurant=${rest} total=₹${r.total} items=(${itemsBrief})]`;
            }
            if (t.toolName === "clear_cart") {
              return "[clear_cart empty=true]";
            }
          }
          return `[${t.toolName} ok]`;
        })
        .join(" ");
      if (compactSummary) {
        content = `${content}\n${compactSummary}`;
      }
    }
    modelMessages.push({
      role: row.role === "user" ? "user" : "assistant",
      content,
    });
  }
  modelMessages.push({ role: "user", content: parsed.message });

  const origin = new URL(req.url).origin;
  const mcpUrl = `${origin}/mcp`;

  const [weather, preferences] = await Promise.all([
    getCityWeatherContext(authUser.city).catch(() => null),
    getUserPreferences(authUser).catch(() => null),
  ]);

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        try {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
          );
        } catch {
          // stream already closed
        }
      };

      send("meta", {
        conversation_id: conv.id,
        turn_number: nextTurnNumber,
      });

      const traces: ToolTraceRecord[] = [];
      const placedOrders: unknown[] = [];
      const pendingCartPushes: Array<Promise<void>> = [];
      let assistantText = "";
      let newPreviewConfirmationId: string | null = null;
      let closeMcp: (() => Promise<void>) | null = null;

      try {
        const run = await runGenieStream(
          {
            user: authUser,
            bearerToken,
            mcpUrl,
            messages: modelMessages,
            currentTurnNumber: nextTurnNumber,
            lastPreviewTurnNumber: conv.lastPreviewTurnNumber,
            lastPreviewRequiresHighValueAck,
            lastPreviewTotalInr,
            currentUserMessage: parsed.message,
            weather,
            preferences,
          },
          {
            onTrace: (trace) => {
              traces.push(trace);
              send("tool", trace);
            },
            onPreview: (meta) => {
              newPreviewConfirmationId = meta.confirmationId;
            },
            onOrderPlaced: (order) => {
              placedOrders.push(order);
              send("order", order);
            },
            onCartChanged: () => {
              const p = getCartForUser(authUser)
                .then((cart) => send("cart", cart))
                .catch(() => {});
              pendingCartPushes.push(p);
            },
          },
        );
        closeMcp = run.close;

        // Stream with transparent multi-provider failover if primary fails before emitting tokens
        let streamSucceeded = false;
        let lastStreamErr: unknown;
        for (let idx = 0; idx < run.candidateCount; idx += 1) {
          const active = idx === 0 ? { result: run.result, config: run.modelConfig } : run.retryWithCandidate(idx);
          let emittedAnyDelta = false;
          try {
            for await (const part of active.result.fullStream) {
              if (part.type === "text-delta") {
                const delta = typeof part.text === "string" ? part.text : "";
                if (delta) {
                  emittedAnyDelta = true;
                  assistantText += delta;
                  send("delta", { text: delta });
                }
              }
            }
            streamSucceeded = true;
            break;
          } catch (streamErr) {
            lastStreamErr = streamErr;
            if (!emittedAnyDelta && idx < run.candidateCount - 1 && isFailoverWorthyError(streamErr)) {
              console.warn(`[chat-failover] ${active.config.provider} failed, retrying fallback provider`);
              continue;
            }
            throw streamErr;
          }
        }
        if (!streamSucceeded && lastStreamErr) throw lastStreamErr;

        // Ensure all in-flight cart SSE updates finish before emitting `done`
        await Promise.allSettled(pendingCartPushes);

        const rawFinalText =
          assistantText.trim() ||
          "Done! Check the tool results above for details, or tell me if you'd like a close safe alternative.";
        const compliance = verifyOutputCompliance(rawFinalText);
        if (!compliance.safe) {
          await logSecurityEvent(
            "OUTPUT_COMPLIANCE_FLAG",
            "agent",
            { violations: compliance.violations },
            authUser.id,
          );
        }

        const decision = deriveAskVsActDecision(traces, compliance.cleanedText);

        // Persist assistant response & update preview turn tracker
        const stored: StoredParts = {
          text: compliance.cleanedText,
          traces,
          orders: placedOrders,
        };
        await db.insert(chatMessages).values({
          id: `msg_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
          conversationId: conv.id,
          role: "assistant",
          partsJson: stored,
          turnNumber: nextTurnNumber,
        });

        const convUpdates: Record<string, unknown> = { updatedAt: new Date() };
        if (newPreviewConfirmationId) {
          convUpdates.lastPreviewTurnNumber = nextTurnNumber;
          convUpdates.lastPreviewConfirmationId = newPreviewConfirmationId;
        }
        if (placedOrders.length > 0) {
          convUpdates.lastPreviewTurnNumber = null;
          convUpdates.lastPreviewConfirmationId = null;
        }
        await db
          .update(chatConversations)
          .set(convUpdates)
          .where(eq(chatConversations.id, conv.id));

        const latestCart = await getCartForUser(authUser).catch(() => null);
        if (latestCart) send("cart", latestCart);
        send("done", {
          conversation_id: conv.id,
          text: stored.text,
          traces,
          orders: placedOrders,
          decision,
        });
      } catch (err) {
        console.error("[chat-stream-error]", err);
        send("error", {
          message:
            err instanceof Error
              ? err.message
              : "Something went wrong while running Twiggy Genie.",
        });
      } finally {
        if (closeMcp) await closeMcp();
        try {
          controller.close();
        } catch {
          // already closed
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
