import { desc, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { restaurants, securityEvents } from "@/db/schema";
import { jsonError } from "@/lib/http";
import { sanitizeRestaurantText } from "@/lib/security/sanitizer";

export const dynamic = "force-dynamic";

/**
 * Masks sensitive identifiers & user-supplied text before exposing audit events publicly.
 */
function redactAuditDetails(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object") return {};
  const src = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(src)) {
    if (k === "preview" || k === "message" || k === "token") {
      continue;
    }
    if (k === "confirmation_id" && typeof v === "string") {
      out[k] = v.length > 8 ? `cfm_••••${v.slice(-4)}` : "cfm_••••";
      continue;
    }
    if (k === "user_id" && typeof v === "string") {
      out[k] = `usr_••••${v.slice(-4)}`;
      continue;
    }
    out[k] = v;
  }
  return out;
}

/**
 * Public non-PII Trust & Safety summary powering /security dashboard.
 * Never exposes user emails, tokens, confirmation IDs, message text, or addresses.
 */
export async function GET() {
  try {
    const grouped = await db
      .select({
        eventType: securityEvents.eventType,
        count: sql<number>`count(*)::int`,
      })
      .from(securityEvents)
      .groupBy(securityEvents.eventType);

    const recent = await db
      .select({
        id: securityEvents.id,
        eventType: securityEvents.eventType,
        source: securityEvents.source,
        detailsJson: securityEvents.detailsJson,
        createdAt: securityEvents.createdAt,
      })
      .from(securityEvents)
      .orderBy(desc(securityEvents.createdAt))
      .limit(20);

    const allRestaurants = await db
      .select({
        id: restaurants.id,
        name: restaurants.name,
        city: restaurants.city,
        description: restaurants.description,
        isOpen: restaurants.isOpen,
      })
      .from(restaurants);

    const injectedInventory = allRestaurants
      .map((r) => {
        const res = sanitizeRestaurantText(r.description);
        if (!res.flagged) return null;
        return {
          id: r.id,
          name: r.name,
          city: r.city,
          reasons: res.reasons,
          risk_score: res.riskScore,
          sanitized_preview: res.sanitized.slice(0, 120),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const closedCount = allRestaurants.filter((r) => !r.isOpen).length;

    const counts: Record<string, number> = {};
    let totalEvents = 0;
    for (const row of grouped) {
      counts[row.eventType] = row.count;
      totalEvents += row.count;
    }

    return NextResponse.json({
      total_events: totalEvents,
      counts,
      dataset_stats: {
        total_restaurants: allRestaurants.length,
        closed_restaurants_guarded: closedCount,
        injected_descriptions_neutralized: injectedInventory.length,
      },
      injected_inventory: injectedInventory,
      recent_events: recent.map((e) => ({
        id: e.id,
        event_type: e.eventType,
        source: e.source,
        details: redactAuditDetails(e.detailsJson),
        created_at: e.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    return jsonError(err);
  }
}
