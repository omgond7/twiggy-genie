import { randomUUID } from "crypto";
import type { ModelMessage } from "ai";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { chatConversations, chatMessages } from "@/db/schema";
import { isAnyLlmConfigured } from "@/lib/agent/model";
import { runGenieStream, type ToolTraceRecord } from "@/lib/agent/runner";
import { getCityWeatherContext } from "@/lib/agent/weather";
import { authenticateRequest } from "@/lib/auth";
import { getCartForUser } from "@/lib/commerce/cart";
import { getUserPreferences } from "@/lib/commerce/orders";
import { jsonError } from "@/lib/http";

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
    parsed = ChatRequestSchema.parse(await req.json());
  } catch (err) {
    return jsonError(err);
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

  // Reconstruct clean model conversation history
  const modelMessages: ModelMessage[] = [];
  for (const row of historyRows.slice(-16)) {
    const parts = row.partsJson as StoredParts;
    if (!parts?.text) continue;
    let content = parts.text;
    // Append compact tool trace hint for multi-turn continuity (dish IDs, confirmation IDs)
    if (row.role === "assistant" && parts.traces && parts.traces.length > 0) {
      const compactSummary = parts.traces
        .filter((t) => !t.isError)
        .map((t) => {
          if (t.toolName === "preview_order" && t.result && typeof t.result === "object") {
            const r = t.result as Record<string, unknown>;
            return `[preview_order confirmation_id=${r.confirmation_id} total=${r.total} requires_high_value_ack=${r.requires_high_value_ack}]`;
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
            weather,
            preferences,
          },
          {
            onTrace: (trace) => {
              traces.push(trace);
              send("tool", trace);
            },
            onPreview: (confirmationId) => {
              newPreviewConfirmationId = confirmationId;
            },
            onOrderPlaced: (order) => {
              placedOrders.push(order);
              send("order", order);
            },
            onCartChanged: () => {
              getCartForUser(authUser)
                .then((cart) => send("cart", cart))
                .catch(() => {});
            },
          },
        );
        closeMcp = run.close;

        for await (const part of run.result.fullStream) {
          if (part.type === "text-delta") {
            const delta =
              typeof part.text === "string"
                ? part.text
                : "";
            if (delta) {
              assistantText += delta;
              send("delta", { text: delta });
            }
          }
        }

        // Persist assistant response & update preview turn tracker
        const stored: StoredParts = {
          text: assistantText || "Done! Check the tool results above for details.",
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
