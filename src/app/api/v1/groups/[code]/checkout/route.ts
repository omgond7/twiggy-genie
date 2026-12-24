import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth";
import { checkoutGroupOrderToPreview } from "@/lib/commerce/groups";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  context: { params: Promise<{ code: string }> },
) {
  try {
    const { user } = await authenticateRequest(req);
    const { code } = await context.params;
    const result = await checkoutGroupOrderToPreview(user, code);
    return NextResponse.json(result);
  } catch (err) {
    return jsonError(err);
  }
}
