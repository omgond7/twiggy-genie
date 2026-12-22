"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Flame } from "lucide-react";
import { CANONICAL_ALLERGENS, CITIES, DIETS } from "@/lib/constants";

export default function SignupPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [address, setAddress] = useState("");
  const [diet, setDiet] = useState("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState(500);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleAllergen(a: string) {
    setAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a],
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          password,
          city,
          address: address.trim() || undefined,
          diet,
          allergens,
          default_budget: Number(budget) || 500,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message ?? "Signup failed.");
      } else {
        router.push("/");
        router.refresh();
      }
    } catch {
      setError("Network error.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--twiggy-bg)] p-4">
      <div className="w-full max-w-lg rounded-2xl border border-[#e7dfd5] bg-white p-8 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#f2541b] to-[#ff7a3d] text-white">
            <Flame className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-extrabold text-[#141414]">Create your Twiggy profile</h1>
            <p className="text-xs text-[#736b61]">
              Your diet &amp; allergens are enforced strictly in server code
            </p>
          </div>
        </div>

        <form onSubmit={submit} className="mt-6 space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">Full Name</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Priya Sharma"
                className="w-full rounded-xl border border-[#dfd7cc] px-3 py-2 text-sm outline-none focus:border-[#f2541b]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">City</label>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-xl border border-[#dfd7cc] bg-white px-3 py-2 text-sm outline-none focus:border-[#f2541b]"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-[#dfd7cc] px-3 py-2 text-sm outline-none focus:border-[#f2541b]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Password (6+ chars)</label>
              <input
                type="password"
                minLength={6}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-[#dfd7cc] px-3 py-2 text-sm outline-none focus:border-[#f2541b]"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">Delivery Address (optional)</label>
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Leave blank for default city address"
              className="w-full rounded-xl border border-[#dfd7cc] px-3 py-2 text-sm outline-none focus:border-[#f2541b]"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">Dietary Preference</label>
              <select
                value={diet}
                onChange={(e) => setDiet(e.target.value)}
                className="w-full rounded-xl border border-[#dfd7cc] bg-white px-3 py-2 text-sm capitalize outline-none focus:border-[#f2541b]"
              >
                {DIETS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Default Budget (₹)</label>
              <input
                type="number"
                min={50}
                max={50000}
                value={budget}
                onChange={(e) => setBudget(Number(e.target.value))}
                className="w-full rounded-xl border border-[#dfd7cc] px-3 py-2 text-sm outline-none focus:border-[#f2541b]"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold">Allergens to strictly block</label>
            <div className="flex flex-wrap gap-2">
              {CANONICAL_ALLERGENS.map((a) => {
                const selected = allergens.includes(a);
                return (
                  <button
                    key={a}
                    type="button"
                    onClick={() => toggleAllergen(a)}
                    className={`rounded-full border px-3 py-1 text-xs font-medium capitalize transition ${
                      selected
                        ? "border-red-500 bg-red-50 text-red-700"
                        : "border-[#dfd7cc] bg-white text-[#5f584f] hover:border-[#f2541b]"
                    }`}
                  >
                    {a.replace("_", " ")}
                  </button>
                );
              })}
            </div>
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
            {loading ? "Creating account..." : "Create Account & Open Genie"}
          </button>
        </form>

        <p className="mt-4 text-center text-xs text-[#6f675d]">
          Already have an account?{" "}
          <Link href="/login" className="font-semibold text-[#d9430d] hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </main>
  );
}
