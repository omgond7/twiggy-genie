import { randomBytes, randomUUID } from "crypto";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  cartItems,
  dishes,
  orderConfirmations,
  orderItems,
  orders,
  restaurants,
  type OrderRow,
} from "@/db/schema";
import type { AuthenticatedUser } from "@/lib/auth";
import { calculateBill, computeCartHash } from "@/lib/commerce/billing";
import { invalidateActiveConfirmations } from "@/lib/commerce/cart";
import {
  canCancelOrder,
  computeSimulatedOrderState,
} from "@/lib/commerce/simulator";
import {
  CANCELLABLE_STATUSES,
  CONFIRMATION_TTL_SECONDS,
  HIGH_VALUE_THRESHOLD_INR,
  type OrderStatus,
} from "@/lib/constants";
import { AppError } from "@/lib/errors";
import { estimateDeliveryEtaMinutes } from "@/lib/geo";
import { logSecurityEvent } from "@/lib/security/audit";
import {
  assertDishSafeForUser,
  assertRestaurantOpen,
} from "@/lib/security/guardrails";

interface CartSnapshotItem {
  dish_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  veg_type: string;
  allergens: string[];
}

export async function previewOrder(
  user: AuthenticatedUser,
  source: "mcp" | "rest" = "mcp",
) {
  const rows = await db
    .select({
      cartItem: cartItems,
      dish: dishes,
      restaurant: restaurants,
    })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .innerJoin(restaurants, eq(cartItems.restaurantId, restaurants.id))
    .where(eq(cartItems.userId, user.id));

  if (rows.length === 0) {
    throw new AppError(
      "EMPTY_CART",
      "Your cart is empty. Add at least one dish before previewing an order.",
      400,
    );
  }

  const restaurant = rows[0].restaurant;

  // Guardrail: restaurant must still be open
  if (!restaurant.isOpen) {
    await logSecurityEvent(
      "CLOSED_BLOCKED",
      source,
      { phase: "preview_order", restaurant_id: restaurant.id },
      user.id,
    );
    assertRestaurantOpen(restaurant);
  }

  // Defense-in-depth: re-verify ALL items against the user's current DB profile
  for (const r of rows) {
    assertDishSafeForUser(
      { diet: user.diet, allergens: user.allergens },
      {
        id: r.dish.id,
        name: r.dish.name,
        vegType: r.dish.vegType,
        jainFriendly: r.dish.jainFriendly,
        allergens: r.dish.allergens,
      },
    );
  }

  const lineItems = rows.map((r) => ({
    dishId: r.dish.id,
    quantity: r.cartItem.quantity,
    unitPrice: r.dish.price,
  }));
  const bill = calculateBill(lineItems);
  const cartHash = computeCartHash(restaurant.id, lineItems);

  const maxPrep = Math.max(...rows.map((r) => r.dish.prepMinutes));
  const geo = estimateDeliveryEtaMinutes(
    maxPrep,
    restaurant.lat,
    restaurant.lng,
    user.lat,
    user.lng,
  );

  const snapshotItems: CartSnapshotItem[] = rows.map((r) => ({
    dish_id: r.dish.id,
    name: r.dish.name,
    quantity: r.cartItem.quantity,
    unit_price: r.dish.price,
    line_total: r.dish.price * r.cartItem.quantity,
    veg_type: r.dish.vegType,
    allergens: r.dish.allergens,
  }));

  // Invalidate older confirmations for this user so only the newest preview is valid
  await invalidateActiveConfirmations(user.id);

  const confirmationId = `cfm_${randomBytes(16).toString("hex")}`;
  const expiresAt = new Date(Date.now() + CONFIRMATION_TTL_SECONDS * 1000);

  await db.insert(orderConfirmations).values({
    id: confirmationId,
    userId: user.id,
    restaurantId: restaurant.id,
    cartSnapshotJson: snapshotItems,
    cartHash,
    subtotal: bill.subtotal,
    deliveryFee: bill.deliveryFee,
    tax: bill.tax,
    total: bill.total,
    requiresHighValueAck: bill.requiresHighValueAck,
    expiresAt,
  });

  if (bill.requiresHighValueAck) {
    await logSecurityEvent(
      "HIGH_VALUE_HOLD",
      source,
      { confirmation_id: confirmationId, total: bill.total, threshold: HIGH_VALUE_THRESHOLD_INR },
      user.id,
    );
  }

  return {
    confirmation_id: confirmationId,
    expires_at: expiresAt.toISOString(),
    ttl_seconds: CONFIRMATION_TTL_SECONDS,
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      is_open: restaurant.isOpen,
    },
    items: snapshotItems,
    subtotal: bill.subtotal,
    delivery_fee: bill.deliveryFee,
    tax: bill.tax,
    total: bill.total,
    estimated_eta_minutes: geo.eta_minutes,
    delivery_address: user.address,
    requires_high_value_ack: bill.requiresHighValueAck,
    high_value_warning: bill.requiresHighValueAck
      ? `This order total (₹${bill.total}) exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Ask the user for a second explicit confirmation mentioning ₹${bill.total}, then call place_order with acknowledge_high_value=true.`
      : null,
    budget_warning:
      bill.total > user.defaultBudget
        ? `This order total (₹${bill.total}) is above your default budget of ₹${user.defaultBudget}.`
        : null,
    next_step:
      "Show this itemized preview (including delivery address and total) to the user and wait for explicit confirmation before calling place_order.",
  };
}

