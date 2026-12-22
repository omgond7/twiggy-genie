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

// Structured output schemas (flexible objects for rich metadata compatibility)
export const GenericObjectOutput = z.record(z.string(), z.unknown());
