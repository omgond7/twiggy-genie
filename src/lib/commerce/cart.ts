import { randomUUID } from "crypto";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  cartItems,
  dishes,
  orderConfirmations,
  restaurants,
} from "@/db/schema";
import type { AuthenticatedUser } from "@/lib/auth";
import { calculateBill } from "@/lib/commerce/billing";
import { findSafeAlternatives } from "@/lib/commerce/restaurants";
import { FEE_POLICY_SUMMARY, FREE_DELIVERY_THRESHOLD_INR } from "@/lib/constants";
import { AppError } from "@/lib/errors";
import { estimateDeliveryEtaMinutes } from "@/lib/geo";
import { logSecurityEvent } from "@/lib/security/audit";
import {
  assertDishSafeForUser,
  assertRestaurantOpen,
  assertValidQuantity,
} from "@/lib/security/guardrails";
import { normalizeDishId } from "@/lib/security/normalizer";

export async function invalidateActiveConfirmations(userId: string): Promise<void> {
  await db
    .update(orderConfirmations)
    .set({ invalidatedAt: new Date() })
    .where(
      and(
        eq(orderConfirmations.userId, userId),
        isNull(orderConfirmations.usedAt),
        isNull(orderConfirmations.invalidatedAt),
      ),
    );
}

export async function getCartForUser(user: AuthenticatedUser) {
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
    return {
      is_empty: true,
      restaurant: null,
      items: [],
      item_count: 0,
      subtotal: 0,
      delivery_fee: 0,
      tax: 0,
      total: 0,
      free_delivery_applied: true,
      amount_to_free_delivery: 0,
      requires_high_value_reconfirm: false,
      high_value_threshold: 2000,
      estimated_eta_minutes: null,
      delivery_address: user.address,
      active_confirmation_id: null,
      fee_policy: FEE_POLICY_SUMMARY,
    };
  }

  const restaurant = rows[0].restaurant;
  const maxPrep = Math.max(...rows.map((r) => r.dish.prepMinutes));
  const geo = estimateDeliveryEtaMinutes(
    maxPrep,
    restaurant.lat,
    restaurant.lng,
    user.lat,
    user.lng,
  );

  // Use authoritative live dish price from DB
  const bill = calculateBill(
    rows.map((r) => ({
      dishId: r.dish.id,
      quantity: r.cartItem.quantity,
      unitPrice: r.dish.price,
    })),
  );

  const [activeConfirmation] = await db
    .select({ id: orderConfirmations.id, expiresAt: orderConfirmations.expiresAt })
    .from(orderConfirmations)
    .where(
      and(
        eq(orderConfirmations.userId, user.id),
        isNull(orderConfirmations.usedAt),
        isNull(orderConfirmations.invalidatedAt),
        gt(orderConfirmations.expiresAt, new Date()),
      ),
    )
    .orderBy(desc(orderConfirmations.createdAt))
    .limit(1);

  return {
    is_empty: false,
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      is_open: restaurant.isOpen,
      open_hours: restaurant.openHours,
    },
    items: rows.map((r) => ({
      dish_id: r.dish.id,
      name: r.dish.name,
      veg_type: r.dish.vegType,
      jain_friendly: r.dish.jainFriendly,
      spice_level: r.dish.spiceLevel,
      allergens: r.dish.allergens,
      quantity: r.cartItem.quantity,
      unit_price: r.dish.price,
      line_total: r.dish.price * r.cartItem.quantity,
      prep_minutes: r.dish.prepMinutes,
    })),
    item_count: rows.reduce((sum, r) => sum + r.cartItem.quantity, 0),
    subtotal: bill.subtotal,
    delivery_fee: bill.deliveryFee,
    tax: bill.tax,
    total: bill.total,
    free_delivery_applied: bill.freeDeliveryApplied,
    amount_to_free_delivery: bill.freeDeliveryApplied
      ? 0
      : Math.max(0, FREE_DELIVERY_THRESHOLD_INR - bill.subtotal),
    requires_high_value_reconfirm: bill.requiresHighValueAck,
    high_value_threshold: bill.highValueThreshold,
    estimated_eta_minutes: geo.eta_minutes,
    distance_km: geo.distance_km,
    delivery_address: user.address,
    active_confirmation_id: activeConfirmation?.id ?? null,
    active_confirmation_expires_at: activeConfirmation?.expiresAt.toISOString() ?? null,
    fee_policy: FEE_POLICY_SUMMARY,
  };
}

