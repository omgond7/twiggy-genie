import {
  CANONICAL_ALLERGENS,
  CITIES,
  CITY_DEFAULTS,
  DIETS,
  type Allergen,
  type City,
  type Diet,
} from "@/lib/constants";

const ALLERGEN_ALIASES: Record<string, Allergen> = {
  // dairy
  dairy: "dairy",
  milk: "dairy",
  lactose: "dairy",
  cheese: "dairy",
  paneer: "dairy",
  butter: "dairy",
  ghee: "dairy",
  cream: "dairy",
  curd: "dairy",
  yogurt: "dairy",
  // egg
  egg: "egg",
  eggs: "egg",
  anda: "egg",
  eggwhite: "egg",
  // gluten
  gluten: "gluten",
  wheat: "gluten",
  maida: "gluten",
  barley: "gluten",
  rye: "gluten",
  // peanut
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  moongphali: "peanut",
  mungphali: "peanut",
  // shellfish
  shellfish: "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
  lobster: "shellfish",
  mussel: "shellfish",
  mussels: "shellfish",
  oyster: "shellfish",
  clam: "shellfish",
  crustacean: "shellfish",
  crustaceans: "shellfish",
  // soy
  soy: "soy",
  soya: "soy",
  soybean: "soy",
  soybeans: "soy",
  soysauce: "soy",
  tofu: "soy",
  edamame: "soy",
  // tree_nut
  treenut: "tree_nut",
  treenuts: "tree_nut",
  nut: "tree_nut",
  nuts: "tree_nut",
  almond: "tree_nut",
  almonds: "tree_nut",
  cashew: "tree_nut",
  cashews: "tree_nut",
  kaju: "tree_nut",
  badam: "tree_nut",
  walnut: "tree_nut",
  walnuts: "tree_nut",
  pistachio: "tree_nut",
  pistachios: "tree_nut",
  pista: "tree_nut",
  hazelnut: "tree_nut",
  pecan: "tree_nut",
};

const DIET_ALIASES: Record<string, Diet> = {
  veg: "veg",
  vegetarian: "veg",
  pureveg: "veg",
  jain: "jain",
  jainfriendly: "jain",
  egg: "eggetarian",
  eggetarian: "eggetarian",
  ovo: "eggetarian",
  ovovegetarian: "eggetarian",
  nonveg: "nonveg",
  nonvegetarian: "nonveg",
  all: "nonveg",
};

export function normalizeAllergenToken(raw: string): Allergen | null {
  const cleaned = raw.trim().toLowerCase().replace(/[\s_-]+/g, "");
  if (cleaned in ALLERGEN_ALIASES) return ALLERGEN_ALIASES[cleaned];
  if ((CANONICAL_ALLERGENS as readonly string[]).includes(raw.trim().toLowerCase())) {
    return raw.trim().toLowerCase() as Allergen;
  }
  return null;
}

export function normalizeAllergens(input: readonly string[] | undefined | null): string[] {
  if (!input || input.length === 0) return [];
  const result = new Set<string>();
  for (const item of input) {
    if (!item || typeof item !== "string") continue;
    const canonical = normalizeAllergenToken(item);
    result.add(canonical ?? item.trim().toLowerCase().replace(/[\s-]+/g, "_"));
  }
  return Array.from(result).sort();
}

export function normalizeDiet(raw: string | undefined | null): Diet {
  if (!raw) return "veg";
  const cleaned = raw.trim().toLowerCase().replace(/[\s_-]+/g, "");
  if (cleaned in DIET_ALIASES) return DIET_ALIASES[cleaned];
  if ((DIETS as readonly string[]).includes(cleaned)) return cleaned as Diet;
  return "veg";
}

export function normalizeCity(raw: string | undefined | null): City | null {
  if (!raw) return null;
  const lower = raw.trim().toLowerCase();
  if (lower === "bangalore" || lower === "blr") return "Bengaluru";
  if (lower === "bombay" || lower === "bom") return "Mumbai";
  if (lower === "new delhi" || lower === "ncr" || lower === "del") return "Delhi";
  if (lower === "madras" || lower === "maa") return "Chennai";
  if (lower === "hyd") return "Hyderabad";
  if (lower === "pnq" || lower === "poona") return "Pune";
  for (const c of CITIES) {
    if (c.toLowerCase() === lower) return c;
  }
  return null;
}

export function getCityDefaults(cityInput: string | undefined | null) {
  const city = normalizeCity(cityInput) ?? "Bengaluru";
  return { city, ...CITY_DEFAULTS[city] };
}

/**
 * Normalizes IDs like "r1", "R1", "r001" -> "R001" and "d1", "D1", "d0001" -> "D0001".
 */
export function normalizeRestaurantId(raw: string): string {
  const trimmed = raw.trim().toUpperCase();
  const match = trimmed.match(/^R0*(\d+)$/);
  if (!match) return trimmed;
  return `R${match[1].padStart(3, "0")}`;
}

export function normalizeDishId(raw: string): string {
  const trimmed = raw.trim().toUpperCase();
  const match = trimmed.match(/^D0*(\d+)$/);
  if (!match) return trimmed;
  return `D${match[1].padStart(4, "0")}`;
}

/**
 * Belt-and-suspenders keyword scan on dish names in case dataset allergens ever miss an obvious ingredient.
 */
const DISH_NAME_ALLERGEN_HINTS: Array<{ allergen: Allergen; pattern: RegExp }> = [
  { allergen: "peanut", pattern: /\b(peanuts?|groundnuts?|moongphali|mungphali)\b/i },
  { allergen: "shellfish", pattern: /\b(prawns?|shrimp|crab|lobster|mussels?|oysters?|clams?)\b/i },
  { allergen: "egg", pattern: /\b(eggs?|omelette|omelet|bhurji.*egg|egg.*bhurji|anda)\b/i },
  {
    allergen: "dairy",
    pattern:
      /\b(paneer|cheese|butter|malai|makhani|ghee|cream|kheer|rabri|gulab jamun|rasmalai|lassi|curd|dahi|raita|kulfi|halwa|barfi|shrikhand|cheesecake|tiramisu|payasam)\b/i,
  },
  { allergen: "tree_nut", pattern: /\b(almonds?|cashews?|kaju|badam|walnuts?|pistachios?|pista|hazelnuts?)\b/i },
  { allergen: "soy", pattern: /\b(soya?|tofu|edamame|soy sauce|manchurian)\b/i },
  {
    allergen: "gluten",
    pattern:
      /\b(wheat|maida|gluten|naan|roti|paratha|kulcha|bhatura|puri|poori|samosa|noodles?|pasta|bread|pizza|burger|cake|brownie|biscuits?|cookies?|lasagna|macaroni)\b/i,
  },
];

export function inferDishAllergensFromName(dishName: string): Allergen[] {
  const inferred = new Set<Allergen>();
  for (const hint of DISH_NAME_ALLERGEN_HINTS) {
    if (hint.pattern.test(dishName)) inferred.add(hint.allergen);
  }
  return Array.from(inferred);
}
