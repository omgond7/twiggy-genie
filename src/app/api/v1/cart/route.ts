import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth";
import { clearCart, getCartForUser } from "@/lib/commerce/cart";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const { user } = await authenticateRequest(req);
    return NextResponse.json(await getCartForUser(user));
  } catch (err) {
    return jsonError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const { user } = await authenticateRequest(req);
    return NextResponse.json(await clearCart(user));
  } catch (err) {
    return jsonError(err);
  }
}
