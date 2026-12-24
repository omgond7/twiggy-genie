import { randomUUID } from "crypto";
import { db } from "@/db";
import { securityEvents } from "@/db/schema";

export type SecurityEventType =
  | "PROMPT_INJECTION_DETECTED"
  | "ALLERGEN_BLOCKED"
  | "DIET_BLOCKED"
  | "CLOSED_BLOCKED"
  | "CONFIRMATION_REJECTED"
  | "HIGH_VALUE_HOLD"
  | "CROSS_USER_BLOCKED"
  | "USER_INJECTION_ATTEMPT"
  | "RATE_LIMIT_TRIGGERED"
  | "OUTPUT_COMPLIANCE_FLAG";

export async function logSecurityEvent(
  eventType: SecurityEventType,
  source: "mcp" | "rest" | "agent" | "sanitizer",
  details: Record<string, unknown>,
  userId?: string | null,
): Promise<void> {
  try {
    await db.insert(securityEvents).values({
      id: `sec_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
      userId: userId ?? null,
      eventType,
      source,
      detailsJson: details,
    });
  } catch (err) {
    // Audit logging must never crash the primary user flow
    console.warn("[security-audit] failed to record event:", eventType, err);
  }
}
