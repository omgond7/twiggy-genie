import {
  createHash,
  randomBytes,
  randomUUID,
  scryptSync,
  timingSafeEqual,
} from "crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { authTokens, users, type UserRow } from "@/db/schema";
import {
  SESSION_COOKIE_NAME,
  TOKEN_TTL_DAYS,
  type Diet,
} from "@/lib/constants";
import { AppError } from "@/lib/errors";
import {
  getCityDefaults,
  normalizeAllergens,
  normalizeDiet,
} from "@/lib/security/normalizer";

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens: string[];
  defaultBudget: number;
  isEval: boolean;
}

export function toPublicUser(row: UserRow): AuthenticatedUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    city: row.city,
    address: row.address,
    lat: row.lat,
    lng: row.lng,
    diet: normalizeDiet(row.diet),
    allergens: normalizeAllergens(row.allergens),
    defaultBudget: row.defaultBudget,
    isEval: row.isEval,
  };
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, hexKey] = parts;
  if (!salt || !hexKey) return false;
  const derived = scryptSync(password, salt, 64);
  const stored = Buffer.from(hexKey, "hex");
  if (derived.length !== stored.length) return false;
  return timingSafeEqual(derived, stored);
}

export function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

export function generateOpaqueToken(prefix = "twg"): string {
  return `${prefix}_${randomBytes(24).toString("base64url")}`;
}

export async function issueToken(
  userId: string,
  kind: "session" | "eval" | "mcp",
  label?: string,
  ttlDays = TOKEN_TTL_DAYS,
): Promise<{ token: string; tokenId: string; expiresAt: Date }> {
  const rawToken = generateOpaqueToken(kind === "eval" ? "twg_eval" : "twg");
  const tokenHash = hashToken(rawToken);
  const tokenId = `tok_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);

  await db.insert(authTokens).values({
    id: tokenId,
    tokenHash,
    userId,
    kind,
    label: label ?? null,
    expiresAt,
  });

  return { token: rawToken, tokenId, expiresAt };
}

export async function revokeToken(rawToken: string): Promise<void> {
  const tokenHash = hashToken(rawToken);
  await db
    .update(authTokens)
    .set({ revokedAt: new Date() })
    .where(eq(authTokens.tokenHash, tokenHash));
}

export async function getUserFromToken(
  rawToken: string | null | undefined,
): Promise<AuthenticatedUser | null> {
  if (!rawToken || rawToken.trim().length < 10) return null;
  const tokenHash = hashToken(rawToken.trim());
  const now = new Date();

  const rows = await db
    .select({
      user: users,
      tokenId: authTokens.id,
      lastUsedAt: authTokens.lastUsedAt,
    })
    .from(authTokens)
    .innerJoin(users, eq(authTokens.userId, users.id))
    .where(
      and(
        eq(authTokens.tokenHash, tokenHash),
        isNull(authTokens.revokedAt),
        gt(authTokens.expiresAt, now),
      ),
    )
    .limit(1);

  if (rows.length === 0) return null;

  // Throttled non-blocking telemetry update so auth_tokens.last_used_at stays accurate
  const prevUsed = rows[0].lastUsedAt;
  if (!prevUsed || now.getTime() - prevUsed.getTime() > 60_000) {
    db.update(authTokens)
      .set({ lastUsedAt: now })
      .where(eq(authTokens.id, rows[0].tokenId))
      .catch(() => {});
  }

  return toPublicUser(rows[0].user);
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.get("authorization") ?? req.headers.get("Authorization");
  if (!header) return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() ?? null;
}

export function extractCookieToken(req: Request): string | null {
  const cookieHeader = req.headers.get("cookie");
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const [k, ...v] = part.trim().split("=");
    if (k === SESSION_COOKIE_NAME) {
      return decodeURIComponent(v.join("="));
    }
  }
  return null;
}

export async function authenticateRequest(
  req: Request,
  options: { bearerOnly?: boolean } = {},
): Promise<{ user: AuthenticatedUser; token: string }> {
  const bearer = extractBearerToken(req);
  const rawToken = bearer ?? (options.bearerOnly ? null : extractCookieToken(req));
  if (!rawToken) {
    throw new AppError(
      "UNAUTHORIZED",
      options.bearerOnly
        ? "Missing Authorization: Bearer <token> header."
        : "Authentication required. Please log in or pass a Bearer token.",
      401,
    );
  }
  const user = await getUserFromToken(rawToken);
  if (!user) {
    throw new AppError("UNAUTHORIZED", "Invalid, expired, or revoked token.", 401);
  }
  return { user, token: rawToken };
}

export function attachSessionCookie(res: NextResponse, token: string, expiresAt: Date): void {
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export async function createEvalUserWithToken(input: {
  diet?: string;
  allergens?: string[];
  city?: string;
  budget?: number;
  name?: string;
  address?: string;
}): Promise<{ token: string; user: AuthenticatedUser }> {
  const userId = `usr_eval_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const defaults = getCityDefaults(input.city);
  const diet = normalizeDiet(input.diet);
  const allergens = normalizeAllergens(input.allergens);
  const budget =
    typeof input.budget === "number" && Number.isFinite(input.budget) && input.budget > 0
      ? Math.round(input.budget)
      : 500;

  const [created] = await db
    .insert(users)
    .values({
      id: userId,
      email: `${userId}@eval.twiggy.local`,
      passwordHash: hashPassword(randomBytes(24).toString("hex")),
      name: input.name ?? `Eval User (${diet})`,
      city: defaults.city,
      address: input.address?.trim() || defaults.address,
      lat: defaults.lat,
      lng: defaults.lng,
      diet,
      allergens,
      defaultBudget: budget,
      isEval: true,
    })
    .returning();

  const { token } = await issueToken(created.id, "eval", "automated-eval-token", 7);
  return { token, user: toPublicUser(created) };
}
