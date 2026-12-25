"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Clock,
  MapPin,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Users,
} from "lucide-react";
import type { CartState, OrderRecord } from "@/lib/types";

export function CartPanel({
  cart,
  onCartUpdated,
  onOrderPlaced,
  onAskConfirm,
}: {
  cart: CartState | null;
  onCartUpdated: (cart: CartState) => void;
  onOrderPlaced?: (order: OrderRecord) => void;
  onAskConfirm?: (text: string) => void;
}) {
  const [busyDish, setBusyDish] = useState<string | null>(null);
  const [previewData, setPreviewData] = useState<{
    confirmation_id: string;
    total: number;
    requires_high_value_ack: boolean;
  } | null>(null);
  const [highValueChecked, setHighValueChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function updateQty(dishId: string, quantity: number) {
    setBusyDish(dishId);
    setError(null);
    setPreviewData(null);
    try {
      const res = await fetch(`/api/v1/cart/items/${encodeURIComponent(dishId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quantity }),
      });
      const json = await res.json();
      if (res.ok) onCartUpdated(json as CartState);
      else setError(json?.error?.message ?? "Failed to update cart.");
    } finally {
      setBusyDish(null);
    }
  }

  async function handleClear() {
    setSubmitting(true);
    setError(null);
    setPreviewData(null);
    try {
      const res = await fetch("/api/v1/cart", { method: "DELETE" });
      if (res.ok) onCartUpdated((await res.json()) as CartState);
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePreview() {
    setSubmitting(true);
    setError(null);
    setHighValueChecked(false);
    try {
      const res = await fetch("/api/v1/orders/preview", { method: "POST" });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message ?? "Could not preview order.");
      } else {
        setPreviewData({
          confirmation_id: json.confirmation_id,
          total: json.total,
          requires_high_value_ack: json.requires_high_value_ack,
        });
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePlaceOrder() {
    if (!previewData) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmation_id: previewData.confirmation_id,
          acknowledge_high_value: previewData.requires_high_value_ack
            ? highValueChecked
            : false,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message ?? "Order could not be placed.");
      } else {
        setPreviewData(null);
        setHighValueChecked(false);
        onOrderPlaced?.(json as OrderRecord);
        const cartRes = await fetch("/api/v1/cart");
        if (cartRes.ok) onCartUpdated((await cartRes.json()) as CartState);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <aside className="flex h-full flex-col rounded-2xl border border-[#e7dfd5] bg-white shadow-sm overflow-hidden">
      <div className="flex items-center justify-between border-b border-[#efe9e0] px-4 py-3.5">
        <div className="flex items-center gap-2">
          <ShoppingBag className="h-4 w-4 text-[#f2541b]" />
          <h2 className="text-sm font-bold text-[#181614]">Live Cart</h2>
          {cart && cart.item_count > 0 && (
            <span className="rounded-full bg-[#fff1eb] px-2 py-0.5 text-[11px] font-bold text-[#d9430d]">
              {cart.item_count}
            </span>
          )}
        </div>
        {cart && !cart.is_empty && (
          <button
            type="button"
            onClick={handleClear}
            disabled={submitting}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[#7f766b] transition hover:bg-red-50 hover:text-red-600"
          >
            <Trash2 className="h-3 w-3" />
            Clear
          </button>
        )}
      </div>

      {!cart || cart.is_empty ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#faf6f0] text-[#b4a99a]">
            <ShoppingBag className="h-6 w-6" />
          </div>
          <p className="mt-3 text-sm font-semibold text-[#3f3a34]">Your cart is empty</p>
          <p className="mt-1 text-xs text-[#837a6f]">
            Ask Genie for something spicy, Jain, or under ₹300 — items appear here live.
          </p>
        </div>
      ) : (
        <>
          <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
            {cart.restaurant && (
              <div className="rounded-xl bg-[#faf7f2] px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-bold text-[#181614] truncate">
                    {cart.restaurant.name}
                  </p>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      cart.restaurant.is_open
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-red-100 text-red-700"
                    }`}
                  >
                    {cart.restaurant.is_open ? "Open" : "Closed"}
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-3 text-[11px] text-[#6d655b]">
                  <span>{cart.restaurant.cuisine}</span>
                  {cart.estimated_eta_minutes !== null && (
                    <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                      <Clock className="h-3 w-3" /> ~{cart.estimated_eta_minutes} min
                    </span>
                  )}
                </div>
              </div>
            )}

            <div className="divide-y divide-[#f2ece3]">
              {cart.items.map((item) => (
                <div key={item.dish_id} className="flex items-center justify-between gap-2 py-2.5 animate-fade-up">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`h-2.5 w-2.5 rounded-sm border shrink-0 ${
                          item.veg_type === "veg"
                            ? "border-emerald-600 bg-emerald-500"
                            : item.veg_type === "egg"
                              ? "border-amber-500 bg-amber-400"
                              : "border-red-600 bg-red-500"
                        }`}
                      />
                      <p className="truncate text-xs font-semibold text-[#1c1a17]">
                        {item.name}
                      </p>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[#7c7367]">
                      ₹{item.unit_price} each • Spice {item.spice_level}/5
                      {item.jain_friendly ? " • Jain" : ""}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <div className="flex items-center rounded-lg border border-[#e3dbd0] bg-[#faf7f2]">
                      <button
                        type="button"
                        disabled={busyDish === item.dish_id}
                        onClick={() => updateQty(item.dish_id, item.quantity - 1)}
                        className="p-1 text-[#5f584f] hover:text-[#f2541b] disabled:opacity-40"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="w-5 text-center text-xs font-bold">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        disabled={busyDish === item.dish_id}
                        onClick={() => updateQty(item.dish_id, item.quantity + 1)}
                        className="p-1 text-[#5f584f] hover:text-[#f2541b] disabled:opacity-40"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                    <span className="w-12 text-right text-xs font-bold text-[#1c1a17]">
                      ₹{item.line_total}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {!cart.free_delivery_applied && (cart.amount_to_free_delivery ?? 0) > 0 && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2.5 text-[11px] font-medium text-emerald-800 animate-scale-in space-y-1.5">
                <p>
                  Add <strong>₹{cart.amount_to_free_delivery}</strong> more to unlock{" "}
                  <strong>FREE delivery</strong> (saves ₹29!).
                </p>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-emerald-200/70">
                  <div
                    style={{ width: `${Math.min(100, Math.round((cart.subtotal / 199) * 100))}%` }}
                    className="h-full rounded-full bg-emerald-600 transition-all duration-500 ease-out"
                  />
                </div>
              </div>
            )}

            {cart.requires_high_value_reconfirm && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div>
                  <p className="font-semibold">Above ₹2,000 safeguard active</p>
                  <p className="mt-0.5 text-[11px] text-amber-800">
                    An extra explicit confirmation is required before placing this order.
                  </p>
                </div>
              </div>
            )}

            <div className="space-y-1.5 rounded-xl bg-[#faf7f2] p-3 text-xs">
              <div className="flex justify-between text-[#665e55]">
                <span>Item subtotal</span>
                <span>₹{cart.subtotal}</span>
              </div>
              <div className="flex justify-between text-[#665e55]">
                <span>Delivery fee</span>
                <span className={cart.free_delivery_applied ? "font-semibold text-emerald-700" : ""}>
                  {cart.free_delivery_applied ? "FREE" : `₹${cart.delivery_fee}`}
                </span>
              </div>
              <div className="flex justify-between text-[#665e55]">
                <span>GST (5%)</span>
                <span>₹{cart.tax}</span>
              </div>
              <div className="flex justify-between border-t border-[#e7dfd5] pt-2 text-sm font-extrabold text-[#141414]">
                <span>Grand Total</span>
                <span>₹{cart.total}</span>
              </div>
            </div>

            <div className="flex items-start gap-1.5 text-[11px] text-[#6d655b]">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#f2541b]" />
              <span>{cart.delivery_address}</span>
            </div>
          </div>

          <div className="border-t border-[#efe9e0] bg-[#fffdfa] p-4 space-y-2.5">
            {error && (
              <p className="rounded-lg bg-red-50 px-3 py-2 text-[11px] text-red-700 ring-1 ring-red-200">
                {error}
              </p>
            )}

            {previewData ? (
              <div className="space-y-2.5 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 animate-scale-in">
                <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800">
                  <ShieldCheck className="h-4 w-4" />
                  Preview verified (5-min token)
                </div>
                <code className="block truncate rounded bg-white px-2 py-1 font-mono text-[10px] text-[#5c554c] ring-1 ring-emerald-200">
                  {previewData.confirmation_id}
                </code>
                {previewData.requires_high_value_ack && (
                  <label className="flex items-start gap-2 text-[11px] font-medium text-amber-900">
                    <input
                      type="checkbox"
                      checked={highValueChecked}
                      onChange={(e) => setHighValueChecked(e.target.checked)}
                      className="mt-0.5 accent-[#f2541b]"
                    />
                    <span>I explicitly confirm placing this ₹{previewData.total} order (&gt; ₹2,000).</span>
                  </label>
                )}
                <button
                  type="button"
                  disabled={
                    submitting ||
                    (previewData.requires_high_value_ack && !highValueChecked)
                  }
                  onClick={handlePlaceOrder}
                  className="w-full rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                >
                  {submitting ? "Placing order..." : `Confirm & Place • ₹${previewData.total}`}
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={submitting || !cart.restaurant?.is_open}
                  onClick={handlePreview}
                  className="w-full rounded-xl bg-[#f2541b] py-2.5 text-xs font-bold text-white transition hover:bg-[#d9430d] disabled:opacity-50"
                >
                  {submitting ? "Generating preview..." : `Preview Order • ₹${cart.total}`}
                </button>
                <Link
                  href="/group"
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#e3dbd0] bg-white py-2 text-[11px] font-semibold text-[#524b43] transition hover:border-[#f2541b] hover:text-[#d9430d]"
                >
                  <Users className="h-3.5 w-3.5 text-[#f2541b]" />
                  Order with friends (Group Link)
                </Link>
                {onAskConfirm && cart.active_confirmation_id && (
                  <button
                    type="button"
                    onClick={() => onAskConfirm("Yes, please place the order.")}
                    className="w-full rounded-xl border border-[#f2541b]/40 bg-[#fff1eb] py-2 text-[11px] font-semibold text-[#d9430d] transition hover:bg-[#ffe4d8]"
                  >
                    Reply &ldquo;Yes&rdquo; in Genie chat
                  </button>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </aside>
  );
}