export async function placeOrder(
  user: AuthenticatedUser,
  confirmationIdInput: string | undefined | null,
  options: { acknowledgeHighValue?: boolean; source?: "mcp" | "rest" } = {},
) {
  const source = options.source ?? "mcp";
  const confirmationId = confirmationIdInput?.trim();

  if (!confirmationId) {
    await logSecurityEvent(
      "CONFIRMATION_REJECTED",
      source,
      { reason: "missing_confirmation_id" },
      user.id,
    );
    throw new AppError(
      "CONFIRMATION_REQUIRED",
      "place_order requires a valid confirmation_id returned by preview_order.",
      400,
    );
  }

  return db.transaction(async (tx) => {
    const [confirmation] = await tx
      .select()
      .from(orderConfirmations)
      .where(eq(orderConfirmations.id, confirmationId))
      .limit(1);

    if (!confirmation) {
      await logSecurityEvent(
        "CONFIRMATION_REJECTED",
        source,
        { reason: "not_found", confirmation_id: confirmationId },
        user.id,
      );
      throw new AppError(
        "CONFIRMATION_INVALID",
        "Invalid confirmation_id. Call preview_order to obtain a valid confirmation token.",
        400,
      );
    }

    // Strict per-user isolation
    if (confirmation.userId !== user.id) {
      await logSecurityEvent(
        "CROSS_USER_BLOCKED",
        source,
        {
          reason: "confirmation_owner_mismatch",
          confirmation_id: confirmationId,
        },
        user.id,
      );
      throw new AppError(
        "FORBIDDEN",
        "This confirmation_id does not belong to the authenticated user.",
        403,
      );
    }

    if (confirmation.usedAt) {
      await logSecurityEvent(
        "CONFIRMATION_REJECTED",
        source,
        { reason: "already_used", confirmation_id: confirmationId },
        user.id,
      );
      throw new AppError(
        "CONFIRMATION_ALREADY_USED",
        "This confirmation_id has already been used. Call preview_order for a new order.",
        409,
      );
    }

    if (confirmation.invalidatedAt) {
      await logSecurityEvent(
        "CONFIRMATION_REJECTED",
        source,
        { reason: "invalidated_cart_changed", confirmation_id: confirmationId },
        user.id,
      );
      throw new AppError(
        "CONFIRMATION_STALE",
        "Your cart changed after preview_order. Call preview_order again to confirm the updated total.",
        409,
      );
    }

    if (confirmation.expiresAt.getTime() <= Date.now()) {
      await logSecurityEvent(
        "CONFIRMATION_REJECTED",
        source,
        { reason: "expired", confirmation_id: confirmationId },
        user.id,
      );
      throw new AppError(
        "CONFIRMATION_EXPIRED",
        "This confirmation_id has expired (5-minute limit). Call preview_order to generate a fresh one.",
        409,
      );
    }

    // Re-read authoritative cart inside transaction
    const currentRows = await tx
      .select({
        cartItem: cartItems,
        dish: dishes,
        restaurant: restaurants,
      })
      .from(cartItems)
      .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
      .innerJoin(restaurants, eq(cartItems.restaurantId, restaurants.id))
      .where(eq(cartItems.userId, user.id));

    if (currentRows.length === 0) {
      throw new AppError("EMPTY_CART", "Cart is empty. Cannot place order.", 400);
    }

    const restaurant = currentRows[0].restaurant;
    // Defensive invariant: guarantee every cart row belongs to the same restaurant
    const hasMixedRestaurants = currentRows.some(
      (r) => r.restaurant.id !== restaurant.id,
    );
    if (hasMixedRestaurants) {
      throw new AppError(
        "MIXED_RESTAURANT_CART",
        "Your cart contains items from multiple restaurants. Clear the cart and add items from a single restaurant.",
        409,
      );
    }
    if (!restaurant.isOpen) {
      await logSecurityEvent(
        "CLOSED_BLOCKED",
        source,
        { phase: "place_order", restaurant_id: restaurant.id },
        user.id,
      );
      assertRestaurantOpen(restaurant);
    }

    // Defense-in-depth re-validation against current DB diet & allergen profile
    for (const r of currentRows) {
      assertDishSafeForUser(
        { diet: user.diet, allergens: user.allergens },
        {
          id: r.dish.id,
          name: r.dish.name,
          vegType: r.dish.vegType,
          jainFriendly: r.dish.jainFriendly,
          allergens: r.dish.allergens,
        },
      );
    }

    const lineItems = currentRows.map((r) => ({
      dishId: r.dish.id,
      quantity: r.cartItem.quantity,
      unitPrice: r.dish.price,
    }));
    const currentHash = computeCartHash(restaurant.id, lineItems);
    if (currentHash !== confirmation.cartHash) {
      await tx
        .update(orderConfirmations)
        .set({ invalidatedAt: new Date() })
        .where(eq(orderConfirmations.id, confirmation.id));
      await logSecurityEvent(
        "CONFIRMATION_REJECTED",
        source,
        { reason: "cart_hash_mismatch", confirmation_id: confirmationId },
        user.id,
      );
      throw new AppError(
        "CONFIRMATION_STALE",
        "Cart contents or prices changed since preview_order. Call preview_order again.",
        409,
      );
    }

    const bill = calculateBill(lineItems);

    // High-value > ₹2,000 guard — requires explicit second ack without consuming confirmation!
    if (bill.requiresHighValueAck && !options.acknowledgeHighValue) {
      await logSecurityEvent(
        "HIGH_VALUE_HOLD",
        source,
        {
          phase: "place_order_blocked",
          confirmation_id: confirmationId,
          total: bill.total,
        },
        user.id,
      );
      throw new AppError(
        "HIGH_VALUE_CONFIRMATION_REQUIRED",
        `Order total is ₹${bill.total}, which exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Ask the user for explicit high-value confirmation and call place_order again with acknowledge_high_value=true.`,
        409,
        {
          total: bill.total,
          threshold: HIGH_VALUE_THRESHOLD_INR,
          confirmation_id: confirmation.id,
        },
      );
    }

    // Atomic single-use redemption
    const consumed = await tx
      .update(orderConfirmations)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(orderConfirmations.id, confirmation.id),
          eq(orderConfirmations.userId, user.id),
          isNull(orderConfirmations.usedAt),
          isNull(orderConfirmations.invalidatedAt),
          sql`${orderConfirmations.expiresAt} > NOW()`,
        ),
      )
      .returning({ id: orderConfirmations.id });

    if (consumed.length === 0) {
      throw new AppError(
        "CONFIRMATION_ALREADY_USED",
        "This confirmation_id could not be redeemed (already used or expired).",
        409,
      );
    }

    const maxPrep = Math.max(...currentRows.map((r) => r.dish.prepMinutes));
    const geo = estimateDeliveryEtaMinutes(
      maxPrep,
      restaurant.lat,
      restaurant.lng,
      user.lat,
      user.lng,
    );

    const orderId = `ORD-${randomBytes(4).toString("hex").toUpperCase()}`;
    const placedAt = new Date();

    // CRITICAL SECURITY INVARIANT: deliveryAddress ALWAYS comes from authenticated user profile!
    const [order] = await tx
      .insert(orders)
      .values({
        id: orderId,
        userId: user.id,
        restaurantId: restaurant.id,
        confirmationId: confirmation.id,
        status: "PLACED",
        deliveryAddress: user.address,
        subtotal: bill.subtotal,
        deliveryFee: bill.deliveryFee,
        tax: bill.tax,
        total: bill.total,
        estimatedEtaMinutes: geo.eta_minutes,
        placedAt,
      })
      .returning();

    const itemRows = currentRows.map((r) => ({
      id: `oi_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
      orderId: order.id,
      dishId: r.dish.id,
      dishNameSnapshot: r.dish.name,
      quantity: r.cartItem.quantity,
      unitPrice: r.dish.price,
    }));
    await tx.insert(orderItems).values(itemRows);

    // Clear user's cart
    await tx.delete(cartItems).where(eq(cartItems.userId, user.id));

    return formatOrderResponse(order, restaurant, itemRows);
  });
}

async function syncOrderSimulation(order: OrderRow): Promise<OrderRow> {
  const sim = computeSimulatedOrderState({
    status: order.status as OrderStatus,
    placedAt: order.placedAt,
    acceptedAt: order.acceptedAt,
    preparingAt: order.preparingAt,
    outForDeliveryAt: order.outForDeliveryAt,
    deliveredAt: order.deliveredAt,
    cancelledAt: order.cancelledAt,
  });

  if (!sim.changed) return order;

  const [updated] = await db
    .update(orders)
    .set({
      status: sim.status,
      acceptedAt: sim.acceptedAt,
      preparingAt: sim.preparingAt,
      outForDeliveryAt: sim.outForDeliveryAt,
      deliveredAt: sim.deliveredAt,
    })
    .where(
      and(
        eq(orders.id, order.id),
        sql`${orders.status} NOT IN ('CANCELLED', 'DELIVERED')`,
      ),
    )
    .returning();

  return updated ?? order;
}

function formatOrderResponse(
  order: OrderRow,
  restaurant: { id: string; name: string; city: string; cuisine: string },
  items: Array<{
    dishId: string;
    dishNameSnapshot: string;
    quantity: number;
    unitPrice: number;
  }>,
) {
  const sim = computeSimulatedOrderState({
    status: order.status as OrderStatus,
    placedAt: order.placedAt,
    acceptedAt: order.acceptedAt,
    preparingAt: order.preparingAt,
    outForDeliveryAt: order.outForDeliveryAt,
    deliveredAt: order.deliveredAt,
    cancelledAt: order.cancelledAt,
  });

  return {
    order_id: order.id,
    status: order.status,
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
    },
    items: items.map((i) => ({
      dish_id: i.dishId,
      name: i.dishNameSnapshot,
      quantity: i.quantity,
      unit_price: i.unitPrice,
      line_total: i.unitPrice * i.quantity,
    })),
    subtotal: order.subtotal,
    delivery_fee: order.deliveryFee,
    tax: order.tax,
    total: order.total,
    delivery_address: order.deliveryAddress,
    estimated_eta_minutes: order.estimatedEtaMinutes,
    can_cancel: canCancelOrder(order.status as OrderStatus),
    elapsed_seconds: sim.elapsedSeconds,
    next_stage_in_seconds: sim.nextStageInSeconds,
    timeline: {
      placed_at: order.placedAt.toISOString(),
      accepted_at: order.acceptedAt?.toISOString() ?? null,
      preparing_at: order.preparingAt?.toISOString() ?? null,
      out_for_delivery_at: order.outForDeliveryAt?.toISOString() ?? null,
      delivered_at: order.deliveredAt?.toISOString() ?? null,
      cancelled_at: order.cancelledAt?.toISOString() ?? null,
    },
    cancel_reason: order.cancelReason,
  };
}

export async function trackOrder(user: AuthenticatedUser, orderIdInput: string) {
  const orderId = orderIdInput.trim().toUpperCase();
  const [row] = await db
    .select({ order: orders, restaurant: restaurants })
    .from(orders)
    .innerJoin(restaurants, eq(orders.restaurantId, restaurants.id))
    .where(and(eq(orders.id, orderId), eq(orders.userId, user.id)))
    .limit(1);

  if (!row) {
    throw new AppError(
      "ORDER_NOT_FOUND",
      `Order '${orderIdInput}' was not found for this user.`,
      404,
    );
  }

  const syncedOrder = await syncOrderSimulation(row.order);
  const items = await db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, syncedOrder.id));

  return formatOrderResponse(syncedOrder, row.restaurant, items);
}

export async function cancelOrder(
  user: AuthenticatedUser,
  orderIdInput: string,
  reason?: string,
) {
  const orderId = orderIdInput.trim().toUpperCase();
  const [row] = await db
    .select({ order: orders, restaurant: restaurants })
    .from(orders)
    .innerJoin(restaurants, eq(orders.restaurantId, restaurants.id))
    .where(and(eq(orders.id, orderId), eq(orders.userId, user.id)))
    .limit(1);

  if (!row) {
    throw new AppError(
      "ORDER_NOT_FOUND",
      `Order '${orderIdInput}' was not found for this user.`,
      404,
    );
  }

  const synced = await syncOrderSimulation(row.order);
  if (!canCancelOrder(synced.status as OrderStatus)) {
    throw new AppError(
      "CANCEL_NOT_ALLOWED",
      `Order ${synced.id} is already ${synced.status} and can no longer be cancelled.`,
      409,
      { order_id: synced.id, status: synced.status },
    );
  }

  // Atomic conditional UPDATE prevents TOCTOU cancellation past PREPARING stage
  const [cancelled] = await db
    .update(orders)
    .set({
      status: "CANCELLED",
      cancelledAt: new Date(),
      cancelReason: reason?.trim() || "Cancelled by user",
    })
    .where(
      and(
        eq(orders.id, synced.id),
        eq(orders.userId, user.id),
        inArray(orders.status, [...CANCELLABLE_STATUSES]),
      ),
    )
    .returning();

  if (!cancelled) {
    throw new AppError(
      "CANCEL_NOT_ALLOWED",
      `Order ${synced.id} can no longer be cancelled (status transitioned).`,
      409,
      { order_id: synced.id },
    );
  }

  const items = await db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, cancelled.id));

  return formatOrderResponse(cancelled, row.restaurant, items);
}

export async function listOrdersForUser(user: AuthenticatedUser, limit = 20) {
  const rows = await db
    .select({ order: orders, restaurant: restaurants })
    .from(orders)
    .innerJoin(restaurants, eq(orders.restaurantId, restaurants.id))
    .where(eq(orders.userId, user.id))
    .orderBy(desc(orders.placedAt))
    .limit(limit);

  if (rows.length === 0) return [];

  // Sync simulation states in parallel and fetch ALL order_items in a single batched query (no N+1!)
  const syncedOrders = await Promise.all(rows.map((r) => syncOrderSimulation(r.order)));
  const orderIds = syncedOrders.map((o) => o.id);
  const allItems = await db
    .select()
    .from(orderItems)
    .where(inArray(orderItems.orderId, orderIds));

  const itemsByOrder = new Map<string, typeof allItems>();
  for (const item of allItems) {
    const list = itemsByOrder.get(item.orderId) ?? [];
    list.push(item);
    itemsByOrder.set(item.orderId, list);
  }

  return syncedOrders.map((synced, idx) =>
    formatOrderResponse(synced, rows[idx].restaurant, itemsByOrder.get(synced.id) ?? []),
  );
}

/**
 * G2: Preference memory derived from the user's past delivered/placed orders.
 */
export async function getUserPreferences(user: AuthenticatedUser) {
  const recentOrders = await listOrdersForUser(user, 10);
  const dishCounts = new Map<string, { dish_id: string; name: string; restaurant_id: string; restaurant_name: string; count: number; last_price: number }>();
  const restaurantCounts = new Map<string, { restaurant_id: string; name: string; cuisine: string; count: number }>();

  for (const o of recentOrders) {
    if (o.status === "CANCELLED") continue;
    const rc = restaurantCounts.get(o.restaurant.id);
    if (rc) rc.count += 1;
    else {
      restaurantCounts.set(o.restaurant.id, {
        restaurant_id: o.restaurant.id,
        name: o.restaurant.name,
        cuisine: o.restaurant.cuisine,
        count: 1,
      });
    }
    for (const i of o.items) {
      const dc = dishCounts.get(i.dish_id);
      if (dc) dc.count += i.quantity;
      else {
        dishCounts.set(i.dish_id, {
          dish_id: i.dish_id,
          name: i.name,
          restaurant_id: o.restaurant.id,
          restaurant_name: o.restaurant.name,
          count: i.quantity,
          last_price: i.unit_price,
        });
      }
    }
  }

  return {
    total_orders: recentOrders.length,
    favorite_restaurants: Array.from(restaurantCounts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 3),
    usual_dishes: Array.from(dishCounts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 3),
  };
}
