import { and, asc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { chatConversations, chatMessages } from "@/db/schema";
import { authenticateRequest } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { user } = await authenticateRequest(req);
    const { id } = await context.params;
    const [conv] = await db
      .select()
      .from(chatConversations)
      .where(and(eq(chatConversations.id, id), eq(chatConversations.userId, user.id)))
      .limit(1);

    if (!conv) {
      throw new AppError("NOT_FOUND", "Conversation not found.", 404);
    }

    const messages = await db
      .select()
      .from(chatMessages)
      .where(eq(chatMessages.conversationId, conv.id))
      .orderBy(asc(chatMessages.createdAt));

    return NextResponse.json({ conversation: conv, messages });
  } catch (err) {
    return jsonError(err);
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { user } = await authenticateRequest(req);
    const { id } = await context.params;
    await db
      .delete(chatConversations)
      .where(and(eq(chatConversations.id, id), eq(chatConversations.userId, user.id)));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return jsonError(err);
  }
}
