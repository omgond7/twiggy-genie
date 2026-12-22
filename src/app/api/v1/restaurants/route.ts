import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth";
import { searchRestaurants } from "@/lib/commerce/restaurants";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

function parseNum(v: string | null): number | undefined {
  if (!v) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

export async function GET(req: Request) {
  try {
    const { user } = await authenticateRequest(req);
    const url = new URL(req.url);
    const sp = url.searchParams;

    const result = await searchRestaurants(user, {
      city: sp.get("city") ?? undefined,
      cuisine: sp.get("cuisine") ?? undefined,
      query: sp.get("query") ?? sp.get("q") ?? undefined,
      max_price: parseNum(sp.get("max_price")),
      min_spice: parseNum(sp.get("min_spice")),
      max_spice: parseNum(sp.get("max_spice")),
      min_rating: parseNum(sp.get("min_rating")),
      max_eta_minutes: parseNum(sp.get("max_eta_minutes")),
      open_only: sp.get("open_only") === "false" ? false : true,
      veg_only: sp.get("veg_only") === "true",
      jain_only: sp.get("jain_only") === "true",
      exclude_allergens: sp.get("exclude_allergens")
        ? sp.get("exclude_allergens")!.split(",").filter(Boolean)
        : undefined,
      sort_by: (sp.get("sort_by") as "rating" | "eta" | "price" | "relevance") ?? undefined,
      limit: parseNum(sp.get("limit")),
    });

    return NextResponse.json(result);
  } catch (err) {
    return jsonError(err);
  }
}
