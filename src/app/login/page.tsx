"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Flame, ShieldCheck } from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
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

  async function fillDemo() {
    setEmail("demo@twiggy.app");
    setPassword("TwiggyDemo2026!");
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--twiggy-bg)] p-4">
      <div className="w-full max-w-md rounded-2xl border border-[#e7dfd5] bg-white p-8 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-[#f2541b] to-[#ff7a3d] text-white shadow-sm">
            <Flame className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-extrabold text-[#141414]">
              Twiggy <span className="text-[#f2541b]">Genie</span>
            </h1>
            <p className="text-xs text-[#736b61]">Order food from any AI assistant over MCP</p>
          </div>
        </div>

        <form onSubmit={submit} className="mt-6 space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#3f3a34]">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-xl border border-[#dfd7cc] px-3.5 py-2.5 text-sm outline-none focus:border-[#f2541b] focus:ring-2 focus:ring-[#f2541b]/15"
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
              className="w-full rounded-xl border border-[#dfd7cc] px-3.5 py-2.5 text-sm outline-none focus:border-[#f2541b] focus:ring-2 focus:ring-[#f2541b]/15"
            />
          </div>

          {error && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 ring-1 ring-red-200">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-[#f2541b] py-2.5 text-sm font-bold text-white transition hover:bg-[#d9430d] disabled:opacity-50"
          >
            {loading ? "Signing in..." : "Sign in"}
          </button>
        </form>

        <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-900">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <ShieldCheck className="h-3.5 w-3.5" />
              Try Demo Account
            </span>
            <button
              type="button"
              onClick={fillDemo}
              className="font-bold text-[#d9430d] hover:underline"
            >
              Auto-fill
            </button>
          </div>
          <p className="mt-1 font-mono text-[11px]">
            demo@twiggy.app / TwiggyDemo2026!
          </p>
          <p className="mt-0.5 text-[11px] text-emerald-800">
            Profile: Bengaluru • Veg • No Peanut • ₹500 budget
          </p>
        </div>

        <p className="mt-5 text-center text-xs text-[#6f675d]">
          New to Twiggy Genie?{" "}
          <Link href="/signup" className="font-semibold text-[#d9430d] hover:underline">
            Create an account
          </Link>
        </p>
      </div>
    </main>
  );
}
