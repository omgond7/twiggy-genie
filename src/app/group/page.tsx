"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Plus,
  Share2,
  Users,
} from "lucide-react";
import { Navbar } from "@/components/Navbar";
import type { UserProfile } from "@/lib/types";

interface RestaurantOption {
  id: string;
  name: string;
  cuisine: string;
  rating: number;
  eta_minutes: number;
  is_open: boolean;
}

interface HostGroupSummary {
  id: string;
  code: string;
  title: string;
  status: string;
  restaurant: { id: string; name: string; city: string; cuisine: string; is_open: boolean };
  member_count: number;
  item_count: number;
  subtotal: number;
  share_path: string;
  created_at: string;
}

export default function GroupHubPage() {
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [restaurants, setRestaurants] = useState<RestaurantOption[]>([]);
  const [groups, setGroups] = useState<HostGroupSummary[]>([]);
  const [selectedRestaurant, setSelectedRestaurant] = useState("");
  const [title, setTitle] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      try {
        const meRes = await fetch("/api/auth/me");
        if (!meRes.ok) {
          setLoading(false);
          return;
        }
        const meJson = await meRes.json();
        setUser(meJson.user as UserProfile);

        const [rRes, gRes] = await Promise.all([
          fetch("/api/v1/restaurants?open_only=true&limit=30"),
          fetch("/api/v1/groups"),
        ]);
        if (rRes.ok) {
          const rJson = await rRes.json();
          const list = (rJson.results ?? []) as RestaurantOption[];
          setRestaurants(list);
          if (list.length > 0) setSelectedRestaurant(list[0].id);
        }
        if (gRes.ok) {
          const gJson = await gRes.json();
          setGroups((gJson.groups ?? []) as HostGroupSummary[]);
        }
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedRestaurant) return;
    setCreating(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          restaurant_id: selectedRestaurant,
          title: title.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message ?? "Failed to create group order.");
        return;
      }
      // Save host member token in localStorage so the host can immediately add items too
      if (typeof window !== "undefined" && json.member_token && json.code) {
        window.localStorage.setItem(
          `twiggy_grp_token_${json.code}`,
          JSON.stringify({ token: json.member_token, memberId: json.host_member_id }),
        );
      }
      router.push(`/group/${json.code}`);
    } finally {
      setCreating(false);
    }
  }

  function handleJoinByCode(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = joinCode.trim().toUpperCase();
    if (!cleaned) return;
    router.push(`/group/${encodeURIComponent(cleaned)}`);
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#faf7f2] text-sm text-[#7a7267]">
        Loading Group Orders...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-[#faf7f2] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-[#e7dfd5] bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#fff1eb] text-[#f2541b]">
            <Users className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-xl font-extrabold text-[#141414]">Group Orders</h1>
          <p className="mt-2 text-sm text-[#6b6359]">
            Log in to host a shared cart link for your team — friends can join without signing up!
          </p>
          <div className="mt-6 flex flex-col gap-2">
            <Link
              href="/login"
              className="rounded-xl bg-[#f2541b] py-2.5 text-sm font-bold text-white transition hover:bg-[#d9430d]"
            >
              Log in to host a Group Order
            </Link>
            <Link
              href="/security"
              className="rounded-xl border border-[#e3dbd0] py-2 text-xs font-semibold text-[#554e46] hover:bg-[#faf7f2]"
            >
              Or explore Trust &amp; Safety Sandbox
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#faf7f2]">
      <Navbar user={user} />

      <main className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#fff1eb] px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#d9430d]">
              <Users className="h-3.5 w-3.5" /> Bonus • Live Shared Cart
            </span>
            <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-[#141414]">
              Group Orders
            </h1>
            <p className="mt-1 text-sm text-[#6b6359]">
              Share one link so teammates add dishes together — with live SSE sync, union-of-allergens alerts, and exact per-person bill splits.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Create Room */}
          <form
            onSubmit={handleCreate}
            className="rounded-2xl border border-[#e7dfd5] bg-white p-5 shadow-sm space-y-4"
          >
            <div className="flex items-center gap-2">
              <Plus className="h-4 w-4 text-[#f2541b]" />
              <h2 className="text-sm font-bold text-[#141414]">Start a new group order</h2>
            </div>

            {error && (
              <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700 ring-1 ring-red-200">
                {error}
              </p>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#524b43]">
                Pick an open restaurant in {user.city}
              </label>
              <select
                value={selectedRestaurant}
                onChange={(e) => setSelectedRestaurant(e.target.value)}
                className="w-full rounded-xl border border-[#dfd7cc] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#f2541b]"
              >
                {restaurants.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.cuisine}) • ★ {r.rating} • ~{r.eta_minutes}m
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#524b43]">
                Room title (optional)
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Friday Engineering Lunch"
                className="w-full rounded-xl border border-[#dfd7cc] px-3 py-2.5 text-sm outline-none focus:border-[#f2541b]"
              />
            </div>

            <button
              type="submit"
              disabled={creating || !selectedRestaurant}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#f2541b] py-2.5 text-sm font-bold text-white transition hover:bg-[#d9430d] disabled:opacity-50"
            >
              <Share2 className="h-4 w-4" />
              {creating ? "Creating shareable link..." : "Create Shareable Group Link"}
            </button>
          </form>

          {/* Join by Code */}
          <form
            onSubmit={handleJoinByCode}
            className="rounded-2xl border border-[#e7dfd5] bg-white p-5 shadow-sm flex flex-col justify-between space-y-4"
          >
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <ArrowRight className="h-4 w-4 text-emerald-600" />
                <h2 className="text-sm font-bold text-[#141414]">Join a friend&apos;s room</h2>
              </div>
              <p className="text-xs text-[#6b6359]">
                Have a code like <code className="rounded bg-[#faf7f2] px-1.5 py-0.5 font-mono text-[#d9430d]">TWG-AB12CD</code>? Jump straight in and add your dishes with your own diet &amp; allergen guardrails.
              </p>
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value)}
                placeholder="TWG-XXXXXX"
                className="w-full rounded-xl border border-[#dfd7cc] px-3 py-2.5 font-mono text-sm uppercase outline-none focus:border-[#f2541b]"
              />
            </div>
            <button
              type="submit"
              disabled={!joinCode.trim()}
              className="w-full rounded-xl border border-[#e3dbd0] bg-[#faf7f2] py-2.5 text-sm font-bold text-[#24211e] transition hover:border-[#f2541b] hover:text-[#d9430d] disabled:opacity-50"
            >
              Open Room
            </button>
          </form>
        </div>

        {/* Hosted rooms */}
        <section className="rounded-2xl border border-[#e7dfd5] bg-white p-5 shadow-sm">
          <h2 className="text-sm font-bold text-[#141414]">Your recent group orders</h2>
          {groups.length === 0 ? (
            <p className="mt-3 text-xs text-[#8a8074]">
              No group orders yet. Start one above and copy the link!
            </p>
          ) : (
            <div className="mt-3 divide-y divide-[#f2ece3]">
              {groups.map((g) => (
                <Link
                  key={g.id}
                  href={g.share_path}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 transition hover:bg-[#faf8f4] rounded-xl px-2 -mx-2"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-[#141414]">{g.title}</span>
                      <code className="rounded bg-[#fff1eb] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#d9430d]">
                        {g.code}
                      </code>
                    </div>
                    <p className="mt-0.5 text-xs text-[#6d655b]">
                      {g.restaurant.name} • {g.member_count} {g.member_count === 1 ? "member" : "members"} • {g.item_count} items
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-sm font-extrabold text-[#141414]">₹{g.subtotal}</span>
                    <ArrowRight className="h-4 w-4 text-[#8a8074]" />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
