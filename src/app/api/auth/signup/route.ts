import { randomUUID } from "crypto";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import {
  attachSessionCookie,
  hashPassword,
  issueToken,
  toPublicUser,
} from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { jsonError } from "@/lib/http";
import { assertRateLimit } from "@/lib/security/rate-limit";
import {
  getCityDefaults,
  normalizeAllergens,
  normalizeDiet,
} from "@/lib/security/normalizer";

export const dynamic = "force-dynamic";

const SignupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6).max(128),
  name: z.string().min(1).max(100),
  city: z.string().min(1).default("Bengaluru"),
  address: z.string().max(300).optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).default("veg"),
  allergens: z.array(z.string()).default([]),
  default_budget: z.number().int().min(50).max(50000).default(500),
});

export async function POST(req: Request) {
  try {
    assertRateLimit(req, "auth_signup", 20, 60_000);
    const parsed = SignupSchema.parse(await req.json());
    const email = parsed.email.trim().toLowerCase();

    const [existing] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (existing) {
      throw new AppError("CONFLICT", "An account with this email already exists.", 409);
    }

    const cityInfo = getCityDefaults(parsed.city);
    const [created] = await db
      .insert(users)
      .values({
        id: `usr_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
        email,
        passwordHash: hashPassword(parsed.password),
        name: parsed.name.trim(),
        city: cityInfo.city,
        address: parsed.address?.trim() || cityInfo.address,
        lat: cityInfo.lat,
        lng: cityInfo.lng,
        diet: normalizeDiet(parsed.diet),
        allergens: normalizeAllergens(parsed.allergens),
        defaultBudget: parsed.default_budget,
        isEval: false,
      })
      .returning();

    const { token, expiresAt } = await issueToken(created.id, "session", "web-signup");
    const res = NextResponse.json({ user: toPublicUser(created), token }, { status: 201 });
    attachSessionCookie(res, token, expiresAt);
    return res;
  } catch (err) {
    return jsonError(err);
  }
}
