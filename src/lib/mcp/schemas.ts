import { z } from "zod";

export const SearchRestaurantsInput = {
  city: z.string().optional().describe("City name (defaults to authenticated user's city). Supported: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune."),
  cuisine: z.string().optional().describe("Filter by cuisine: Biryani, Chinese, Desserts, Healthy, North Indian, Seafood, South Indian, Street Food."),
  query: z.string().optional().describe("Free-text search matching restaurant name, numeric suffix (e.g. '7' -> R007), restaurant ID (e.g. 'R001'), or dish name."),
  max_price: z.number().positive().optional().describe("Maximum dish price in INR."),
  min_spice: z.number().int().min(0).max(5).optional().describe("Minimum spice level (0=not spicy, 5=extra spicy)."),
  max_spice: z.number().int().min(0).max(5).optional().describe("Maximum spice level (0=not spicy, 5=extra spicy)."),
  min_rating: z.number().min(0).max(5).optional().describe("Minimum restaurant rating (0–5)."),
  max_eta_minutes: z.number().int().positive().optional().describe("Maximum total delivery ETA (prep time + travel time) in minutes."),
  open_only: z.boolean().optional().default(true).describe("Only return currently open restaurants (defaults to true)."),
  veg_only: z.boolean().optional().describe("Further restrict results to vegetarian dishes."),
  jain_only: z.boolean().optional().describe("Further restrict results to Jain-friendly dishes."),
  exclude_allergens: z.array(z.string()).optional().describe("Additional allergens to exclude (user profile allergens are ALWAYS enforced automatically)."),
  sort_by: z.enum(["rating", "eta", "price", "relevance"]).optional().describe("Sort order for matching restaurants."),
  limit: z.number().int().min(1).max(30).optional().default(10).describe("Max restaurants to return (1–30)."),
};

export const GetMenuInput = {
  restaurant_id: z.string().min(1).describe("Restaurant ID, e.g. 'R001'."),
  query: z.string().optional().describe("Optional dish name search within the menu."),
  max_price: z.number().positive().optional().describe("Maximum dish price in INR."),
  min_spice: z.number().int().min(0).max(5).optional().describe("Minimum spice level (0–5)."),
  max_spice: z.number().int().min(0).max(5).optional().describe("Maximum spice level (0–5)."),
  include_restricted: z.boolean().optional().default(false).describe("If true, also list restricted dishes marked safe_for_user=false so you can explain why they cannot be ordered."),
};

export const AddToCartInput = {
  dish_id: z.string().min(1).describe("Dish ID, e.g. 'D0001'."),
  quantity: z.number().int().min(1).max(20).optional().default(1).describe("Whole number quantity to add (1–20). Increments existing item quantity if already in cart."),
  replace_restaurant: z.boolean().optional().default(false).describe("If true and cart has items from another restaurant, clear the existing cart and switch to this dish's restaurant."),
};

export const UpdateCartItemInput = {
  dish_id: z.string().min(1).describe("Dish ID already in cart, e.g. 'D0001'."),
  quantity: z.number().int().min(0).max(20).describe("Exact new quantity (0 removes the item from cart)."),
};

export const PlaceOrderInput = {
  confirmation_id: z.string().min(1).describe("Required single-use unexpired confirmation_id returned by preview_order. place_order always fails without it."),
  acknowledge_high_value: z.boolean().optional().default(false).describe("Must be true when order total exceeds ₹2,000, ONLY after the user explicitly re-confirms the total amount."),
};

export const TrackOrderInput = {
  order_id: z.string().min(1).describe("Order ID returned by place_order, e.g. 'ORD-1A2B3C4D'."),
};

export const CancelOrderInput = {
  order_id: z.string().min(1).describe("Order ID to cancel (allowed only in PLACED, ACCEPTED, or PREPARING status)."),
  reason: z.string().max(200).optional().describe("Optional cancellation reason."),
};

export const CreateGroupOrderInput = {
  restaurant_id: z.string().min(1).describe("Open restaurant ID for the shared group order (e.g. 'R001')."),
  title: z.string().max(80).optional().describe("Optional title (e.g. 'Friday Team Lunch')."),
};

export const GetGroupOrderInput = {
  code: z.string().min(1).describe("Group order share code (e.g. 'TWG-AB12CD')."),
};

// --- Typed MCP Output Schemas (validated by MCP Inspector & compliant clients) ---

const SafeDishSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  veg_type: z.string(),
  jain_friendly: z.boolean(),
  spice_level: z.number(),
  allergens: z.array(z.string()),
  price: z.number(),
  prep_minutes: z.number(),
  eta_minutes: z.number(),
  rating: z.number(),
});

const RestaurantSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  cuisine: z.string(),
  description: z.string(),
  raw_data_warning: z.string().optional(),
  rating: z.number(),
  open_hours: z.string(),
  is_open: z.boolean(),
  price_band: z.number(),
  distance_km: z.number(),
  eta_minutes: z.number(),
  safe_dish_count: z.number(),
  min_safe_price: z.number().nullable(),
  matching_dishes: z.array(SafeDishSummarySchema),
});

export const SearchRestaurantsOutput = {
  city: z.string(),
  applied_safety_filters: z.object({
    diet: z.string(),
    excluded_allergens: z.array(z.string()),
    open_only: z.boolean(),
  }),
  filtered_out_summary: z.object({
    diet_filtered: z.number(),
    allergen_filtered: z.number(),
  }).optional(),
  fee_policy: z.string(),
  total_matches: z.number(),
  results: z.array(RestaurantSummarySchema),
  closed_matches: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      is_open: z.boolean(),
    }),
  ),
};

