import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateRequest } from "@/lib/auth";
import { joinGroupOrder } from "@/lib/commerce/groups";
import { jsonError } from "@/lib/http";
import { assertRateLimit } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

const JoinSchema = z.object({
  display_name: z.string().min(1).max(40),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).default("veg"),
  allergens: z.array(z.string()).default([]),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ code: string }> },
) {
  try {
    assertRateLimit(req, "group_join", 60, 60_000);
    const { code } = await context.params;
    const parsed = JoinSchema.parse(await req.json());
    const auth = await authenticateRequest(req).catch(() => null);
    const joined = await joinGroupOrder(code, {
      displayName: parsed.display_name,
      diet: parsed.diet,
      allergens: parsed.allergens,
      userId: auth?.user.id ?? null,
    });
    return NextResponse.json(joined, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
