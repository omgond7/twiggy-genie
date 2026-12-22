/**
 * Post-deployment smoke test for Twiggy Genie.
 * Usage: BASE_URL=https://your-app.vercel.app npm run smoke
 */
const BASE_URL = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");

async function main() {
  console.log(`Smoke-testing ${BASE_URL}...`);

  // 1. Health check
  const healthRes = await fetch(`${BASE_URL}/api/health`);
  if (!healthRes.ok) throw new Error(`/api/health returned ${healthRes.status}`);
  const health = await healthRes.json();
  console.log("  Health:", health);
  if (health.restaurants !== 120 || health.dishes !== 3000) {
    throw new Error(`Unexpected dataset counts: ${JSON.stringify(health)}`);
  }

  // 2. Eval token contract
  const tokRes = await fetch(`${BASE_URL}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    }),
  });
  if (tokRes.status !== 201) throw new Error(`/api/eval/token returned ${tokRes.status}`);
  const { token } = await tokRes.json();
  if (!token) throw new Error("Missing token field from /api/eval/token");
  console.log("  Eval token: OK");

  // 3. Unauthenticated /mcp must fail with 401
  const unauthRes = await fetch(`${BASE_URL}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  if (unauthRes.status !== 401) throw new Error(`Expected 401 on unauth /mcp, got ${unauthRes.status}`);
  console.log("  MCP auth enforcement: OK (401)");

  // 4. Authenticated /mcp tools/list
  const listRes = await fetch(`${BASE_URL}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
  });
  if (!listRes.ok) throw new Error(`/mcp tools/list returned ${listRes.status}`);
  const listJson = await listRes.json();
  const toolNames = (listJson.result?.tools ?? []).map((t: { name: string }) => t.name);
  console.log("  MCP tools:", toolNames.join(", "));
  for (const req of [
    "search_restaurants",
    "get_menu",
    "add_to_cart",
    "view_cart",
    "preview_order",
    "place_order",
    "track_order",
    "cancel_order",
  ]) {
    if (!toolNames.includes(req)) throw new Error(`Missing required MCP tool: ${req}`);
  }

  // 5. get_menu R001 sanity
  const menuRes = await fetch(`${BASE_URL}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "get_menu", arguments: { restaurant_id: "R001" } },
    }),
  });
  if (!menuRes.ok) throw new Error(`get_menu R001 failed: ${menuRes.status}`);
  console.log("  get_menu(R001): OK");

  console.log("ALL PROD SMOKE CHECKS PASSED!");
}

main().catch((err) => {
  console.error("SMOKE CHECK FAILED:", err);
  process.exit(1);
});
