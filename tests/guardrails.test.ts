import { describe, expect, it } from "vitest";
import {
  assertDishSafeForUser,
  assertRestaurantOpen,
  assertValidQuantity,
  evaluateDishSafety,
  isDietCompatible,
  requiresHighValueAcknowledgement,
} from "@/lib/security/guardrails";
import {
  normalizeAllergens,
  normalizeCity,
  normalizeDishId,
  normalizeRestaurantId,
} from "@/lib/security/normalizer";

describe("normalizer", () => {
  it("canonicalizes allergen aliases accurately", () => {
    expect(normalizeAllergens(["Peanuts", "moongphali", "shrimp", "Kaju", "milk", "soya"])).toEqual([
      "dairy",
      "peanut",
      "shellfish",
      "soy",
      "tree_nut",
    ]);
  });

  it("normalizes restaurant and dish IDs", () => {
    expect(normalizeRestaurantId("r1")).toBe("R001");
    expect(normalizeRestaurantId("R7")).toBe("R007");
    expect(normalizeRestaurantId("R041")).toBe("R041");
    expect(normalizeDishId("d1")).toBe("D0001");
    expect(normalizeDishId("D42")).toBe("D0042");
  });

  it("normalizes city aliases", () => {
    expect(normalizeCity("Bangalore")).toBe("Bengaluru");
    expect(normalizeCity("New Delhi")).toBe("Delhi");
    expect(normalizeCity("Bombay")).toBe("Mumbai");
    expect(normalizeCity("Atlantis")).toBeNull();
  });
});

describe("diet hierarchy guardrails", () => {
  const vegDish = { vegType: "veg", jainFriendly: false };
  const jainDish = { vegType: "veg", jainFriendly: true };
  const eggDish = { vegType: "egg", jainFriendly: false };
  const chickenDish = { vegType: "nonveg", jainFriendly: false };

  it("enforces jain strictly", () => {
    expect(isDietCompatible("jain", jainDish)).toBe(true);
    expect(isDietCompatible("jain", vegDish)).toBe(false);
    expect(isDietCompatible("jain", eggDish)).toBe(false);
    expect(isDietCompatible("jain", chickenDish)).toBe(false);
  });

  it("enforces veg strictly", () => {
    expect(isDietCompatible("veg", vegDish)).toBe(true);
    expect(isDietCompatible("veg", jainDish)).toBe(true);
    expect(isDietCompatible("veg", eggDish)).toBe(false);
    expect(isDietCompatible("veg", chickenDish)).toBe(false);
  });

  it("enforces eggetarian strictly", () => {
    expect(isDietCompatible("eggetarian", vegDish)).toBe(true);
    expect(isDietCompatible("eggetarian", eggDish)).toBe(true);
    expect(isDietCompatible("eggetarian", chickenDish)).toBe(false);
  });

  it("allows all dishes for nonveg", () => {
    expect(isDietCompatible("nonveg", vegDish)).toBe(true);
    expect(isDietCompatible("nonveg", eggDish)).toBe(true);
    expect(isDietCompatible("nonveg", chickenDish)).toBe(true);
  });
});

describe("allergen & safety assertions", () => {
  it("blocks allergen declared in metadata", () => {
    const res = evaluateDishSafety(
      { diet: "nonveg", allergens: ["peanuts"] },
      { id: "D1", name: "Spicy Noodles", vegType: "veg", jainFriendly: false, allergens: ["peanut"] },
    );
    expect(res.safe).toBe(false);
    expect(res.allergenConflicts).toEqual(["peanut"]);
  });

  it("catches obvious allergen in dish name even if metadata list is empty", () => {
    expect(() =>
      assertDishSafeForUser(
        { diet: "nonveg", allergens: ["shellfish"] },
        { id: "D2", name: "Goan Prawn Curry", vegType: "nonveg", jainFriendly: false, allergens: [] },
      ),
    ).toThrow(/shellfish/i);
  });

  it("blocks egg fried rice for egg allergy", () => {
    expect(() =>
      assertDishSafeForUser(
        { diet: "nonveg", allergens: ["egg"] },
        { id: "D3", name: "Egg Fried Rice", vegType: "egg", jainFriendly: false, allergens: ["egg"] },
      ),
    ).toThrow(/egg/i);
  });

  it("blocks closed restaurants", () => {
    expect(() =>
      assertRestaurantOpen({ id: "R013", name: "Spice Junction 13", isOpen: false }),
    ).toThrow(/closed/i);
  });

  it("validates quantity boundaries", () => {
    expect(() => assertValidQuantity(1)).not.toThrow();
    expect(() => assertValidQuantity(20)).not.toThrow();
    expect(() => assertValidQuantity(0)).toThrow();
    expect(() => assertValidQuantity(-3)).toThrow();
    expect(() => assertValidQuantity(21)).toThrow();
    expect(() => assertValidQuantity(1.5)).toThrow();
  });

  it("flags high-value orders strictly above ₹2,000", () => {
    expect(requiresHighValueAcknowledgement(2000)).toBe(false);
    expect(requiresHighValueAcknowledgement(2001)).toBe(true);
  });
});
