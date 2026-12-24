"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Copy,
  Minus,
  Plus,
  Radio,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Users,
} from "lucide-react";

const ALLERGEN_OPTIONS = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"];

interface GroupItem {
  id: string;
  dish_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  quantity: number;
  unit_price: number;
  line_total: number;
  cross_member_allergen_alerts: string[];
}

interface GroupMember {
  id: string;
  display_name: string;
  diet: string;
  allergens: string[];
  is_host: boolean;
  subtotal: number;
  tax_and_delivery_share: number;
  total_share: number;
  items: GroupItem[];
}

interface GroupSummary {
  id: string;
  code: string;
  title: string;
  status: string;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    rating: number;
    is_open: boolean;
  };
  safety_summary: {
    union_allergens: string[];
    strictest_diet: string;
    has_cross_member_allergen_alerts: boolean;
  };
  diet_breakdown: Record<string, number>;
  members: GroupMember[];
  member_count: number;
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total: number;
  free_delivery_applied: boolean;
  requires_high_value_ack: boolean;
}

interface MenuDish {
  id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export default function GroupRoomPage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const code = decodeURIComponent(params.code ?? "").toUpperCase();

  const [group, setGroup] = useState<GroupSummary | null>(null);
  const [menu, setMenu] = useState<MenuDish[]>([]);
  const [memberToken, setMemberToken] = useState<string | null>(null);
  const [memberId, setMemberId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [liveConnected, setLiveConnected] = useState(false);

  // Join form
  const [displayName, setDisplayName] = useState("");
  const [diet, setDiet] = useState<"veg" | "jain" | "eggetarian" | "nonveg">("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [joining, setJoining] = useState(false);

  const loadInitial = useCallback(async () => {
    try {
      const res = await fetch(`/api/v1/groups/${encodeURIComponent(code)}?menu=1`);
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message ?? "Group order not found.");
        return;
      }
      setGroup(json as GroupSummary);
      setMenu((json.menu ?? []) as MenuDish[]);
    } finally {
      setLoading(false);
    }
  }, [code]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const saved = window.localStorage.getItem(`twiggy_grp_token_${code}`);
      if (saved) {
        try {
          const parsed = JSON.parse(saved) as { token: string; memberId: string };
          setMemberToken(parsed.token);
          setMemberId(parsed.memberId);
        } catch {
          // ignore corrupted storage
        }
      }
    }
    loadInitial();
  }, [code, loadInitial]);

  // Live SSE sync
  useEffect(() => {
    if (!code) return;
    const es = new EventSource(`/api/v1/groups/${encodeURIComponent(code)}/stream`);
    es.addEventListener("open", () => setLiveConnected(true));
    es.addEventListener("group", (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as GroupSummary;
        setGroup(data);
        setLiveConnected(true);
      } catch {
        // ignore parse error
      }
    });
    es.onerror = () => setLiveConnected(false);
    return () => es.close();
  }, [code]);

  async function handleCopyLink() {
    if (typeof window === "undefined") return;
    await navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    if (!displayName.trim()) return;
    setJoining(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/groups/${encodeURIComponent(code)}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          display_name: displayName.trim(),
          diet,
          allergens,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message ?? "Could not join group.");
        return;
      }
      setMemberToken(json.member_token);
      setMemberId(json.member_id);
      setGroup(json.group as GroupSummary);
      if (typeof window !== "undefined") {
        window.localStorage.setItem(
          `twiggy_grp_token_${code}`,
          JSON.stringify({ token: json.member_token, memberId: json.member_id }),
        );
      }
    } finally {
      setJoining(false);
    }
  }

  async function handleAddDish(dishId: string) {
    if (!memberToken) return;
    setError(null);
    setActionMsg(null);
    const res = await fetch(`/api/v1/groups/${encodeURIComponent(code)}/items`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-group-member-token": memberToken,
      },
      body: JSON.stringify({ dish_id: dishId, quantity: 1 }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json?.error?.message ?? "Could not add dish.");
      return;
    }
    setGroup(json as GroupSummary);
    setActionMsg("Added to group cart!");
    setTimeout(() => setActionMsg(null), 1500);
  }

  async function handleUpdateItem(itemId: string, quantity: number) {
    if (!memberToken) return;
    setError(null);
    const res = await fetch(
      `/api/v1/groups/${encodeURIComponent(code)}/items/${encodeURIComponent(itemId)}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-group-member-token": memberToken,
        },
        body: JSON.stringify({ quantity }),
      },
    );
    const json = await res.json();
    if (!res.ok) {
      setError(json?.error?.message ?? "Could not update item.");
      return;
    }
    setGroup(json as GroupSummary);
  }

  async function handleHostCheckout() {
    setError(null);
    const res = await fetch(`/api/v1/groups/${encodeURIComponent(code)}/checkout`, {
      method: "POST",
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json?.error?.message ?? "Host checkout failed.");
      return;
    }
    router.push("/");
  }

  const currentMember = group?.members.find((m) => m.id === memberId) ?? null;

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#faf7f2] text-sm text-[#7a7267]">
        Loading group room {code}...
      </div>
    );
  }

  if (!group) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#faf7f2] p-6 text-center">
        <p className="text-lg font-bold text-[#141414]">Group room not found</p>
        <p className="mt-1 text-sm text-[#6b6359]">{error ?? "Check the share link and try again."}</p>
        <Link
          href="/group"
          className="mt-4 rounded-xl bg-[#f2541b] px-4 py-2 text-sm font-bold text-white"
        >
          Back to Group Orders
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#faf7f2]">
      <header className="sticky top-0 z-20 border-b border-[#e9e4dc] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/group"
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#e3dbd0] text-[#5c554c] hover:bg-[#faf7f2]"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-extrabold text-[#141414]">{group.title}</h1>
                <code className="rounded bg-[#fff1eb] px-2 py-0.5 font-mono text-xs font-bold text-[#d9430d]">
                  {group.code}
                </code>
              </div>
              <p className="text-xs text-[#6d655b]">
                {group.restaurant.name} • {group.restaurant.cuisine} • {group.restaurant.city}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                liveConnected
                  ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                  : "bg-[#f3ede4] text-[#7a7267]"
              }`}
            >
              <Radio className="h-3 w-3" />
              {liveConnected ? "Live SSE" : "Syncing"}
            </span>
            <button
              type="button"
              onClick={handleCopyLink}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#f2541b] px-3 py-1.5 text-xs font-bold text-white transition hover:bg-[#d9430d]"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Link copied!" : "Copy Share Link"}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl grid-cols-1 gap-6 p-4 sm:p-6 lg:grid-cols-[1fr_380px]">
        {/* Left: Join or Browse Menu */}
        <div className="space-y-4">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {actionMsg && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-800">
              {actionMsg}
            </div>
          )}

          {/* Union Allergen Summary Banner */}
          <div className="rounded-2xl border border-[#e7dfd5] bg-white p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-[#3f3a34]">
              <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>
                Strictest group diet:{" "}
                <strong className="capitalize">{group.safety_summary.strictest_diet}</strong> •
                Allergens present in group:{" "}
                <strong>
                  {group.safety_summary.union_allergens.length > 0
                    ? group.safety_summary.union_allergens.join(", ")
                    : "none"}
                </strong>
              </span>
            </div>
            {group.safety_summary.has_cross_member_allergen_alerts && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200">
                <AlertTriangle className="h-3 w-3" /> Cross-allergen alert active
              </span>
            )}
          </div>

          {!memberToken ? (
            <form
              onSubmit={handleJoin}
              className="rounded-2xl border border-[#e7dfd5] bg-white p-6 shadow-sm space-y-4"
            >
              <div className="flex items-center gap-2">
                <Users className="h-5 w-5 text-[#f2541b]" />
                <h2 className="text-base font-bold text-[#141414]">
                  Join as a guest (no account needed)
                </h2>
              </div>
              <p className="text-xs text-[#6b6359]">
                Your diet &amp; allergens are enforced in code on every dish you add to this room.
              </p>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#524b43]">
                    Your name
                  </label>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g. Rohan"
                    className="w-full rounded-xl border border-[#dfd7cc] px-3 py-2 text-sm outline-none focus:border-[#f2541b]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#524b43]">
                    Your diet
                  </label>
                  <select
                    value={diet}
                    onChange={(e) =>
                      setDiet(e.target.value as "veg" | "jain" | "eggetarian" | "nonveg")
                    }
                    className="w-full rounded-xl border border-[#dfd7cc] bg-white px-3 py-2 text-sm outline-none focus:border-[#f2541b]"
                  >
                    <option value="veg">Veg</option>
                    <option value="jain">Jain</option>
                    <option value="eggetarian">Eggetarian</option>
                    <option value="nonveg">Non-veg</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#524b43]">
                  Allergens to block for you
                </label>
                <div className="flex flex-wrap gap-2">
                  {ALLERGEN_OPTIONS.map((a) => {
                    const active = allergens.includes(a);
                    return (
                      <button
                        key={a}
                        type="button"
                        onClick={() =>
                          setAllergens((prev) =>
                            prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a],
                          )
                        }
                        className={`rounded-full px-3 py-1 text-xs font-semibold capitalize transition ${
                          active
                            ? "bg-red-600 text-white"
                            : "border border-[#dfd7cc] bg-[#faf7f2] text-[#5c554c]"
                        }`}
                      >
                        {a.replace("_", " ")}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="submit"
                disabled={joining || !displayName.trim()}
                className="w-full rounded-xl bg-[#f2541b] py-2.5 text-sm font-bold text-white transition hover:bg-[#d9430d] disabled:opacity-50"
              >
                {joining ? "Joining..." : "Join & Browse Menu"}
              </button>
            </form>
          ) : (
            <section className="rounded-2xl border border-[#e7dfd5] bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#f2ece3]">
                <h2 className="text-sm font-bold text-[#141414]">
                  {group.restaurant.name} Menu
                </h2>
                {currentMember && (
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                    Ordering as {currentMember.display_name} ({currentMember.diet}
                    {currentMember.allergens.length > 0
                      ? ` • No ${currentMember.allergens.join(", ")}`
                      : ""}
                    )
                  </span>
                )}
              </div>

              <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {menu.map((d) => (
                  <div
                    key={d.id}
                    className="flex flex-col justify-between rounded-xl border border-[#ece5db] bg-[#fcfaf7] p-3"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-bold text-[#181614]">{d.name}</p>
                        <span className="text-xs font-extrabold text-[#141414] shrink-0">
                          ₹{d.price}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-[#7a7267]">
                        {d.veg_type} {d.jain_friendly ? "• Jain" : ""} • Spice {d.spice_level}/5 • ★ {d.rating}
                      </p>
                      {d.allergens.length > 0 && (
                        <p className="mt-1 text-[10px] font-medium text-amber-800">
                          Contains: {d.allergens.join(", ")}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleAddDish(d.id)}
                      className="mt-2.5 inline-flex w-full items-center justify-center gap-1 rounded-lg bg-[#fff1eb] py-1.5 text-xs font-bold text-[#d9430d] transition hover:bg-[#f2541b] hover:text-white"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Right: Combined Group Cart + Per-Person Split */}
        <aside className="space-y-4">
          <div className="rounded-2xl border border-[#e7dfd5] bg-white p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShoppingBag className="h-4 w-4 text-[#f2541b]" />
                <h2 className="text-sm font-bold text-[#141414]">
                  Group Cart ({group.item_count})
                </h2>
              </div>
              <span className="text-xs font-semibold text-[#7a7267]">
                {group.member_count} {group.member_count === 1 ? "person" : "people"}
              </span>
            </div>

            <div className="space-y-3">
              {group.members.map((m) => (
                <div
                  key={m.id}
                  className="rounded-xl border border-[#efe9e0] bg-[#faf8f4] p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-[#141414]">
                        {m.display_name}{" "}
                        {m.is_host && (
                          <span className="rounded bg-[#fff1eb] px-1.5 py-0.5 text-[10px] font-bold text-[#d9430d]">
                            Host
                          </span>
                        )}
                      </p>
                      <p className="text-[10px] text-[#7a7267] capitalize">
                        {m.diet}
                        {m.allergens.length > 0 ? ` • No ${m.allergens.join(", ")}` : ""}
                      </p>
                    </div>
                    <span className="text-xs font-extrabold text-[#141414] shrink-0">
                      ₹{m.total_share}
                    </span>
                  </div>

                  {m.items.length === 0 ? (
                    <p className="text-[11px] italic text-[#9c9286]">No items added yet</p>
                  ) : (
                    <div className="space-y-1.5">
                      {m.items.map((item) => (
                        <div key={item.id} className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="truncate font-medium text-[#2c2823]">
                              {item.name}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {m.id === memberId ? (
                                <div className="flex items-center rounded border border-[#dfd7cc] bg-white">
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateItem(item.id, item.quantity - 1)}
                                    className="p-0.5 hover:text-[#f2541b]"
                                  >
                                    <Minus className="h-3 w-3" />
                                  </button>
                                  <span className="w-4 text-center font-bold">{item.quantity}</span>
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateItem(item.id, item.quantity + 1)}
                                    className="p-0.5 hover:text-[#f2541b]"
                                  >
                                    <Plus className="h-3 w-3" />
                                  </button>
                                </div>
                              ) : (
                                <span className="text-[#7a7267]">×{item.quantity}</span>
                              )}
                              <span className="w-10 text-right font-semibold">
                                ₹{item.line_total}
                              </span>
                            </div>
                          </div>
                          {item.cross_member_allergen_alerts.length > 0 && (
                            <p className="rounded bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-800 ring-1 ring-amber-200">
                              ⚠ {item.cross_member_allergen_alerts.join(" • ")}
                            </p>
                          )}
                        </div>
                      ))}
                      {m.tax_and_delivery_share > 0 && (
                        <p className="text-[10px] text-[#7a7267] text-right">
                          incl. ₹{m.tax_and_delivery_share} GST/delivery split
                        </p>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Diet Breakdown */}
            <div className="flex flex-wrap gap-1.5 text-[10px] font-semibold">
              {Object.entries(group.diet_breakdown)
                .filter(([, amt]) => amt > 0)
                .map(([k, amt]) => (
                  <span
                    key={k}
                    className="rounded-full bg-[#f3ede4] px-2.5 py-0.5 capitalize text-[#4d463e]"
                  >
                    {k}: ₹{amt}
                  </span>
                ))}
            </div>

            {/* Totals */}
            <div className="space-y-1.5 rounded-xl bg-[#faf7f2] p-3 text-xs">
              <div className="flex justify-between text-[#665e55]">
                <span>Group subtotal</span>
                <span>₹{group.subtotal}</span>
              </div>
              <div className="flex justify-between text-[#665e55]">
                <span>Delivery fee</span>
                <span className={group.free_delivery_applied ? "font-semibold text-emerald-700" : ""}>
                  {group.free_delivery_applied ? "FREE" : `₹${group.delivery_fee}`}
                </span>
              </div>
              <div className="flex justify-between text-[#665e55]">
                <span>GST (5%)</span>
                <span>₹{group.tax}</span>
              </div>
              <div className="flex justify-between border-t border-[#e7dfd5] pt-2 text-sm font-extrabold text-[#141414]">
                <span>Total (split exact)</span>
                <span>₹{group.total}</span>
              </div>
            </div>

            {group.requires_high_value_ack && (
              <p className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[11px] font-medium text-amber-900">
                Total exceeds ₹2,000 — host will complete a second explicit confirmation before placing.
              </p>
            )}

            {currentMember?.is_host && group.item_count > 0 && (
              <button
                type="button"
                onClick={handleHostCheckout}
                className="w-full rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-700"
              >
                Send to Host Cart &amp; Preview Order
              </button>
            )}
          </div>
        </aside>
      </main>
    </div>
  );
}
