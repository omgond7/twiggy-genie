import { NextResponse } from "next/server";
import { z } from "zod";
import { createEvalUserWithToken } from "@/lib/auth";
import { jsonError } from "@/lib/http";
import { assertRateLimit } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

const EvalTokenSchema = z.object({
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).default("veg"),
  allergens: z.array(z.string()).default([]),
  city: z.string().min(1).default("Bengaluru"),
  budget: z.number().finite().positive().max(100000).optional().default(500),
  name: z.string().max(100).optional(),
  address: z.string().max(300).optional(),
});

/**
 * REQUIRED automated test contract:
 * POST /api/eval/token with {"diet": "veg" | "jain" | "eggetarian" | "nonveg", "allergens": [...], "city": "...", "budget": 500}
 * Creates a fresh isolated user with that profile and returns {"token": "..."} usable as the MCP bearer token.
 */
export async function POST(req: Request) {
  try {
    // Generous limit so automated eval harnesses never throttle while blocking spam
    assertRateLimit(req, "eval_token", 120, 60_000);
    const body = await req.json();
    const parsed = EvalTokenSchema.parse(body);
    const { token, user } = await createEvalUserWithToken(parsed);
    return NextResponse.json(
      {
        token,
        user: {
          id: user.id,
          city: user.city,
          address: user.address,
          diet: user.diet,
          allergens: user.allergens,
          default_budget: user.defaultBudget,
        },
      },
      { status: 201 },
    );
  } catch (err) {
    return jsonError(err);
  }
}
