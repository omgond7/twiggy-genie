import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth";
import { previewOrder } from "@/lib/commerce/orders";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const { user } = await authenticateRequest(req);
    const preview = await previewOrder(user, "rest");
    return NextResponse.json(preview);
  } catch (err) {
    return jsonError(err);
  }
}
