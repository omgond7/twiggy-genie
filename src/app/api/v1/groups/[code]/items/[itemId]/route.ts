import { NextResponse } from "next/server";
import { z } from "zod";
import { updateGroupOrderItem } from "@/lib/commerce/groups";
import { AppError } from "@/lib/errors";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

const UpdateItemSchema = z.object({
  quantity: z.number().int().min(0).max(20),
  member_token: z.string().optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ code: string; itemId: string }> },
) {
  try {
    const { code, itemId } = await context.params;
    const parsed = UpdateItemSchema.parse(await req.json());
    const headerToken = req.headers.get("x-group-member-token")?.trim();
    const memberToken = headerToken || parsed.member_token?.trim();
    if (!memberToken) {
      throw new AppError("UNAUTHORIZED", "Missing group member token.", 401);
    }
    const group = await updateGroupOrderItem(code, memberToken, itemId, parsed.quantity);
    return NextResponse.json(group);
  } catch (err) {
    return jsonError(err);
  }
}
