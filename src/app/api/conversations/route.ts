import { randomUUID } from "crypto";
import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { chatConversations } from "@/db/schema";
import { authenticateRequest } from "@/lib/auth";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

const CreateConvSchema = z.object({
  title: z.string().max(120).optional(),
});

export async function GET(req: Request) {
  try {
    const { user } = await authenticateRequest(req);
    const list = await db
      .select()
      .from(chatConversations)
      .where(eq(chatConversations.userId, user.id))
      .orderBy(desc(chatConversations.updatedAt))
      .limit(30);
    return NextResponse.json({ conversations: list });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: Request) {
  try {
    const { user } = await authenticateRequest(req);
    const parsed = CreateConvSchema.parse(await req.json().catch(() => ({})));
    const [created] = await db
      .insert(chatConversations)
      .values({
        id: `conv_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
        userId: user.id,
        title: parsed.title?.trim() || "New order chat",
      })
      .returning();
    return NextResponse.json({ conversation: created }, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
