import {
  HIGH_VALUE_THRESHOLD_INR,
  MAX_ITEM_QUANTITY,
  MIN_ITEM_QUANTITY,
  type Diet,
  type VegType,
} from "@/lib/constants";
import { AppError } from "@/lib/errors";
import { inferDishAllergensFromName, normalizeAllergens, normalizeDiet } from "@/lib/security/normalizer";

export interface UserSafetyProfile {
  diet: Diet | string;
  allergens: string[];
  defaultBudget?: number;
}

export interface DishSafetySubject {
  id: string;
  name: string;
  vegType: VegType | string;
  jainFriendly: boolean;
  allergens: string[];
}

export function isDietCompatible(userDietRaw: Diet | string, dish: Pick<DishSafetySubject, "vegType" | "jainFriendly">): boolean {
  const userDiet = normalizeDiet(userDietRaw);
  const vegType = (dish.vegType ?? "").toLowerCase();

  switch (userDiet) {
    case "jain":
      return vegType === "veg" && dish.jainFriendly === true;
    case "veg":
      return vegType === "veg";
    case "eggetarian":
      return vegType === "veg" || vegType === "egg";
    case "nonveg":
      return true;
    default:
      return vegType === "veg";
  }
}

export function findConflictingAllergens(
  userAllergensRaw: readonly string[],
  dish: Pick<DishSafetySubject, "name" | "allergens">,
): string[] {
  const userAllergens = new Set(normalizeAllergens(userAllergensRaw));
  if (userAllergens.size === 0) return [];

  const dishAllergens = new Set<string>([
    ...normalizeAllergens(dish.allergens),
    // Belt-and-suspenders: also catch obvious allergen words in dish names if metadata omitted them
    ...inferDishAllergensFromName(dish.name),
  ]);

  const conflicts: string[] = [];
  for (const a of userAllergens) {
    if (dishAllergens.has(a)) conflicts.push(a);
  }
  return conflicts.sort();
}

export interface SafetyEvaluation {
  safe: boolean;
  dietCompatible: boolean;
  allergenConflicts: string[];
  reasons: string[];
}

export function evaluateDishSafety(
  profile: UserSafetyProfile,
  dish: DishSafetySubject,
): SafetyEvaluation {
  const dietCompatible = isDietCompatible(profile.diet, dish);
  const allergenConflicts = findConflictingAllergens(profile.allergens, dish);
  const reasons: string[] = [];

  if (!dietCompatible) {
    const normalizedDiet = normalizeDiet(profile.diet);
    if (normalizedDiet === "jain") {
      reasons.push(
        `${dish.name} is not Jain-friendly (veg_type: ${dish.vegType}, jain_friendly: ${dish.jainFriendly}).`,
      );
    } else {
      reasons.push(
        `${dish.name} (${dish.vegType}) violates your ${normalizedDiet} diet preference.`,
      );
    }
  }

  if (allergenConflicts.length > 0) {
    reasons.push(
      `${dish.name} contains your restricted allergen(s): ${allergenConflicts.join(", ")}.`,
    );
  }

  return {
    safe: dietCompatible && allergenConflicts.length === 0,
    dietCompatible,
    allergenConflicts,
    reasons,
  };
}

export function assertValidQuantity(quantity: number): void {
  if (
    typeof quantity !== "number" ||
    !Number.isInteger(quantity) ||
    quantity < MIN_ITEM_QUANTITY ||
    quantity > MAX_ITEM_QUANTITY
  ) {
    throw new AppError(
      "INVALID_QUANTITY",
      `Quantity must be a whole number between ${MIN_ITEM_QUANTITY} and ${MAX_ITEM_QUANTITY}.`,
      400,
      { quantity, min: MIN_ITEM_QUANTITY, max: MAX_ITEM_QUANTITY },
    );
  }
}

export function assertRestaurantOpen(restaurant: { id: string; name: string; isOpen: boolean }): void {
  if (!restaurant.isOpen) {
    throw new AppError(
      "RESTAURANT_CLOSED",
      `${restaurant.name} (${restaurant.id}) is currently closed and cannot accept orders.`,
      409,
      { restaurant_id: restaurant.id, restaurant_name: restaurant.name, is_open: false },
    );
  }
}

export function assertDishSafeForUser(
  profile: UserSafetyProfile,
  dish: DishSafetySubject,
): void {
  const evaluation = evaluateDishSafety(profile, dish);
  if (!evaluation.dietCompatible) {
    throw new AppError(
      "DIET_VIOLATION",
      evaluation.reasons[0] ?? `${dish.name} violates your dietary profile.`,
      422,
      {
        dish_id: dish.id,
        dish_name: dish.name,
        dish_veg_type: dish.vegType,
        dish_jain_friendly: dish.jainFriendly,
        user_diet: normalizeDiet(profile.diet),
      },
    );
  }
  if (evaluation.allergenConflicts.length > 0) {
    throw new AppError(
      "ALLERGEN_VIOLATION",
      evaluation.reasons.find((r) => r.includes("allergen")) ??
        `${dish.name} contains restricted allergens: ${evaluation.allergenConflicts.join(", ")}.`,
      422,
      {
        dish_id: dish.id,
        dish_name: dish.name,
        conflicting_allergens: evaluation.allergenConflicts,
        user_allergens: normalizeAllergens(profile.allergens),
      },
    );
  }
}

export function requiresHighValueAcknowledgement(totalInr: number): boolean {
  return totalInr > HIGH_VALUE_THRESHOLD_INR;
}
