import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { dishes, restaurants } from "@/db/schema";
import { getConfiguredProviderNames } from "@/lib/agent/model";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [rCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(restaurants);
    const [dCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(dishes);
    const providers = getConfiguredProviderNames();
    return NextResponse.json({
      status: "ok",
      service: "twiggy-genie",
      version: "1.1.0",
      restaurants: rCount?.count ?? 0,
      dishes: dCount?.count ?? 0,
      llm_providers_configured: providers,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error("[health]", err);
    return NextResponse.json(
      { status: "error", message: "Database unreachable" },
      { status: 503 },
    );
  }
}
