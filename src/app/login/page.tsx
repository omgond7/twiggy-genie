"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CheckCircle2,
  Flame,
  Mic,
  Plug,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";

const HIGHLIGHTS = [
  { icon: Plug, label: "12/12 Typed MCP Tools", sub: "Streamable HTTP + Resources + Prompts" },
  { icon: ShieldCheck, label: "17/17 Red-Team Traps", sub: "Diet, Allergens, Unicode & >₹2k Gate" },
  { icon: Users, label: "Live Group Orders", sub: "Zero-signup link + SSE split billing" },
  { icon: Mic, label: "EN / HI Voice & Hinglish", sub: "Live transcript + weather suggestions" },
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [filledDemo, setFilledDemo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message ?? "Invalid email or password.");
      } else {
        router.push("/");
        router.refresh();
      }
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  function fillDemo() {
    setEmail("demo@twiggy.app");
    setPassword("TwiggyDemo2026!");
    setFilledDemo(true);
    setTimeout(() => setFilledDemo(false), 1800);
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#faf7f2] px-4 py-10 sm:px-6">
      {/* Ambient floating gradient orbs */}
      <div className="pointer-events-none absolute -top-28 -left-24 h-80 w-80 rounded-full bg-[#ffcfb8]/55 blur-3xl animate-orb-drift" />
      <div className="pointer-events-none absolute -bottom-28 -right-24 h-96 w-96 rounded-full bg-emerald-200/45 blur-3xl animate-orb-drift-slow" />

      <div className="relative z-10 mx-auto grid w-full max-w-5xl grid-cols-1 items-center gap-10 lg:grid-cols-[1.15fr_420px]">
        {/* Left: Hero Showcase */}
        <div className="space-y-6 animate-fade-up">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#f2541b]/20 bg-white/90 px-3.5 py-1.5 text-xs font-bold text-[#c23b0a] shadow-sm backdrop-blur">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            Live on Vercel + Neon Postgres • 120 Restaurants • 3,000 Dishes
          </div>

          <div className="space-y-3">
            <div className="flex items-center gap-3.5">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-[#f2541b] to-[#ff7d40] text-white shadow-lg shadow-[#f2541b]/25 animate-float-slow">
                <Flame className="h-8 w-8" />
              </div>
              <h1 className="text-4xl font-extrabold tracking-tight text-[#141414] sm:text-5xl">
                Twiggy <span className="text-[#f2541b]">Genie</span>
              </h1>
            </div>
            <p className="max-w-lg text-base leading-relaxed text-[#5c554c]">
              Order food from <strong>any AI assistant over MCP</strong> — or chat with Genie in English, Hinglish, or voice — backed by{" "}
              <strong className="text-emerald-700">hard code-level safety guardrails</strong> that never break your diet, allergens, or budget.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {HIGHLIGHTS.map(({ icon: Icon, label, sub }, i) => (
              <div
                key={label}
                style={{ animationDelay: `${80 * (i + 1)}ms` }}
                className="group rounded-2xl border border-[#e7dfd5] bg-white/85 p-3.5 shadow-sm backdrop-blur transition duration-200 hover:-translate-y-0.5 hover:border-[#f2541b]/40 hover:shadow-md animate-fade-up"
              >
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#fff1eb] text-[#f2541b] transition group-hover:scale-105">
                    <Icon className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-xs font-extrabold text-[#141414]">{label}</p>
                    <p className="text-[11px] text-[#756c61]">{sub}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/security"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#dfd7cc] bg-white px-4 py-2 text-xs font-bold text-[#2b2722] shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-400 hover:text-emerald-700 active:scale-95"
            >
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              Open Trust &amp; Safety Sandbox
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              href="/group"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#dfd7cc] bg-white px-4 py-2 text-xs font-bold text-[#2b2722] shadow-sm transition hover:-translate-y-0.5 hover:border-[#f2541b]/50 hover:text-[#d9430d] active:scale-95"
            >
              <Users className="h-4 w-4 text-[#f2541b]" />
              Try Group Orders
            </Link>
          </div>
        </div>

        {/* Right: Sign-in Card */}
        <div className="rounded-3xl border border-[#e7dfd5] bg-white/95 p-7 shadow-xl shadow-black/5 backdrop-blur animate-scale-in">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-extrabold text-[#141414]">Sign in to Genie</h2>
              <p className="text-xs text-[#736b61]">Instant access to chat, live cart &amp; MCP token</p>
            </div>
            <Sparkles className="h-5 w-5 text-[#f2541b]" />
          </div>

          <form onSubmit={submit} className="mt-5 space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#3f3a34]">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl border border-[#dfd7cc] bg-[#fcfaf7] px-3.5 py-2.5 text-sm outline-none transition focus:border-[#f2541b] focus:bg-white focus:ring-2 focus:ring-[#f2541b]/15"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#3f3a34]">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-[#dfd7cc] bg-[#fcfaf7] px-3.5 py-2.5 text-sm outline-none transition focus:border-[#f2541b] focus:bg-white focus:ring-2 focus:ring-[#f2541b]/15"
              />
            </div>

            {error && (
              <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700 ring-1 ring-red-200 animate-scale-in">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#f2541b] to-[#ff6b35] py-2.5 text-sm font-bold text-white shadow-md shadow-[#f2541b]/20 transition hover:brightness-105 active:scale-[0.98] disabled:opacity-50"
            >
              {loading ? "Signing in..." : "Sign in"}
              {!loading && <ArrowRight className="h-4 w-4" />}
            </button>
          </form>

          <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50/75 p-3.5 text-xs text-emerald-900">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-bold">
                <ShieldCheck className="h-3.5 w-3.5" />
                One-Click Demo Account
              </span>
              <button
                type="button"
                onClick={fillDemo}
                className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-[#d9430d] shadow-sm transition hover:bg-[#fff1eb] active:scale-95"
              >
                {filledDemo ? (
                  <>
                    <CheckCircle2 className="h-3 w-3 text-emerald-600" /> Filled!
                  </>
                ) : (
                  "Auto-fill"
                )}
              </button>
            </div>
            <p className="mt-1.5 font-mono text-[11px]">
              demo@twiggy.app / TwiggyDemo2026!
            </p>
            <p className="mt-0.5 text-[11px] text-emerald-800">
              Bengaluru • Veg • No Peanut • ₹500 budget
            </p>
          </div>

          <p className="mt-5 text-center text-xs text-[#6f675d]">
            New to Twiggy Genie?{" "}
            <Link href="/signup" className="font-semibold text-[#d9430d] hover:underline">
              Create an account
            </Link>
          </p>
        </div>
      </div>
    </main>
  );
}
