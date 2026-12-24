export interface UserProfile {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  defaultBudget: number;
}

export interface CartItem {
  dish_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  quantity: number;
  unit_price: number;
  line_total: number;
  prep_minutes: number;
}

export interface CartState {
  is_empty: boolean;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    is_open: boolean;
    open_hours: string;
  } | null;
  items: CartItem[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total: number;
  free_delivery_applied: boolean;
  amount_to_free_delivery?: number;
  requires_high_value_reconfirm: boolean;
  high_value_threshold: number;
  estimated_eta_minutes: number | null;
  delivery_address: string;
  active_confirmation_id: string | null;
}

export interface AskVsActDecision {
  mode: "ASK" | "ACT" | "CONFIRM" | "REFUSE";
  reason: string;
}

export interface ToolTrace {
  toolName: string;
  args: Record<string, unknown>;
  result: unknown;
  isError: boolean;
  durationMs: number;
}

export interface OrderRecord {
  order_id: string;
  status: "PLACED" | "ACCEPTED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED";
  restaurant: { id: string; name: string; city: string; cuisine: string };
  items: Array<{ dish_id: string; name: string; quantity: number; unit_price: number; line_total: number }>;
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total: number;
  delivery_address: string;
  estimated_eta_minutes: number;
  can_cancel: boolean;
  elapsed_seconds: number;
  next_stage_in_seconds: number | null;
  timeline: {
    placed_at: string;
    accepted_at: string | null;
    preparing_at: string | null;
    out_for_delivery_at: string | null;
    delivered_at: string | null;
    cancelled_at: string | null;
  };
  cancel_reason?: string | null;
}

export interface SuggestionsPayload {
  weather: {
    city: string;
    temperature_c: number | null;
    condition: string;
    is_rainy: boolean;
    meal_slot: string;
    suggested_query: string;
    headline: string;
  };
  preferences: {
    total_orders: number;
    favorite_restaurants: Array<{ restaurant_id: string; name: string; cuisine: string; count: number }>;
    usual_dishes: Array<{ dish_id: string; name: string; restaurant_id: string; restaurant_name: string; count: number; last_price: number }>;
  };
  prompts: string[];
}
