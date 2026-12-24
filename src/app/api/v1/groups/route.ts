import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateRequest } from "@/lib/auth";
import { createGroupOrder, listGroupOrdersForHost } from "@/lib/commerce/groups";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

const CreateGroupSchema = z.object({
  restaurant_id: z.string().min(1),
  title: z.string().max(80).optional(),
});

export async function GET(req: Request) {
  try {
    const { user } = await authenticateRequest(req);
    const groups = await listGroupOrdersForHost(user);
    return NextResponse.json({ groups });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: Request) {
  try {
    const { user } = await authenticateRequest(req);
    const parsed = CreateGroupSchema.parse(await req.json());
    const group = await createGroupOrder(user, parsed.restaurant_id, parsed.title);
    return NextResponse.json(group, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
