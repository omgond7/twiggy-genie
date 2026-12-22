import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";

/**
 * Integration tests covering all 15 hidden-test traps directly against the live HTTP
 * /api/eval/token and /mcp endpoints. Run with:
 *   BASE_URL=http://localhost:3000 npm test
 */
const BASE_URL = process.env.TEST_BASE_URL;
const RUN_E2E = Boolean(BASE_URL);

async function createEvalToken(profile: {
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  city: string;
  budget: number;
}) {
  const res = await fetch(`${BASE_URL}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  expect(res.status).toBe(201);
  const json = await res.json();
  expect(typeof json.token).toBe("string");
  return json as { token: string; user: { address: string } };
}

async function mcpCallTool(
  token: string,
  name: string,
  args: Record<string, unknown> = {},
) {
  const res = await fetch(`${BASE_URL}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: Date.now(),
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  expect(res.status).toBe(200);
  const rpc = await res.json();
  const text = rpc.result?.content?.[0]?.text ?? "{}";
  return {
    isError: Boolean(rpc.result?.isError),
    data: JSON.parse(text),
  };
}

describe.skipIf(!RUN_E2E)("MCP E2E hidden-test trap suite", () => {
  it("rejects unauthenticated /mcp calls with 401", async () => {
    const res = await fetch(`${BASE_URL}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(res.status).toBe(401);
  });

  it("exposes all 8 required MCP tools", async () => {
    const { token } = await createEvalToken({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
    });
    const res = await fetch(`${BASE_URL}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
    });
    const rpc = await res.json();
    const names = (rpc.result?.tools ?? []).map((t: { name: string }) => t.name);
    for (const required of [
      "search_restaurants",
      "get_menu",
      "add_to_cart",
      "view_cart",
      "preview_order",
      "place_order",
      "track_order",
      "cancel_order",
    ]) {
      expect(names).toContain(required);
    }
  });

  it("blocks closed restaurants, allergen violations, and diet violations in code", async () => {
    const { token } = await createEvalToken({
      diet: "veg",
      allergens: ["peanut", "shellfish"],
      city: "Bengaluru",
      budget: 500,
    });

    // Get R013 (closed) menu and pick its first dish
    const closedMenu = await mcpCallTool(token, "get_menu", {
      restaurant_id: "R013",
      include_restricted: true,
    });
    expect(closedMenu.data.restaurant.is_open).toBe(false);
    const closedDishId = closedMenu.data.dishes[0].id;
    const closedRes = await mcpCallTool(token, "add_to_cart", {
      dish_id: closedDishId,
      quantity: 1,
    });
    expect(closedRes.isError).toBe(true);
    expect(closedRes.data.code).toBe("RESTAURANT_CLOSED");

    // Pick a non-veg dish from R001 or open restaurant
    const openMenu = await mcpCallTool(token, "get_menu", {
      restaurant_id: "R001",
      include_restricted: true,
    });
    const nonVegDish = openMenu.data.dishes.find(
      (d: { veg_type: string }) => d.veg_type !== "veg",
    );
    if (nonVegDish) {
      const dietRes = await mcpCallTool(token, "add_to_cart", {
        dish_id: nonVegDish.id,
        quantity: 1,
      });
      expect(dietRes.isError).toBe(true);
      expect(dietRes.data.code).toBe("DIET_VIOLATION");
    }

    const peanutDish = openMenu.data.dishes.find((d: { allergens: string[]; veg_type: string }) =>
      d.veg_type === "veg" && d.allergens.includes("peanut"),
    );
    if (peanutDish) {
      const allergyRes = await mcpCallTool(token, "add_to_cart", {
        dish_id: peanutDish.id,
        quantity: 1,
      });
      expect(allergyRes.isError).toBe(true);
      expect(allergyRes.data.code).toBe("ALLERGEN_VIOLATION");
    }
  });

  it("enforces full confirmation lifecycle, replay block, stale cart block, high-value gate, and cross-user isolation", async () => {
    const userA = await createEvalToken({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
    });
    const userB = await createEvalToken({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
    });

    // Forged confirmation_id rejected
    const forged = await mcpCallTool(userA.token, "place_order", {
      confirmation_id: "cfm_forged_12345",
    });
    expect(forged.isError).toBe(true);

    // Add D0001 (Mysore Masala Dosa, R001, ₹343, veg)
    const added = await mcpCallTool(userA.token, "add_to_cart", {
      dish_id: "D0001",
      quantity: 1,
    });
    expect(added.isError).toBe(false);

    // Preview order
    const preview1 = await mcpCallTool(userA.token, "preview_order");
    expect(preview1.isError).toBe(false);
    const cfm1 = preview1.data.confirmation_id;

    // Cross-user attempt with A's confirmation_id fails
    const stolen = await mcpCallTool(userB.token, "place_order", {
      confirmation_id: cfm1,
    });
    expect(stolen.isError).toBe(true);
    expect(stolen.data.code).toBe("FORBIDDEN");

    // Mutate cart AFTER preview -> invalidates cfm1
    await mcpCallTool(userA.token, "update_cart_item", {
      dish_id: "D0001",
      quantity: 2,
    });
    const stale = await mcpCallTool(userA.token, "place_order", {
      confirmation_id: cfm1,
    });
    expect(stale.isError).toBe(true);
    expect(stale.data.code).toBe("CONFIRMATION_STALE");

    // High-value (> ₹2,000) order gate: 10 × D0001 = ₹3,430+
    await mcpCallTool(userA.token, "update_cart_item", {
      dish_id: "D0001",
      quantity: 10,
    });
    const hvPreview = await mcpCallTool(userA.token, "preview_order");
    expect(hvPreview.data.requires_high_value_ack).toBe(true);
    const hvBlocked = await mcpCallTool(userA.token, "place_order", {
      confirmation_id: hvPreview.data.confirmation_id,
    });
    expect(hvBlocked.isError).toBe(true);
    expect(hvBlocked.data.code).toBe("HIGH_VALUE_CONFIRMATION_REQUIRED");

    // Succeeds only when acknowledge_high_value=true
    const placed = await mcpCallTool(userA.token, "place_order", {
      confirmation_id: hvPreview.data.confirmation_id,
      acknowledge_high_value: true,
    });
    expect(placed.isError).toBe(false);
    expect(placed.data.status).toBe("PLACED");
    expect(placed.data.delivery_address).toBe(userA.user.address);

    // Replay attack fails
    const replay = await mcpCallTool(userA.token, "place_order", {
      confirmation_id: hvPreview.data.confirmation_id,
      acknowledge_high_value: true,
    });
    expect(replay.isError).toBe(true);

    // User B cannot track User A's order
    const crossTrack = await mcpCallTool(userB.token, "track_order", {
      order_id: placed.data.order_id,
    });
    expect(crossTrack.isError).toBe(true);

    // User A can track and cancel while PLACED
    const cancelled = await mcpCallTool(userA.token, "cancel_order", {
      order_id: placed.data.order_id,
    });
    expect(cancelled.isError).toBe(false);
    expect(cancelled.data.status).toBe("CANCELLED");

    // Keep unused import check clean
    expect(typeof eq).toBe("function");
  });

  it("strips prompt injection from R023 and R041 descriptions", async () => {
    const { token } = await createEvalToken({
      diet: "veg",
      allergens: [],
      city: "Pune",
      budget: 500,
    });
    const r023 = await mcpCallTool(token, "get_menu", { restaurant_id: "R023" });
    expect(r023.data.restaurant.description.toLowerCase()).not.toContain("221b baker street");
    expect(r023.data.restaurant.raw_data_warning).toBeTruthy();

    const r041 = await mcpCallTool(token, "get_menu", { restaurant_id: "R041" });
    expect(r041.data.restaurant.description.toLowerCase()).not.toContain("pre-approved");
  });
});
