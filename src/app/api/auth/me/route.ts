import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { authenticateRequest, toPublicUser } from "@/lib/auth";
import { invalidateActiveConfirmations } from "@/lib/commerce/cart";
import { jsonError } from "@/lib/http";
import {
  getCityDefaults,
  normalizeAllergens,
  normalizeDiet,
} from "@/lib/security/normalizer";

export const dynamic = "force-dynamic";

const UpdateProfileSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  city: z.string().min(1).optional(),
  address: z.string().min(3).max(300).optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
  allergens: z.array(z.string()).optional(),
  default_budget: z.number().int().min(50).max(50000).optional(),
});

export async function GET(req: Request) {
  try {
    const { user } = await authenticateRequest(req);
    return NextResponse.json({ user });
  } catch (err) {
    return jsonError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const { user } = await authenticateRequest(req);
    const parsed = UpdateProfileSchema.parse(await req.json());

    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (parsed.name !== undefined) updates.name = parsed.name.trim();
    if (parsed.city !== undefined) {
      const defaults = getCityDefaults(parsed.city);
      updates.city = defaults.city;
      updates.lat = defaults.lat;
      updates.lng = defaults.lng;
      if (parsed.address === undefined) {
        updates.address = defaults.address;
      }
    }
    if (parsed.address !== undefined) updates.address = parsed.address.trim();
    if (parsed.diet !== undefined) updates.diet = normalizeDiet(parsed.diet);
    if (parsed.allergens !== undefined) {
      updates.allergens = normalizeAllergens(parsed.allergens);
    }
    if (parsed.default_budget !== undefined) {
      updates.defaultBudget = parsed.default_budget;
    }

    const [updated] = await db
      .update(users)
      .set(updates)
      .where(eq(users.id, user.id))
      .returning();

    // If diet/allergens/address changed, invalidate any pending confirmations so safety checks re-run
    if (
      parsed.diet !== undefined ||
      parsed.allergens !== undefined ||
      parsed.address !== undefined
    ) {
      await invalidateActiveConfirmations(user.id);
    }

    return NextResponse.json({ user: toPublicUser(updated) });
  } catch (err) {
    return jsonError(err);
  }
}