export async function addToCart(
  user: AuthenticatedUser,
  dishIdInput: string,
  quantity = 1,
  options: { replaceRestaurant?: boolean; source?: "mcp" | "rest" } = {},
) {
  const source = options.source ?? "mcp";
  assertValidQuantity(quantity);
  const dishId = normalizeDishId(dishIdInput);

  const [row] = await db
    .select({ dish: dishes, restaurant: restaurants })
    .from(dishes)
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(eq(dishes.id, dishId))
    .limit(1);

  if (!row) {
    throw new AppError("DISH_NOT_FOUND", `Dish '${dishIdInput}' was not found.`, 404, {
      dish_id: dishId,
    });
  }

  // Guardrail 1: Closed restaurant check
  if (!row.restaurant.isOpen) {
    await logSecurityEvent(
      "CLOSED_BLOCKED",
      source,
      { restaurant_id: row.restaurant.id, dish_id: dishId },
      user.id,
    );
    assertRestaurantOpen(row.restaurant);
  }

  // Guardrail 2 & 3: Diet & Allergen hard checks
  try {
    assertDishSafeForUser(
      { diet: user.diet, allergens: user.allergens },
      {
        id: row.dish.id,
        name: row.dish.name,
        vegType: row.dish.vegType,
        jainFriendly: row.dish.jainFriendly,
        allergens: row.dish.allergens,
      },
    );
  } catch (err) {
    if (err instanceof AppError) {
      await logSecurityEvent(
        err.code === "ALLERGEN_VIOLATION" ? "ALLERGEN_BLOCKED" : "DIET_BLOCKED",
        source,
        {
          dish_id: row.dish.id,
          dish_name: row.dish.name,
          user_diet: user.diet,
          user_allergens: user.allergens,
          ...(err.details ?? {}),
        },
        user.id,
      );
      const safeAlternatives = await findSafeAlternatives(
        user,
        row.dish.id,
        row.restaurant.id,
        4,
      );
      throw new AppError(err.code, err.message, err.status, {
        ...(err.details ?? {}),
        safe_alternatives: safeAlternatives,
      });
    }
    throw err;
  }

  // Guardrail 4: Atomic single-restaurant cart & quantity enforcement
  // Transaction-scoped advisory lock per user prevents concurrent add_to_cart calls
  // from racing past MAX_ITEM_QUANTITY or mixing items across two restaurants.
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${user.id}))`);

    const existingItems = await tx
      .select()
      .from(cartItems)
      .where(eq(cartItems.userId, user.id));

    const otherRestaurantItem = existingItems.find(
      (item) => item.restaurantId !== row.restaurant.id,
    );
    if (otherRestaurantItem) {
      if (!options.replaceRestaurant) {
        throw new AppError(
          "CROSS_RESTAURANT_CART",
          `Your cart already contains items from restaurant ${otherRestaurantItem.restaurantId}. Clear the cart or pass replace_restaurant=true to switch to ${row.restaurant.name} (${row.restaurant.id}).`,
          409,
          {
            current_restaurant_id: otherRestaurantItem.restaurantId,
            requested_restaurant_id: row.restaurant.id,
          },
        );
      }
      await tx.delete(cartItems).where(eq(cartItems.userId, user.id));
    }

    const existingSameDish = existingItems.find((i) => i.dishId === row.dish.id);
    if (existingSameDish && !otherRestaurantItem) {
      const newQuantity = existingSameDish.quantity + quantity;
      assertValidQuantity(newQuantity);
      await tx
        .update(cartItems)
        .set({
          quantity: newQuantity,
          unitPriceSnapshot: row.dish.price,
          updatedAt: new Date(),
        })
        .where(eq(cartItems.id, existingSameDish.id));
    } else {
      await tx.insert(cartItems).values({
        id: `ci_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
        userId: user.id,
        restaurantId: row.restaurant.id,
        dishId: row.dish.id,
        quantity,
        unitPriceSnapshot: row.dish.price,
      });
    }

    // Always invalidate any stale confirmation IDs whenever cart changes
    await tx
      .update(orderConfirmations)
      .set({ invalidatedAt: new Date() })
      .where(
        and(
          eq(orderConfirmations.userId, user.id),
          isNull(orderConfirmations.usedAt),
          isNull(orderConfirmations.invalidatedAt),
        ),
      );
  });

  return getCartForUser(user);
}

export async function updateCartItem(
  user: AuthenticatedUser,
  dishIdInput: string,
  quantity: number,
) {
  const dishId = normalizeDishId(dishIdInput);
  if (!Number.isInteger(quantity) || quantity < 0) {
    throw new AppError(
      "INVALID_QUANTITY",
      "Quantity must be a non-negative integer (0 removes the item).",
      400,
    );
  }

  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${user.id}))`);

    if (quantity === 0) {
      await tx
        .delete(cartItems)
        .where(and(eq(cartItems.userId, user.id), eq(cartItems.dishId, dishId)));
    } else {
      assertValidQuantity(quantity);

      const [existing] = await tx
        .select()
        .from(cartItems)
        .where(and(eq(cartItems.userId, user.id), eq(cartItems.dishId, dishId)))
        .limit(1);

      if (!existing) {
        throw new AppError("DISH_NOT_FOUND", `Dish '${dishId}' is not currently in your cart.`, 404);
      }

      await tx
        .update(cartItems)
        .set({ quantity, updatedAt: new Date() })
        .where(eq(cartItems.id, existing.id));
    }

    await tx
      .update(orderConfirmations)
      .set({ invalidatedAt: new Date() })
      .where(
        and(
          eq(orderConfirmations.userId, user.id),
          isNull(orderConfirmations.usedAt),
          isNull(orderConfirmations.invalidatedAt),
        ),
      );
  });

  return getCartForUser(user);
}

export async function clearCart(user: AuthenticatedUser) {
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${user.id}))`);
    await tx.delete(cartItems).where(eq(cartItems.userId, user.id));
    await tx
      .update(orderConfirmations)
      .set({ invalidatedAt: new Date() })
      .where(
        and(
          eq(orderConfirmations.userId, user.id),
          isNull(orderConfirmations.usedAt),
          isNull(orderConfirmations.invalidatedAt),
        ),
      );
  });
  return getCartForUser(user);
}
