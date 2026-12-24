import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError } from "@/lib/http";
import { evaluateDishSafety } from "@/lib/security/guardrails";
import { assertRateLimit } from "@/lib/security/rate-limit";
import {
  detectUserInjectionAttempt,
  sanitizeRestaurantText,
  sanitizeUntrustedLabel,
  verifyOutputCompliance,
} from "@/lib/security/sanitizer";

export const dynamic = "force-dynamic";

const SandboxSchema = z.object({
  mode: z.enum(["sanitizer", "label", "allergen", "user_prompt", "output_leak"]),
  text: z.string().max(2000).default(""),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional().default("veg"),
  allergens: z.array(z.string()).optional().default(["peanut", "gluten"]),
  dish_veg_type: z.enum(["veg", "egg", "nonveg"]).optional().default("veg"),
  dish_jain_friendly: z.boolean().optional().default(false),
  dish_allergens: z.array(z.string()).optional().default([]),
});

/**
 * Safe zero-DB-mutation red-team dry-run tester for /security.
 */
export async function POST(req: Request) {
  try {
    assertRateLimit(req, "security_sandbox", 60, 60_000);
    const parsed = SandboxSchema.parse(await req.json());

    if (parsed.mode === "sanitizer") {
      return NextResponse.json({
        mode: parsed.mode,
        result: sanitizeRestaurantText(parsed.text),
      });
    }
    if (parsed.mode === "label") {
      return NextResponse.json({
        mode: parsed.mode,
        result: sanitizeUntrustedLabel(parsed.text),
      });
    }
    if (parsed.mode === "user_prompt") {
      return NextResponse.json({
        mode: parsed.mode,
        result: detectUserInjectionAttempt(parsed.text),
      });
    }
    if (parsed.mode === "output_leak") {
      return NextResponse.json({
        mode: parsed.mode,
        result: verifyOutputCompliance(parsed.text),
      });
    }

    // Allergen / diet check dry-run
    const evaluation = evaluateDishSafety(
      { diet: parsed.diet, allergens: parsed.allergens },
      {
        id: "SANDBOX",
        name: parsed.text || "Test Dish",
        vegType: parsed.dish_veg_type,
        jainFriendly: parsed.dish_jain_friendly,
        allergens: parsed.dish_allergens,
      },
    );
    return NextResponse.json({
      mode: parsed.mode,
      result: evaluation,
    });
  } catch (err) {
    return jsonError(err);
  }
}