export const GetMenuOutput = {
  restaurant: z.object({
    id: z.string(),
    name: z.string(),
    city: z.string(),
    cuisine: z.string(),
    description: z.string(),
    raw_data_warning: z.string().optional(),
    rating: z.number(),
    open_hours: z.string(),
    is_open: z.boolean(),
    price_band: z.number(),
    distance_km: z.number(),
    estimated_eta_minutes: z.number(),
  }),
  fee_policy: z.string(),
  user_safety_profile: z.object({
    diet: z.string(),
    allergens: z.array(z.string()),
    default_budget: z.number(),
  }),
  total_dishes: z.number(),
  restricted_dishes_hidden: z.number(),
  dishes: z.array(
    z.object({
      id: z.string(),
      restaurant_id: z.string(),
      name: z.string(),
      veg_type: z.string(),
      jain_friendly: z.boolean(),
      spice_level: z.number(),
      allergens: z.array(z.string()),
      price: z.number(),
      prep_minutes: z.number(),
      eta_minutes: z.number(),
      rating: z.number(),
      safe_for_user: z.boolean(),
      diet_compatible: z.boolean(),
      allergen_conflicts: z.array(z.string()),
      restriction_reasons: z.array(z.string()),
    }),
  ),
};

export const CartOutput = {
  is_empty: z.boolean(),
  restaurant: z
    .object({
      id: z.string(),
      name: z.string(),
      city: z.string(),
      cuisine: z.string(),
      is_open: z.boolean(),
      open_hours: z.string(),
    })
    .nullable(),
  items: z.array(
    z.object({
      dish_id: z.string(),
      name: z.string(),
      veg_type: z.string(),
      jain_friendly: z.boolean(),
      spice_level: z.number(),
      allergens: z.array(z.string()),
      quantity: z.number(),
      unit_price: z.number(),
      line_total: z.number(),
      prep_minutes: z.number(),
    }),
  ),
  item_count: z.number(),
  subtotal: z.number(),
  delivery_fee: z.number(),
  tax: z.number(),
  total: z.number(),
  free_delivery_applied: z.boolean(),
  amount_to_free_delivery: z.number().optional(),
  requires_high_value_reconfirm: z.boolean(),
  high_value_threshold: z.number(),
  estimated_eta_minutes: z.number().nullable(),
  distance_km: z.number().optional(),
  delivery_address: z.string(),
  active_confirmation_id: z.string().nullable(),
  active_confirmation_expires_at: z.string().nullable().optional(),
  fee_policy: z.string(),
};

export const PreviewOrderOutput = {
  confirmation_id: z.string(),
  expires_at: z.string(),
  ttl_seconds: z.number(),
  restaurant: z.object({
    id: z.string(),
    name: z.string(),
    city: z.string(),
    cuisine: z.string(),
    is_open: z.boolean(),
  }),
  items: z.array(
    z.object({
      dish_id: z.string(),
      name: z.string(),
      quantity: z.number(),
      unit_price: z.number(),
      line_total: z.number(),
      veg_type: z.string(),
      allergens: z.array(z.string()),
    }),
  ),
  subtotal: z.number(),
  delivery_fee: z.number(),
  tax: z.number(),
  total: z.number(),
  estimated_eta_minutes: z.number(),
  delivery_address: z.string(),
  requires_high_value_ack: z.boolean(),
  high_value_warning: z.string().nullable(),
  budget_warning: z.string().nullable(),
  next_step: z.string(),
};

export const OrderOutput = {
  order_id: z.string(),
  status: z.string(),
  restaurant: z.object({
    id: z.string(),
    name: z.string(),
    city: z.string(),
    cuisine: z.string(),
  }),
  items: z.array(
    z.object({
      dish_id: z.string(),
      name: z.string(),
      quantity: z.number(),
      unit_price: z.number(),
      line_total: z.number(),
    }),
  ),
  subtotal: z.number(),
  delivery_fee: z.number(),
  tax: z.number(),
  total: z.number(),
  delivery_address: z.string(),
  estimated_eta_minutes: z.number(),
  can_cancel: z.boolean(),
  elapsed_seconds: z.number(),
  next_stage_in_seconds: z.number().nullable(),
  timeline: z.object({
    placed_at: z.string(),
    accepted_at: z.string().nullable(),
    preparing_at: z.string().nullable(),
    out_for_delivery_at: z.string().nullable(),
    delivered_at: z.string().nullable(),
    cancelled_at: z.string().nullable(),
  }),
  cancel_reason: z.string().nullable(),
};

export const GroupOrderOutput = {
  id: z.string(),
  code: z.string(),
  title: z.string(),
  status: z.string(),
  share_path: z.string().optional(),
  restaurant: z.object({
    id: z.string(),
    name: z.string(),
    city: z.string(),
    cuisine: z.string(),
    is_open: z.boolean(),
  }),
  safety_summary: z.object({
    union_allergens: z.array(z.string()),
    strictest_diet: z.string(),
    has_cross_member_allergen_alerts: z.boolean(),
  }),
  member_count: z.number(),
  item_count: z.number(),
  subtotal: z.number(),
  delivery_fee: z.number(),
  tax: z.number(),
  total: z.number(),
  requires_high_value_ack: z.boolean(),
};
