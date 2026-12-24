import { NextResponse } from "next/server";
import { z } from "zod";
import { addGroupOrderItem } from "@/lib/commerce/groups";
import { AppError } from "@/lib/errors";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

const AddItemSchema = z.object({
  dish_id: z.string().min(1),
  quantity: z.number().int().min(1).max(20).default(1),
  member_token: z.string().optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ code: string }> },
) {
  try {
    const { code } = await context.params;
    const parsed = AddItemSchema.parse(await req.json());
    const headerToken = req.headers.get("x-group-member-token")?.trim();
    const memberToken = headerToken || parsed.member_token?.trim();
    if (!memberToken) {
      throw new AppError("UNAUTHORIZED", "Missing group member token.", 401);
    }
    const group = await addGroupOrderItem(code, memberToken, parsed.dish_id, parsed.quantity);
    return NextResponse.json(group);
  } catch (err) {
    return jsonError(err);
  }
}
