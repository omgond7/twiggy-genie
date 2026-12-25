"use client";

import { useEffect, useRef, useState } from "react";
import {
  Bot,
  CloudRain,
  PlusCircle,
  Send,
  ShieldCheck,
  Sparkles,
  Sun,
  User as UserIcon,
} from "lucide-react";
import { CartPanel } from "@/components/CartPanel";
import { Navbar } from "@/components/Navbar";
import { OrderTrackerCard } from "@/components/OrderTrackerCard";
import { ToolCallTrace } from "@/components/ToolCallTrace";
import { VoiceButton } from "@/components/VoiceButton";
import type {
  AskVsActDecision,
  CartState,
  OrderRecord,
  SuggestionsPayload,
  ToolTrace,
  UserProfile,
} from "@/lib/types";

interface ChatMessageItem {
  id: string;
  role: "user" | "assistant";
  text: string;
  traces?: ToolTrace[];
  orders?: OrderRecord[];
  decision?: AskVsActDecision;
  streaming?: boolean;
}

function renderFormattedText(text: string) {
  // Clean lightweight bold/code/newline rendering without extra markdown bundle bloat
  const lines = text.split("\n");
  return lines.map((line, i) => {
    const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return (
      <span key={i}>
        {parts.map((part, j) => {
          if (part.startsWith("**") && part.endsWith("**")) {
            return (
              <strong key={j} className="font-semibold text-[#141414]">
                {part.slice(2, -2)}
              </strong>
            );
          }
          if (part.startsWith("`") && part.endsWith("`")) {
            return (
              <code
                key={j}
                className="rounded bg-[#f2ede6] px-1 py-0.5 font-mono text-[11px] text-[#c23b0a]"
              >
                {part.slice(1, -1)}
              </code>
            );
          }
          return <span key={j}>{part}</span>;
        })}
        {i < lines.length - 1 && <br />}
      </span>
    );
  });
}

