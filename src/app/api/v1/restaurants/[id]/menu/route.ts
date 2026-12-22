import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth";
import { getMenuForUser } from "@/lib/commerce/restaurants";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

function parseNum(v: string | null): number | undefined {
  if (!v) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { user } = await authenticateRequest(req);
    const { id } = await context.params;
    const sp = new URL(req.url).searchParams;

    const menu = await getMenuForUser(user, id, {
      query: sp.get("query") ?? sp.get("q") ?? undefined,
      max_price: parseNum(sp.get("max_price")),
      min_spice: parseNum(sp.get("min_spice")),
      max_spice: parseNum(sp.get("max_spice")),
      include_restricted: sp.get("include_restricted") === "true",
    });

    return NextResponse.json(menu);
  } catch (err) {
    return jsonError(err);
  }
}
