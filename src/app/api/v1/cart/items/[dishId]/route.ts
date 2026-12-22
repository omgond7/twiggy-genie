import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateRequest } from "@/lib/auth";
import { updateCartItem } from "@/lib/commerce/cart";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

const PatchItemSchema = z.object({
  quantity: z.number().int().min(0).max(20),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ dishId: string }> },
) {
  try {
    const { user } = await authenticateRequest(req);
    const { dishId } = await context.params;
    const parsed = PatchItemSchema.parse(await req.json());
    return NextResponse.json(await updateCartItem(user, dishId, parsed.quantity));
  } catch (err) {
    return jsonError(err);
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ dishId: string }> },
) {
  try {
    const { user } = await authenticateRequest(req);
    const { dishId } = await context.params;
    return NextResponse.json(await updateCartItem(user, dishId, 0));
  } catch (err) {
    return jsonError(err);
  }
}