export function GenieWorkspace({ initialUser }: { initialUser: UserProfile }) {
  const [user] = useState<UserProfile>(initialUser);
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [cart, setCart] = useState<CartState | null>(null);
  const [suggestions, setSuggestions] = useState<SuggestionsPayload | null>(null);
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    fetch("/api/v1/cart")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setCart(d as CartState))
      .catch(() => {});

    fetch("/api/v1/suggestions")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setSuggestions(d as SuggestionsPayload))
      .catch(() => {});
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages]);

  function speak(text: string) {
    if (!ttsEnabled || typeof window === "undefined" || !("speechSynthesis" in window)) {
      return;
    }
    const clean = text.replace(/[*`#]/g, "").slice(0, 400);
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(clean);
    utter.lang = "en-IN";
    window.speechSynthesis.speak(utter);
  }

  function startNewChat() {
    setConversationId(undefined);
    setMessages([]);
    setLiveError(null);
  }

  async function sendMessage(rawText?: string) {
    const text = (rawText ?? input).trim();
    if (!text || sending) return;
    setInput("");
    setLiveError(null);
    setSending(true);

    const userMsgId = `u_${Date.now()}`;
    const assistantMsgId = `a_${Date.now() + 1}`;
    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: "user", text },
      { id: assistantMsgId, role: "assistant", text: "", traces: [], orders: [], streaming: true },
    ]);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversation_id: conversationId, message: text }),
      });

      if (!res.ok || !res.body) {
        const errJson = await res.json().catch(() => null);
        const errMsg =
          errJson?.error?.message ?? "Failed to connect to Twiggy Genie.";
        setLiveError(errMsg);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId ? { ...m, text: errMsg, streaming: false } : m,
          ),
        );
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let currentEvent = "message";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split("\n\n");
        buffer = chunks.pop() ?? "";

        for (const chunk of chunks) {
          const lines = chunk.split("\n");
          let dataLine = "";
          currentEvent = "message";
          for (const line of lines) {
            if (line.startsWith("event:")) currentEvent = line.slice(6).trim();
            if (line.startsWith("data:")) dataLine += line.slice(5).trim();
          }
          if (!dataLine) continue;
          const payload = JSON.parse(dataLine);

          if (currentEvent === "meta" && payload.conversation_id) {
            setConversationId(payload.conversation_id);
          } else if (currentEvent === "delta" && typeof payload.text === "string") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, text: m.text + payload.text } : m,
              ),
            );
          } else if (currentEvent === "tool") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? { ...m, traces: [...(m.traces ?? []), payload as ToolTrace] }
                  : m,
              ),
            );
          } else if (currentEvent === "order") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? { ...m, orders: [...(m.orders ?? []), payload as OrderRecord] }
                  : m,
              ),
            );
          } else if (currentEvent === "cart") {
            setCart(payload as CartState);
          } else if (currentEvent === "done") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      text: payload.text || m.text,
                      decision: payload.decision as AskVsActDecision | undefined,
                      streaming: false,
                    }
                  : m,
              ),
            );
            if (payload.text) speak(payload.text);
          } else if (currentEvent === "error") {
            setLiveError(payload.message);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? { ...m, text: payload.message ?? "Error occurred.", streaming: false }
                  : m,
              ),
            );
          }
        }
      }
    } catch {
      setLiveError("Network error while streaming response.");
    } finally {
      setSending(false);
    }
  }

  const defaultPrompts = suggestions?.prompts ?? [
    "Order something spicy under ₹300 that arrives in 30 minutes",
    "Get me a light lunch",
    "Kuch spicy veg mangwa do 300 ke andar",
    "Order 10 paneer biryanis for the office",
  ];

  return (
    <div className="flex min-h-screen flex-col">
      <Navbar user={user} />

      <main className="mx-auto grid w-full max-w-[1440px] flex-1 grid-cols-1 gap-4 p-4 sm:p-6 lg:grid-cols-[1fr_360px]">
        {/* Chat Column */}
        <section className="flex h-[calc(100vh-116px)] flex-col rounded-2xl border border-[#e7dfd5] bg-white shadow-sm overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#efe9e0] px-4 py-3 sm:px-5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#fff1eb] text-[#f2541b]">
                <Sparkles className="h-4 w-4" />
              </div>
              <div>
                <h1 className="text-sm font-bold text-[#141414]">Twiggy Genie Chat</h1>
                <p className="text-[11px] text-[#7a7267]">
                  Runs over real <code className="font-mono">/mcp</code> tools • Guardrails enforced in code
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {suggestions?.weather && (
                <div className="hidden items-center gap-1.5 rounded-full bg-[#faf7f2] px-3 py-1 text-[11px] font-medium text-[#5c544b] ring-1 ring-[#e8e0d6] sm:flex">
                  {suggestions.weather.is_rainy ? (
                    <CloudRain className="h-3.5 w-3.5 text-sky-600" />
                  ) : (
                    <Sun className="h-3.5 w-3.5 text-amber-500" />
                  )}
                  <span>
                    {suggestions.weather.city}
                    {suggestions.weather.temperature_c !== null
                      ? ` ${suggestions.weather.temperature_c}°C`
                      : ""}{" "}
                    • {suggestions.weather.meal_slot}
                  </span>
                </div>
              )}
              <button
                type="button"
                onClick={startNewChat}
                className="inline-flex items-center gap-1 rounded-xl border border-[#e3dbd0] px-2.5 py-1.5 text-xs font-medium text-[#524b43] transition hover:bg-[#faf7f2]"
              >
                <PlusCircle className="h-3.5 w-3.5" />
                New chat
              </button>
            </div>
          </div>

          {/* Messages */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 space-y-5">
            {messages.length === 0 ? (
              <div className="mx-auto flex max-w-xl flex-col items-center justify-center py-8 text-center animate-fade-up">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-[#f2541b] to-[#ff8547] text-white shadow-lg shadow-[#f2541b]/25 animate-float-slow">
                  <Sparkles className="h-7 w-7" />
                </div>
                <h2 className="mt-4 text-xl font-extrabold tracking-tight text-[#141414]">
                  What are you craving, {user.name.split(" ")[0]}?
                </h2>
                <p className="mt-1.5 text-sm text-[#6b6359]">
                  {suggestions?.weather?.headline ??
                    `Order in English or Hinglish across ${user.city} — safely guarded every time.`}
                </p>

                <div className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800 ring-1 ring-emerald-200">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Active guards: <strong className="capitalize">{user.diet}</strong>
                  {user.allergens.length > 0 && ` • No ${user.allergens.join(", ")}`} • Budget ₹{user.defaultBudget}
                </div>

                <div className="mt-6 grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {defaultPrompts.map((prompt, idx) => (
                    <button
                      key={prompt}
                      type="button"
                      style={{ animationDelay: `${70 * (idx + 1)}ms` }}
                      onClick={() => sendMessage(prompt)}
                      className="rounded-xl border border-[#e7dfd5] bg-[#faf8f4] p-3 text-left text-xs font-medium text-[#2f2b26] transition duration-200 hover:-translate-y-0.5 hover:border-[#f2541b] hover:bg-[#fff5f0] hover:shadow-sm active:scale-[0.98] animate-fade-up"
                    >
                      &ldquo;{prompt}&rdquo;
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex gap-3 animate-fade-up ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                >
                  {msg.role === "assistant" && (
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#fff1eb] text-[#f2541b]">
                      <Bot className="h-4 w-4" />
                    </div>
                  )}

                  <div
                    className={`max-w-[85%] sm:max-w-[78%] ${
                      msg.role === "user"
                        ? "rounded-2xl rounded-tr-sm bg-[#f2541b] px-4 py-2.5 text-sm text-white shadow-sm"
                        : "w-full space-y-2"
                    }`}
                  >
                    {msg.role === "assistant" &&
                      ((msg.traces && msg.traces.length > 0) || msg.decision) && (
                        <ToolCallTrace traces={msg.traces ?? []} decision={msg.decision} />
                      )}

                    {msg.role === "user" ? (
                      <p className="leading-relaxed">{msg.text}</p>
                    ) : (
                      <div className="rounded-2xl rounded-tl-sm border border-[#ece5db] bg-[#fcfaf7] px-4 py-3 text-sm leading-relaxed text-[#24211e]">
                        {msg.text ? (
                          renderFormattedText(msg.text)
                        ) : msg.streaming ? (
                          <div className="space-y-2">
                            <span className="inline-flex items-center gap-1.5 text-xs text-[#8a8074]">
                              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#f2541b]" />
                              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#f2541b] [animation-delay:0.15s]" />
                              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#f2541b] [animation-delay:0.3s]" />
                              Searching menus &amp; checking safety guards...
                            </span>
                            <div className="h-2 w-48 rounded-full animate-shimmer" />
                          </div>
                        ) : null}
                      </div>
                    )}

                    {/* Interactive Quick-Confirm Order Preview Card (wires straight into honest user turns) */}
                    {msg.role === "assistant" &&
                      !msg.streaming &&
                      msg.traces &&
                      (() => {
                        const previewTrace = [...msg.traces]
                          .reverse()
                          .find((t) => t.toolName === "preview_order" && !t.isError);
                        if (!previewTrace || !previewTrace.result || typeof previewTrace.result !== "object") {
                          return null;
                        }
                        const p = previewTrace.result as {
                          confirmation_id?: string;
                          restaurant?: { name?: string };
                          total?: number;
                          estimated_eta_minutes?: number;
                          requires_high_value_ack?: boolean;
                        };
                        if (!p.confirmation_id || !cart?.active_confirmation_id) return null;
                        if (cart.active_confirmation_id !== p.confirmation_id) return null;
                        return (
                          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs animate-scale-in">
                            <div>
                              <p className="font-bold text-emerald-900">
                                Preview ready • {p.restaurant?.name ?? "Order"} • ₹{p.total}
                              </p>
                              <p className="text-[11px] text-emerald-700">
                                ~{p.estimated_eta_minutes} min ETA • Token{" "}
                                <code className="font-mono">{p.confirmation_id.slice(0, 12)}…</code>
                                {p.requires_high_value_ack ? " • >₹2,000 extra confirm required" : ""}
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={sending}
                                onClick={() =>
                                  sendMessage(
                                    p.requires_high_value_ack
                                      ? `Yes, I explicitly confirm placing this high-value order for ₹${p.total}.`
                                      : "Yes, please place the order.",
                                  )
                                }
                                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                              >
                                {p.requires_high_value_ack ? `Confirm ₹${p.total}` : "Yes, Place Order"}
                              </button>
                              <button
                                type="button"
                                disabled={sending}
                                onClick={() => sendMessage("Actually, swap something in my cart.")}
                                className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                              >
                                Modify
                              </button>
                            </div>
                          </div>
                        );
                      })()}

                    {msg.orders &&
                      msg.orders.map((order) => (
                        <OrderTrackerCard key={order.order_id} initialOrder={order} />
                      ))}
                  </div>

                  {msg.role === "user" && (
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#f1ece4] text-[#554e46]">
                      <UserIcon className="h-4 w-4" />
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          {/* Input Bar */}
          <div className="border-t border-[#efe9e0] bg-[#fffdfa] p-3 sm:p-4">
            {liveError && (
              <p className="mb-2 rounded-lg bg-red-50 px-3 py-1.5 text-xs text-red-700 ring-1 ring-red-200">
                {liveError}
              </p>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage();
              }}
              className="flex items-center gap-2"
            >
              <VoiceButton
                onTranscript={(t) => sendMessage(t)}
                ttsEnabled={ttsEnabled}
                onToggleTts={() => setTtsEnabled((v) => !v)}
                disabled={sending}
              />
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Try: 'spicy veg under ₹300, no peanuts' or 'make it two'..."
                className="flex-1 rounded-xl border border-[#dfd7cc] bg-white px-4 py-2.5 text-sm text-[#141414] placeholder-[#9c9286] outline-none transition focus:border-[#f2541b] focus:ring-2 focus:ring-[#f2541b]/15"
              />
              <button
                type="submit"
                disabled={sending || input.trim().length === 0}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#f2541b] px-4 text-sm font-semibold text-white transition hover:bg-[#d9430d] disabled:opacity-40"
              >
                <Send className="h-4 w-4" />
                <span className="hidden sm:inline">Send</span>
              </button>
            </form>
          </div>
        </section>

        {/* Live Cart Sidebar */}
        <div className="h-[calc(100vh-116px)] lg:sticky lg:top-20">
          <CartPanel
            cart={cart}
            onCartUpdated={setCart}
            onOrderPlaced={(order) => {
              setMessages((prev) => [
                ...prev,
                {
                  id: `o_${Date.now()}`,
                  role: "assistant",
                  text: `Order **${order.order_id}** placed from **${order.restaurant.name}** for **₹${order.total}**! Live tracking is active below.`,
                  orders: [order],
                },
              ]);
            }}
            onAskConfirm={(text) => sendMessage(text)}
          />
        </div>
      </main>
    </div>
  );
}
