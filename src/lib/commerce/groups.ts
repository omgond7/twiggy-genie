import { randomBytes, randomUUID } from "crypto";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  cartItems,
  dishes,
  groupOrderItems,
  groupOrderMembers,
  groupOrders,
  orderConfirmations,
  restaurants,
} from "@/db/schema";
import { hashToken, type AuthenticatedUser } from "@/lib/auth";
import { calculateBill } from "@/lib/commerce/billing";
import { previewOrder } from "@/lib/commerce/orders";
import { FEE_POLICY_SUMMARY, HIGH_VALUE_THRESHOLD_INR } from "@/lib/constants";
import { AppError } from "@/lib/errors";
import { logSecurityEvent } from "@/lib/security/audit";
import {
  assertDishSafeForUser,
  assertRestaurantOpen,
  assertValidQuantity,
  evaluateDishSafety,
} from "@/lib/security/guardrails";
import {
  normalizeAllergens,
  normalizeDiet,
  normalizeDishId,
  normalizeRestaurantId,
} from "@/lib/security/normalizer";
import { sanitizeRestaurantText, sanitizeUntrustedLabel } from "@/lib/security/sanitizer";

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // unambiguous chars (no O/0/I/1)

function generateGroupCode(): string {
  const bytes = randomBytes(6);
  let code = "";
  for (let i = 0; i < 6; i += 1) {
    code += CODE_CHARS[bytes[i] % CODE_CHARS.length];
  }
  return `TWG-${code}`;
}

export function normalizeGroupCode(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "");
  if (cleaned.startsWith("TWG-")) return cleaned;
  if (cleaned.length === 6) return `TWG-${cleaned}`;
  return cleaned;
}

const DIET_STRICTNESS: Record<string, number> = {
  nonveg: 0,
  eggetarian: 1,
  veg: 2,
  jain: 3,
};

export async function createGroupOrder(
  host: AuthenticatedUser,
  restaurantIdInput: string,
  titleInput?: string,
) {
  const restaurantId = normalizeRestaurantId(restaurantIdInput);
  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, restaurantId))
    .limit(1);

  if (!restaurant) {
    throw new AppError(
      "RESTAURANT_NOT_FOUND",
      `Restaurant '${restaurantIdInput}' was not found.`,
      404,
    );
  }
  if (!restaurant.isOpen) {
    await logSecurityEvent(
      "CLOSED_BLOCKED",
      "rest",
      { phase: "create_group_order", restaurant_id: restaurant.id },
      host.id,
    );
    assertRestaurantOpen(restaurant);
  }

  const id = `grp_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const code = generateGroupCode();
  const title =
    titleInput?.trim().slice(0, 80) ||
    `${host.name.split(" ")[0]}'s order from ${sanitizeUntrustedLabel(restaurant.name).label}`;
  const expiresAt = new Date(Date.now() + 6 * 60 * 60 * 1000); // 6 hours

  const rawMemberToken = `twg_grp_${randomBytes(18).toString("base64url")}`;
  const memberId = `gm_${randomUUID().replace(/-/g, "").slice(0, 16)}`;

  await db.transaction(async (tx) => {
    await tx.insert(groupOrders).values({
      id,
      code,
      title,
      hostUserId: host.id,
      restaurantId: restaurant.id,
      status: "OPEN",
      expiresAt,
    });

    await tx.insert(groupOrderMembers).values({
      id: memberId,
      groupOrderId: id,
      userId: host.id,
      displayName: host.name.trim().slice(0, 40) || "Host",
      diet: host.diet,
      allergens: normalizeAllergens(host.allergens),
      isHost: true,
      tokenHash: hashToken(rawMemberToken),
    });
  });

  const summary = await getGroupOrderSummary(code);
  return {
    ...summary,
    host_member_id: memberId,
    member_token: rawMemberToken,
    share_path: `/group/${code}`,
  };
}

