"use client";

import { useEffect, useState } from "react";
import {
  Bike,
  Check,
  ChefHat,
  Clock,
  MapPin,
  PackageCheck,
  XCircle,
} from "lucide-react";
import type { OrderRecord } from "@/lib/types";

const STAGES: Array<{
  key: OrderRecord["status"];
  label: string;
  icon: React.ReactNode;
}> = [
  { key: "PLACED", label: "Placed", icon: <Check className="h-3.5 w-3.5" /> },
  { key: "ACCEPTED", label: "Accepted", icon: <Clock className="h-3.5 w-3.5" /> },
  { key: "PREPARING", label: "Preparing", icon: <ChefHat className="h-3.5 w-3.5" /> },
  { key: "OUT_FOR_DELIVERY", label: "On the way", icon: <Bike className="h-3.5 w-3.5" /> },
  { key: "DELIVERED", label: "Delivered", icon: <PackageCheck className="h-3.5 w-3.5" /> },
];

export function OrderTrackerCard({
  initialOrder,
  onOrderUpdated,
}: {
  initialOrder: OrderRecord;
  onOrderUpdated?: (order: OrderRecord) => void;
}) {
  const [order, setOrder] = useState<OrderRecord>(initialOrder);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  useEffect(() => {
    setOrder(initialOrder);
  }, [initialOrder.order_id]);

  // G3: Live SSE order tracking stream
  useEffect(() => {
    if (order.status === "DELIVERED" || order.status === "CANCELLED") return;

    const es = new EventSource(`/api/v1/orders/${encodeURIComponent(order.order_id)}/stream`);
    es.addEventListener("order", (event) => {
      try {
        const latest = JSON.parse((event as MessageEvent).data) as OrderRecord;
        setOrder(latest);
        onOrderUpdated?.(latest);
      } catch {
        // ignore parse error
      }
    });
    es.onerror = () => {
      es.close();
    };
    return () => es.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.order_id, order.status === "DELIVERED" || order.status === "CANCELLED"]);

  const stageIndex = STAGES.findIndex((s) => s.key === order.status);
  const isCancelled = order.status === "CANCELLED";

  async function handleCancel() {
    setCancelling(true);
    setCancelError(null);
    try {
      const res = await fetch(`/api/v1/orders/${encodeURIComponent(order.order_id)}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Cancelled by user in app" }),
      });
      const json = await res.json();
      if (!res.ok) {
        setCancelError(json?.error?.message ?? "Could not cancel order.");
      } else {
        setOrder(json as OrderRecord);
        onOrderUpdated?.(json as OrderRecord);
      }
    } catch {
      setCancelError("Network error while cancelling.");
    } finally {
      setCancelling(false);
    }
  }

  return (
    <div className="rounded-2xl border border-[#e5ded3] bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#f0e9df] pb-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-bold text-[#f2541b]">
              {order.order_id}
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                isCancelled
                  ? "bg-red-50 text-red-700"
                  : order.status === "DELIVERED"
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-[#fff1eb] text-[#d9430d]"
              }`}
            >
              {order.status.replace(/_/g, " ")}
            </span>
          </div>
          <p className="mt-1 text-sm font-semibold text-[#181614]">
            {order.restaurant.name}
          </p>
          <p className="text-xs text-[#6f685f]">
            {order.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}
          </p>
        </div>

        <div className="text-right">
          <p className="text-sm font-bold text-[#181614]">₹{order.total}</p>
          {!isCancelled && order.status !== "DELIVERED" && (
            <p className="text-[11px] font-medium text-emerald-700">
              ETA ~{order.estimated_eta_minutes} min
            </p>
          )}
        </div>
      </div>

      {/* Live Stepper */}
      {isCancelled ? (
        <div className="mt-3 flex items-center gap-2 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">
          <XCircle className="h-4 w-4 shrink-0" />
          <span>Order cancelled{order.cancel_reason ? `: ${order.cancel_reason}` : ""}</span>
        </div>
      ) : (
        <div className="mt-4">
          <div className="grid grid-cols-5 gap-1">
            {STAGES.map((stage, idx) => {
              const done = idx <= stageIndex;
              const current = idx === stageIndex;
              return (
                <div key={stage.key} className="flex flex-col items-center text-center">
                  <div
                    className={`flex h-7 w-7 items-center justify-center rounded-full border transition ${
                      done
                        ? "border-[#f2541b] bg-[#f2541b] text-white"
                        : "border-[#dfd7cc] bg-[#faf7f2] text-[#9c9285]"
                    } ${current && order.status !== "DELIVERED" ? "ring-4 ring-[#f2541b]/20" : ""}`}
                  >
                    {stage.icon}
                  </div>
                  <span
                    className={`mt-1.5 text-[10px] font-medium leading-tight ${
                      done ? "text-[#1f1c18]" : "text-[#9c9285]"
                    }`}
                  >
                    {stage.label}
                  </span>
                </div>
              );
            })}
          </div>
          {order.next_stage_in_seconds !== null && order.status !== "DELIVERED" && (
            <p className="mt-2.5 text-center text-[11px] text-[#7c7468]">
              Live SSE update • next stage in ~{order.next_stage_in_seconds}s
            </p>
          )}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#f0e9df] pt-3 text-xs text-[#6f685f]">
        <span className="inline-flex items-center gap-1.5 truncate">
          <MapPin className="h-3.5 w-3.5 text-[#f2541b] shrink-0" />
          <span className="truncate">{order.delivery_address}</span>
        </span>
        {order.can_cancel && (
          <button
            type="button"
            disabled={cancelling}
            onClick={handleCancel}
            className="rounded-lg border border-red-200 px-2.5 py-1 text-[11px] font-medium text-red-700 transition hover:bg-red-50 disabled:opacity-50"
          >
            {cancelling ? "Cancelling..." : "Cancel order"}
          </button>
        )}
      </div>
      {cancelError && (
        <p className="mt-1.5 text-[11px] text-red-600">{cancelError}</p>
      )}
    </div>
  );
}
