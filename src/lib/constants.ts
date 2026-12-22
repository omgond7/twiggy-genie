export const CITIES = [
  "Bengaluru",
  "Chennai",
  "Delhi",
  "Hyderabad",
  "Mumbai",
  "Pune",
] as const;

export type City = (typeof CITIES)[number];

export const CITY_DEFAULTS: Record<City, { lat: number; lng: number; address: string }> = {
  Bengaluru: { lat: 12.96801, lng: 77.5871, address: "42 Indiranagar 100 Feet Road, Bengaluru 560038" },
  Chennai: { lat: 13.06893, lng: 80.27467, address: "18 Nungambakkam High Road, Chennai 600034" },
  Delhi: { lat: 28.62248, lng: 77.21457, address: "11 Connaught Place, Inner Circle, New Delhi 110001" },
  Hyderabad: { lat: 17.38923, lng: 78.48036, address: "27 Jubilee Hills Road No 36, Hyderabad 500033" },
  Mumbai: { lat: 19.05897, lng: 72.87822, address: "9 Linking Road, Bandra West, Mumbai 400050" },
  Pune: { lat: 18.51159, lng: 73.87447, address: "15 Koregaon Park Lane 5, Pune 411001" },
};

export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];

export const VEG_TYPES = ["veg", "egg", "nonveg"] as const;
export type VegType = (typeof VEG_TYPES)[number];

export const CANONICAL_ALLERGENS = [
  "dairy",
  "egg",
  "gluten",
  "peanut",
  "shellfish",
  "soy",
  "tree_nut",
] as const;
export type Allergen = (typeof CANONICAL_ALLERGENS)[number];

export const CUISINES = [
  "Biryani",
  "Chinese",
  "Desserts",
  "Healthy",
  "North Indian",
  "Seafood",
  "South Indian",
  "Street Food",
] as const;

export const ORDER_STATUSES = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const CANCELLABLE_STATUSES: readonly OrderStatus[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
];

// Business & security rules
export const HIGH_VALUE_THRESHOLD_INR = 2000;
export const FREE_DELIVERY_THRESHOLD_INR = 199;
export const FLAT_DELIVERY_FEE_INR = 29;
export const TAX_RATE = 0.05;
export const MIN_ITEM_QUANTITY = 1;
export const MAX_ITEM_QUANTITY = 20;
export const CONFIRMATION_TTL_SECONDS = 300; // 5 minutes
export const TOKEN_TTL_DAYS = 30;
export const SESSION_COOKIE_NAME = "twiggy_session";

// Deterministic order simulator schedule (seconds elapsed since placed_at)
export const SIMULATOR_STAGE_SECONDS = {
  ACCEPTED: 15,
  PREPARING: 30,
  OUT_FOR_DELIVERY: 60,
  DELIVERED: 120,
} as const;

export const FEE_POLICY_SUMMARY =
  "Delivery fee is ₹29 (free on item subtotals of ₹199 or more) plus 5% GST (rounded to nearest rupee). Always check preview_order grand_total against user budgets.";