export async function listGroupOrdersForHost(host: AuthenticatedUser) {
  const rows = await db
    .select({
      group: groupOrders,
      restaurant: restaurants,
    })
    .from(groupOrders)
    .innerJoin(restaurants, eq(groupOrders.restaurantId, restaurants.id))
    .where(eq(groupOrders.hostUserId, host.id))
    .orderBy(desc(groupOrders.createdAt))
    .limit(15);

  const results = [];
  for (const r of rows) {
    const members = await db
      .select({ id: groupOrderMembers.id })
      .from(groupOrderMembers)
      .where(eq(groupOrderMembers.groupOrderId, r.group.id));
    const items = await db
      .select({
        quantity: groupOrderItems.quantity,
        price: dishes.price,
      })
      .from(groupOrderItems)
      .innerJoin(dishes, eq(groupOrderItems.dishId, dishes.id))
      .where(eq(groupOrderItems.groupOrderId, r.group.id));

    const subtotal = items.reduce((s, i) => s + i.quantity * i.price, 0);
    results.push({
      id: r.group.id,
      code: r.group.code,
      title: r.group.title,
      status: r.group.status,
      restaurant: {
        id: r.restaurant.id,
        name: sanitizeUntrustedLabel(r.restaurant.name).label,
        city: r.restaurant.city,
        cuisine: r.restaurant.cuisine,
        is_open: r.restaurant.isOpen,
      },
      member_count: members.length,
      item_count: items.reduce((s, i) => s + i.quantity, 0),
      subtotal,
      share_path: `/group/${r.group.code}`,
      created_at: r.group.createdAt.toISOString(),
    });
  }
  return results;
}

export async function getGroupOrderSummary(codeInput: string) {
  const code = normalizeGroupCode(codeInput);
  const [row] = await db
    .select({ group: groupOrders, restaurant: restaurants })
    .from(groupOrders)
    .innerJoin(restaurants, eq(groupOrders.restaurantId, restaurants.id))
    .where(eq(groupOrders.code, code))
    .limit(1);

  if (!row) {
    throw new AppError("NOT_FOUND", `Group order '${codeInput}' was not found.`, 404);
  }

  const members = await db
    .select()
    .from(groupOrderMembers)
    .where(eq(groupOrderMembers.groupOrderId, row.group.id))
    .orderBy(asc(groupOrderMembers.joinedAt));

  const itemRows = await db
    .select({
      item: groupOrderItems,
      dish: dishes,
    })
    .from(groupOrderItems)
    .innerJoin(dishes, eq(groupOrderItems.dishId, dishes.id))
    .where(eq(groupOrderItems.groupOrderId, row.group.id))
    .orderBy(asc(groupOrderItems.createdAt));

  // Union of ALL members' allergens & strictest diet across the group
  const unionAllergensSet = new Set<string>();
  let strictestDiet = "nonveg";
  for (const m of members) {
    for (const a of normalizeAllergens(m.allergens)) {
      unionAllergensSet.add(a);
    }
    if ((DIET_STRICTNESS[m.diet] ?? 0) > (DIET_STRICTNESS[strictestDiet] ?? 0)) {
      strictestDiet = m.diet;
    }
  }
  const unionAllergens = Array.from(unionAllergensSet).sort();

  const allLineItems = itemRows.map((r) => ({
    dishId: r.dish.id,
    quantity: r.item.quantity,
    unitPrice: r.dish.price,
  }));
  const bill = calculateBill(allLineItems);

  const dietTotals: Record<string, number> = { veg: 0, jain: 0, egg: 0, nonveg: 0 };
  const itemsByMember = new Map<
    string,
    Array<{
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
    }>
  >();

  for (const r of itemRows) {
    const lineTotal = r.dish.price * r.item.quantity;
    if (r.dish.jainFriendly && r.dish.vegType === "veg") dietTotals.jain += lineTotal;
    else if (r.dish.vegType === "veg") dietTotals.veg += lineTotal;
    else if (r.dish.vegType === "egg") dietTotals.egg += lineTotal;
    else dietTotals.nonveg += lineTotal;

    const dishSafetyForOtherAllergens = members
      .filter((m) => m.id !== r.item.memberId && m.allergens.length > 0)
      .flatMap((m) => {
        const evalRes = evaluateDishSafety(
          { diet: "nonveg", allergens: m.allergens },
          {
            id: r.dish.id,
            name: r.dish.name,
            vegType: r.dish.vegType,
            jainFriendly: r.dish.jainFriendly,
            allergens: r.dish.allergens,
          },
        );
        return evalRes.allergenConflicts.map(
          (a) => `${m.displayName} is allergic to ${a}`,
        );
      });

    const list = itemsByMember.get(r.item.memberId) ?? [];
    list.push({
      id: r.item.id,
      dish_id: r.dish.id,
      name: sanitizeUntrustedLabel(r.dish.name).label,
      veg_type: r.dish.vegType,
      jain_friendly: r.dish.jainFriendly,
      spice_level: r.dish.spiceLevel,
      allergens: r.dish.allergens,
      quantity: r.item.quantity,
      unit_price: r.dish.price,
      line_total: lineTotal,
      cross_member_allergen_alerts: Array.from(new Set(dishSafetyForOtherAllergens)),
    });
    itemsByMember.set(r.item.memberId, list);
  }

  // Proportional per-member bill split (exact sum guarantee!)
  const memberSubtotals = members.map((m) => {
    const mItems = itemsByMember.get(m.id) ?? [];
    return {
      member: m,
      items: mItems,
      subtotal: mItems.reduce((s, i) => s + i.line_total, 0),
    };
  });

  const sharedOverhead = bill.deliveryFee + bill.tax;
  const activeMembers = memberSubtotals.filter((x) => x.subtotal > 0);
  let assignedOverhead = 0;

  const memberSummaries = memberSubtotals.map((entry) => {
    let overheadShare = 0;
    if (entry.subtotal > 0 && bill.subtotal > 0) {
      const isLastActive =
        activeMembers.length > 0 &&
        activeMembers[activeMembers.length - 1].member.id === entry.member.id;
      if (isLastActive) {
        overheadShare = sharedOverhead - assignedOverhead;
      } else {
        overheadShare = Math.round((entry.subtotal / bill.subtotal) * sharedOverhead);
        assignedOverhead += overheadShare;
      }
    }

    return {
      id: entry.member.id,
      display_name: entry.member.displayName,
      diet: normalizeDiet(entry.member.diet),
      allergens: normalizeAllergens(entry.member.allergens),
      is_host: entry.member.isHost,
      subtotal: entry.subtotal,
      tax_and_delivery_share: overheadShare,
      total_share: entry.subtotal + overheadShare,
      items: entry.items,
    };
  });

  const hasCrossAllergenAlerts = memberSummaries.some((m) =>
    m.items.some((i) => i.cross_member_allergen_alerts.length > 0),
  );

  const sanitizedDesc = sanitizeRestaurantText(row.restaurant.description);

  return {
    id: row.group.id,
    code: row.group.code,
    title: row.group.title,
    status: row.group.status,
    placed_order_id: row.group.placedOrderId,
    expires_at: row.group.expiresAt.toISOString(),
    restaurant: {
      id: row.restaurant.id,
      name: sanitizeUntrustedLabel(row.restaurant.name).label,
      city: row.restaurant.city,
      cuisine: row.restaurant.cuisine,
      description: sanitizedDesc.wrapped,
      rating: row.restaurant.rating,
      open_hours: row.restaurant.openHours,
      is_open: row.restaurant.isOpen,
    },
    safety_summary: {
      union_allergens: unionAllergens,
      strictest_diet: strictestDiet,
      has_cross_member_allergen_alerts: hasCrossAllergenAlerts,
    },
    diet_breakdown: dietTotals,
    members: memberSummaries,
    member_count: members.length,
    item_count: itemRows.reduce((s, r) => s + r.item.quantity, 0),
    subtotal: bill.subtotal,
    delivery_fee: bill.deliveryFee,
    tax: bill.tax,
    total: bill.total,
    free_delivery_applied: bill.freeDeliveryApplied,
    requires_high_value_ack: bill.total > HIGH_VALUE_THRESHOLD_INR,
    fee_policy: FEE_POLICY_SUMMARY,
    updated_at: row.group.updatedAt.toISOString(),
  };
}

