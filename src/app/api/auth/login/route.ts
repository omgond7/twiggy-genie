import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import {
  attachSessionCookie,
  issueToken,
  toPublicUser,
  verifyPassword,
} from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { jsonError } from "@/lib/http";
import { assertRateLimit } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(req: Request) {
  try {
    assertRateLimit(req, "auth_login", 30, 60_000);
    const parsed = LoginSchema.parse(await req.json());
    const email = parsed.email.trim().toLowerCase();

    const [row] = await db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (!row || !verifyPassword(parsed.password, row.passwordHash)) {
      throw new AppError("UNAUTHORIZED", "Invalid email or password.", 401);
    }

    const { token, expiresAt } = await issueToken(row.id, "session", "web-login");
    const res = NextResponse.json({ user: toPublicUser(row), token });
    attachSessionCookie(res, token, expiresAt);
    return res;
  } catch (err) {
    return jsonError(err);
  }
}
