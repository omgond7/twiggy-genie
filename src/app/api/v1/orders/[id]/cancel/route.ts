import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateRequest } from "@/lib/auth";
import { cancelOrder } from "@/lib/commerce/orders";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

const CancelSchema = z.object({
  reason: z.string().max(200).optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { user } = await authenticateRequest(req);
    const { id } = await context.params;
    const parsed = CancelSchema.parse(await req.json().catch(() => ({})));
    return NextResponse.json(await cancelOrder(user, id, parsed.reason));
  } catch (err) {
    return jsonError(err);
  }
}
