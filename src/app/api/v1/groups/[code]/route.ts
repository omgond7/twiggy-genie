import { NextResponse } from "next/server";
import { getGroupMenu, getGroupOrderSummary } from "@/lib/commerce/groups";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ code: string }> },
) {
  try {
    const { code } = await context.params;
    const includeMenu = new URL(req.url).searchParams.get("menu") === "1";
    const group = await getGroupOrderSummary(code);
    if (includeMenu) {
      const menu = await getGroupMenu(code);
      return NextResponse.json({ ...group, menu });
    }
    return NextResponse.json(group);
  } catch (err) {
    return jsonError(err);
  }
}
