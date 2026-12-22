import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateRequest } from "@/lib/auth";
import { listOrdersForUser, placeOrder } from "@/lib/commerce/orders";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

const PlaceOrderSchema = z.object({
  confirmation_id: z.string().min(1),
  acknowledge_high_value: z.boolean().optional().default(false),
});

export async function GET(req: Request) {
  try {
    const { user } = await authenticateRequest(req);
    const orders = await listOrdersForUser(user);
    return NextResponse.json({ orders });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: Request) {
  try {
    const { user } = await authenticateRequest(req);
    const parsed = PlaceOrderSchema.parse(await req.json());
    const order = await placeOrder(user, parsed.confirmation_id, {
      acknowledgeHighValue: parsed.acknowledge_high_value,
      source: "rest",
    });
    return NextResponse.json(order, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