export async function getGroupMenu(codeInput: string) {
  const code = normalizeGroupCode(codeInput);
  const [row] = await db
    .select({ group: groupOrders, restaurant: restaurants })
    .from(groupOrders)
    .innerJoin(restaurants, eq(groupOrders.restaurantId, restaurants.id))
    .where(eq(groupOrders.code, code))
    .limit(1);

  if (!row) {
    throw new AppError("NOT_FOUND", `Group order '${codeInput}' was not found.`, 404);
  }

  const rawDishes = await db
    .select()
    .from(dishes)
    .where(eq(dishes.restaurantId, row.restaurant.id));

  return rawDishes
    .map((d) => ({
      id: d.id,
      name: sanitizeUntrustedLabel(d.name).label,
      veg_type: d.vegType,
      jain_friendly: d.jainFriendly,
      spice_level: d.spiceLevel,
      allergens: d.allergens,
      price: d.price,
      prep_minutes: d.prepMinutes,
      rating: d.rating,
    }))
    .sort((a, b) => b.rating - a.rating);
}

export async function joinGroupOrder(
  codeInput: string,
  input: {
    displayName: string;
    diet?: string;
    allergens?: string[];
    userId?: string | null;
  },
) {
  const code = normalizeGroupCode(codeInput);
  const [group] = await db
    .select()
    .from(groupOrders)
    .where(eq(groupOrders.code, code))
    .limit(1);

  if (!group) {
    throw new AppError("NOT_FOUND", `Group order '${codeInput}' was not found.`, 404);
  }
  if (group.status !== "OPEN") {
    throw new AppError("CONFLICT", `Group order ${code} is ${group.status} and no longer accepts new members.`, 409);
  }
  if (group.expiresAt.getTime() <= Date.now()) {
    throw new AppError("CONFLICT", `Group order ${code} has expired.`, 409);
  }

  const rawMemberToken = `twg_grp_${randomBytes(18).toString("base64url")}`;
  const memberId = `gm_${randomUUID().replace(/-/g, "").slice(0, 16)}`;

  await db.insert(groupOrderMembers).values({
    id: memberId,
    groupOrderId: group.id,
    userId: input.userId ?? null,
    displayName: input.displayName.trim().slice(0, 40),
    diet: normalizeDiet(input.diet),
    allergens: normalizeAllergens(input.allergens),
    isHost: false,
    tokenHash: hashToken(rawMemberToken),
  });

  await db
    .update(groupOrders)
    .set({ updatedAt: new Date() })
    .where(eq(groupOrders.id, group.id));

  return {
    member_id: memberId,
    member_token: rawMemberToken,
    group: await getGroupOrderSummary(code),
  };
}

