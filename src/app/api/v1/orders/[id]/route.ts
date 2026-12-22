import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth";
import { trackOrder } from "@/lib/commerce/orders";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { user } = await authenticateRequest(req);
    const { id } = await context.params;
    return NextResponse.json(await trackOrder(user, id));
  } catch (err) {
    return jsonError(err);
  }
}
