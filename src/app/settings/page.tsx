"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Plug, ShieldCheck } from "lucide-react";
import { McpConfigModal } from "@/components/McpConfigModal";
import { Navbar } from "@/components/Navbar";
import { CANONICAL_ALLERGENS, CITIES, DIETS } from "@/lib/constants";
import type { UserProfile } from "@/lib/types";

export default function SettingsPage() {
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [name, setName] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [address, setAddress] = useState("");
  const [diet, setDiet] = useState("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState(500);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [mcpOpen, setMcpOpen] = useState(false);

  useEffect(() => {
    fetch("/api/auth/me").then(async (r) => {
      if (!r.ok) {
        router.push("/login");
        return;
      }
      const u = (await r.json()).user as UserProfile;
      setUser(u);
      setName(u.name);
      setCity(u.city);
      setAddress(u.address);
      setDiet(u.diet);
      setAllergens(u.allergens);
      setBudget(u.defaultBudget);
    });
  }, [router]);

  function toggleAllergen(a: string) {
    setAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a],
    );
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    try {
      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          city,
          address,
          diet,
          allergens,
          default_budget: Number(budget),
        }),
      });
      if (res.ok) {
        const updated = (await res.json()).user as UserProfile;
        setUser(updated);
        setSavedMsg("Profile saved! Guardrails & pending confirmations updated.");
      }
    } finally {
      setSaving(false);
    }
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-[#7a7267]">
        Loading profile...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--twiggy-bg)]">
      <Navbar user={user} />
      <main className="mx-auto max-w-2xl p-4 sm:p-6 space-y-5">
        <div>
          <h1 className="text-xl font-extrabold text-[#141414]">Safety Profile &amp; MCP Access</h1>
          <p className="text-xs text-[#6f675d]">
            These rules are enforced in server code on both Twiggy Genie and every external MCP client.
          </p>
        </div>

        <form
          onSubmit={handleSave}
          className="space-y-4 rounded-2xl border border-[#e7dfd5] bg-white p-6 shadow-sm"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">Name</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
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

          <div>
            <label className="mb-1 block text-xs font-semibold">
              Delivery Address (cannot be overridden by restaurant text)
            </label>
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full rounded-xl border border-[#dfd7cc] px-3 py-2 text-sm outline-none focus:border-[#f2541b]"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              Restricted Allergens
            </label>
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

          {savedMsg && (
            <p className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800 ring-1 ring-emerald-200">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {savedMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-[#f2541b] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#d9430d] disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save Safety Profile"}
          </button>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#e7dfd5] bg-white p-5 shadow-sm">
          <div>
            <h2 className="text-sm font-bold text-[#141414]">Connect Claude Desktop, Cursor, or MCP Inspector</h2>
            <p className="mt-0.5 text-xs text-[#6f675d]">
              Generate a personal Bearer token scoped strictly to your profile.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setMcpOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#f2541b] bg-[#fff1eb] px-4 py-2 text-xs font-bold text-[#d9430d] hover:bg-[#ffe4d8]"
          >
            <Plug className="h-3.5 w-3.5" />
            Manage MCP Token
          </button>
        </div>
      </main>
      <McpConfigModal open={mcpOpen} onClose={() => setMcpOpen(false)} />
    </div>
  );
}
