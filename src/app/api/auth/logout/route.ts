import { NextResponse } from "next/server";
import {
  clearSessionCookie,
  extractBearerToken,
  extractCookieToken,
  revokeToken,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const token = extractBearerToken(req) ?? extractCookieToken(req);
  if (token) {
    await revokeToken(token);
  }
  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res);
  return res;
}
