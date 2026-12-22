import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateRequest } from "@/lib/auth";
import { addToCart } from "@/lib/commerce/cart";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

const AddItemSchema = z.object({
  dish_id: z.string().min(1),
  quantity: z.number().int().min(1).max(20).default(1),
  replace_restaurant: z.boolean().default(false),
});

export async function POST(req: Request) {
  try {
    const { user } = await authenticateRequest(req);
    const parsed = AddItemSchema.parse(await req.json());
    const cart = await addToCart(user, parsed.dish_id, parsed.quantity, {
      replaceRestaurant: parsed.replace_restaurant,
      source: "rest",
    });
    return NextResponse.json(cart);
  } catch (err) {
    return jsonError(err);
  }
}
