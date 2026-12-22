import { and, desc, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { authTokens } from "@/db/schema";
import { authenticateRequest, issueToken } from "@/lib/auth";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

const CreateTokenSchema = z.object({
  label: z.string().min(1).max(60).default("Personal MCP Client"),
});

export async function GET(req: Request) {
  try {
    const { user } = await authenticateRequest(req);
    const list = await db
      .select({
        id: authTokens.id,
        label: authTokens.label,
        kind: authTokens.kind,
        expiresAt: authTokens.expiresAt,
        createdAt: authTokens.createdAt,
      })
      .from(authTokens)
      .where(
        and(
          eq(authTokens.userId, user.id),
          eq(authTokens.kind, "mcp"),
          isNull(authTokens.revokedAt),
        ),
      )
      .orderBy(desc(authTokens.createdAt));

    return NextResponse.json({ tokens: list });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: Request) {
  try {
    const { user } = await authenticateRequest(req);
    const parsed = CreateTokenSchema.parse(await req.json().catch(() => ({})));
    const { token, tokenId, expiresAt } = await issueToken(
      user.id,
      "mcp",
      parsed.label,
      60,
    );
    return NextResponse.json(
      {
        token,
        token_id: tokenId,
        label: parsed.label,
        expires_at: expiresAt.toISOString(),
      },
      { status: 201 },
    );
  } catch (err) {
    return jsonError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const { user } = await authenticateRequest(req);
    const url = new URL(req.url);
    const tokenId = url.searchParams.get("id");
    if (tokenId) {
      await db
        .update(authTokens)
        .set({ revokedAt: new Date() })
        .where(
          and(eq(authTokens.id, tokenId), eq(authTokens.userId, user.id)),
        );
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return jsonError(err);
  }
}
