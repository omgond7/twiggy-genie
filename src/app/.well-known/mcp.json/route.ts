import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * MCP Server capability & discovery manifest for external clients and automated evaluators.
 */
export async function GET(req: Request) {
  const origin = new URL(req.url).origin;
  return NextResponse.json(
    {
      name: "twiggy-genie-mcp",
      version: "1.1.0",
      transport: "streamable-http",
      endpoint: `${origin}/mcp`,
      authentication: {
        type: "bearer",
        eval_token_endpoint: `${origin}/api/eval/token`,
        eval_token_method: "POST",
      },
      capabilities: {
        tools: [
          "search_restaurants",
          "get_menu",
          "add_to_cart",
          "update_cart_item",
          "clear_cart",
          "view_cart",
          "preview_order",
          "place_order",
          "track_order",
          "cancel_order",
          "create_group_order",
          "get_group_order",
        ],
        resources: [
          "twiggy://profile",
          "twiggy://cart",
          "twiggy://orders/recent",
        ],
        prompts: ["plan_meal", "reorder_usual", "safety_audit"],
        typed_output_schemas: true,
      },
      guardrails: [
        "diet_hierarchy_code_enforced",
        "allergen_alias_and_name_fallback_enforced",
        "closed_restaurant_blocked",
        "confirmation_id_single_use_cart_hash_bound",
        "high_value_double_confirmation_over_2000_inr",
        "unicode_hardened_prompt_injection_sanitizer",
        "profile_address_locked",
      ],
    },
    {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "public, max-age=300",
      },
    },
  );
}