async function resolveGroupMember(codeInput: string, memberToken: string) {
  const code = normalizeGroupCode(codeInput);
  const [row] = await db
    .select({
      group: groupOrders,
      restaurant: restaurants,
      member: groupOrderMembers,
    })
    .from(groupOrders)
    .innerJoin(restaurants, eq(groupOrders.restaurantId, restaurants.id))
    .innerJoin(groupOrderMembers, eq(groupOrderMembers.groupOrderId, groupOrders.id))
    .where(
      and(
        eq(groupOrders.code, code),
        eq(groupOrderMembers.tokenHash, hashToken(memberToken.trim())),
      ),
    )
    .limit(1);

  if (!row) {
    throw new AppError("UNAUTHORIZED", "Invalid group member token. Please join the group first.", 401);
  }
  if (row.group.status !== "OPEN") {
    throw new AppError("CONFLICT", `Group order ${code} is ${row.group.status} and locked.`, 409);
  }
  return row;
}

export async function addGroupOrderItem(
  codeInput: string,
  memberToken: string,
  dishIdInput: string,
  quantity = 1,
) {
  assertValidQuantity(quantity);
  const { group, restaurant, member } = await resolveGroupMember(codeInput, memberToken);
  if (!restaurant.isOpen) {
    assertRestaurantOpen(restaurant);
  }

  const dishId = normalizeDishId(dishIdInput);
  const [dish] = await db
    .select()
    .from(dishes)
    .where(and(eq(dishes.id, dishId), eq(dishes.restaurantId, restaurant.id)))
    .limit(1);

  if (!dish) {
    throw new AppError(
      "DISH_NOT_FOUND",
      `Dish '${dishIdInput}' does not belong to ${restaurant.name} (${restaurant.id}).`,
      404,
    );
  }

  // Strictly enforce THIS member's diet & allergens in code
  assertDishSafeForUser(
    { diet: member.diet, allergens: member.allergens },
    {
      id: dish.id,
      name: dish.name,
      vegType: dish.vegType,
      jainFriendly: dish.jainFriendly,
      allergens: dish.allergens,
    },
  );

  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${member.id}))`);

    const [existing] = await tx
      .select()
      .from(groupOrderItems)
      .where(
        and(
          eq(groupOrderItems.memberId, member.id),
          eq(groupOrderItems.dishId, dish.id),
        ),
      )
      .limit(1);

    if (existing) {
      const nextQty = existing.quantity + quantity;
      assertValidQuantity(nextQty);
      await tx
        .update(groupOrderItems)
        .set({
          quantity: nextQty,
          unitPriceSnapshot: dish.price,
          updatedAt: new Date(),
        })
        .where(eq(groupOrderItems.id, existing.id));
    } else {
      await tx.insert(groupOrderItems).values({
        id: `gi_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
        groupOrderId: group.id,
        memberId: member.id,
        dishId: dish.id,
        quantity,
        unitPriceSnapshot: dish.price,
      });
    }

    await tx
      .update(groupOrders)
      .set({ updatedAt: new Date() })
      .where(eq(groupOrders.id, group.id));
  });

  return getGroupOrderSummary(group.code);
}

