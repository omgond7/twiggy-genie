"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ReceiptText } from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { OrderTrackerCard } from "@/components/OrderTrackerCard";
import type { OrderRecord, UserProfile } from "@/lib/types";

export default function OrdersPage() {
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      fetch("/api/auth/me").then(async (r) => {
        if (!r.ok) {
          router.push("/login");
          return null;
        }
        return (await r.json()).user as UserProfile;
      }),
      fetch("/api/v1/orders").then(async (r) =>
        r.ok ? ((await r.json()).orders as OrderRecord[]) : [],
      ),
    ])
      .then(([u, o]) => {
        if (u) setUser(u);
        setOrders(o);
      })
      .finally(() => setLoading(false));
  }, [router]);

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-[#7a7267]">
        Loading orders...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--twiggy-bg)]">
      <Navbar user={user} />
      <main className="mx-auto max-w-4xl p-4 sm:p-6 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-extrabold text-[#141414]">Your Orders</h1>
            <p className="text-xs text-[#6f675d]">
              Real-time simulated lifecycle: PLACED → ACCEPTED → PREPARING → OUT FOR DELIVERY → DELIVERED
            </p>
          </div>
          <Link
            href="/"
            className="rounded-xl bg-[#f2541b] px-4 py-2 text-xs font-bold text-white hover:bg-[#d9430d]"
          >
            Order with Genie
          </Link>
        </div>

        {orders.length === 0 ? (
          <div className="rounded-2xl border border-[#e7dfd5] bg-white p-12 text-center">
            <ReceiptText className="mx-auto h-10 w-10 text-[#b4a99a]" />
            <p className="mt-3 text-sm font-semibold text-[#3f3a34]">No orders yet</p>
            <p className="mt-1 text-xs text-[#837a6f]">
              Place your first order via Twiggy Genie or any connected MCP client.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {orders.map((order) => (
              <OrderTrackerCard
                key={order.order_id}
                initialOrder={order}
                onOrderUpdated={(updated) =>
                  setOrders((prev) =>
                    prev.map((o) => (o.order_id === updated.order_id ? updated : o)),
                  )
                }
              />
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