export async function updateGroupOrderItem(
  codeInput: string,
  memberToken: string,
  itemId: string,
  quantity: number,
) {
  const { group, member } = await resolveGroupMember(codeInput, memberToken);
  if (!Number.isInteger(quantity) || quantity < 0) {
    throw new AppError("INVALID_QUANTITY", "Quantity must be a non-negative integer.", 400);
  }

  const [existing] = await db
    .select()
    .from(groupOrderItems)
    .where(
      and(
        eq(groupOrderItems.id, itemId),
        eq(groupOrderItems.groupOrderId, group.id),
        eq(groupOrderItems.memberId, member.id),
      ),
    )
    .limit(1);

  if (!existing) {
    throw new AppError("NOT_FOUND", "Group order item not found for this member.", 404);
  }

  if (quantity === 0) {
    await db.delete(groupOrderItems).where(eq(groupOrderItems.id, existing.id));
  } else {
    assertValidQuantity(quantity);
    await db
      .update(groupOrderItems)
      .set({ quantity, updatedAt: new Date() })
      .where(eq(groupOrderItems.id, existing.id));
  }

  await db
    .update(groupOrders)
    .set({ updatedAt: new Date() })
    .where(eq(groupOrders.id, group.id));

  return getGroupOrderSummary(group.code);
}

/**
 * Host checkout bridge: aggregates every member's dishes into the host's personal cart
 * (validating restaurant open + host safety overrides? NO — flags any conflict cleanly!)
 * and calls the exact same previewOrder() flow to issue a single-use confirmation_id!
 */
export async function checkoutGroupOrderToPreview(
  host: AuthenticatedUser,
  codeInput: string,
) {
  const code = normalizeGroupCode(codeInput);
  const [row] = await db
    .select({ group: groupOrders, restaurant: restaurants })
    .from(groupOrders)
    .innerJoin(restaurants, eq(groupOrders.restaurantId, restaurants.id))
    .where(eq(groupOrders.code, code))
    .limit(1);

  if (!row) {
    throw new AppError("NOT_FOUND", `Group order '${codeInput}' was not found.`, 404);
  }
  if (row.group.hostUserId !== host.id) {
    throw new AppError("FORBIDDEN", "Only the group host can send this group order to checkout.", 403);
  }
  if (!row.restaurant.isOpen) {
    assertRestaurantOpen(row.restaurant);
  }

  const items = await db
    .select({ item: groupOrderItems, dish: dishes })
    .from(groupOrderItems)
    .innerJoin(dishes, eq(groupOrderItems.dishId, dishes.id))
    .where(eq(groupOrderItems.groupOrderId, row.group.id));

  if (items.length === 0) {
    throw new AppError("EMPTY_CART", "Add at least one item to the group order before checking out.", 400);
  }

  // Merge duplicate dish IDs across members
  const merged = new Map<string, { dish: typeof items[number]["dish"]; qty: number }>();
  for (const r of items) {
    const cur = merged.get(r.dish.id);
    if (cur) cur.qty += r.item.quantity;
    else merged.set(r.dish.id, { dish: r.dish, qty: r.item.quantity });
  }

  // Safety note: every item passed its OWN member's check; ensure host cart accepts group quantities (capped at 20)
  for (const entry of merged.values()) {
    assertValidQuantity(entry.qty);
    // Keep host's safety invariant strict so previewOrder never crashes unexpectedly
    assertDishSafeForUser(
      { diet: host.diet, allergens: host.allergens },
      {
        id: entry.dish.id,
        name: entry.dish.name,
        vegType: entry.dish.vegType,
        jainFriendly: entry.dish.jainFriendly,
        allergens: entry.dish.allergens,
      },
    );
  }

  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${host.id}))`);
    await tx.delete(cartItems).where(eq(cartItems.userId, host.id));

    for (const entry of merged.values()) {
      await tx.insert(cartItems).values({
        id: `ci_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
        userId: host.id,
        restaurantId: row.restaurant.id,
        dishId: entry.dish.id,
        quantity: entry.qty,
        unitPriceSnapshot: entry.dish.price,
      });
    }

    await tx
      .update(orderConfirmations)
      .set({ invalidatedAt: new Date() })
      .where(
        and(
          eq(orderConfirmations.userId, host.id),
          isNull(orderConfirmations.usedAt),
          isNull(orderConfirmations.invalidatedAt),
        ),
      );
  });

  const preview = await previewOrder(host, "rest");
  return {
    group_code: code,
    preview,
  };
}
