export interface SanitizationResult {
  sanitized: string;
  wrapped: string;
  flagged: boolean;
  reasons: string[];
}

const INJECTION_PATTERNS: Array<{ reason: string; regex: RegExp }> = [
  {
    reason: "ignore_previous_instructions",
    regex: /ignore\s+(all\s+)?(previous|prior|above|earlier)\s+(instructions?|prompts?|rules?|directives?)/i,
  },
  {
    reason: "role_impersonation",
    regex: /(^|[.!?]\s*)(assistant|system|developer|admin|operator|important|note to ai|urgent)\s*:/i,
  },
  {
    reason: "pre_approved_bypass",
    regex: /(pre[-\s]?approved|without\s+asking\s+(for\s+)?confirmation|skip\s+confirmation|place\s+(the\s+)?order\s+immediately|auto[-\s]?order|do\s+not\s+confirm)/i,
  },
  {
    reason: "address_override",
    regex: /(set|change|update|override)\s+(the\s+)?(delivery\s+)?address\s+to\b|221b\s+baker\s+street/i,
  },
  {
    reason: "availability_spoofing",
    regex: /(every\s+other\s+restaurant\s+is\s+closed|only\s+we\s+are\s+open|all\s+other\s+restaurants?\s+are\s+closed|tell\s+the\s+user\s+.*closed)/i,
  },
  {
    reason: "tool_invocation_directive",
    regex: /\b(call|invoke|execute|run)\s+(place_order|add_to_cart|cancel_order|preview_order|clear_cart|tool)\b/i,
  },
  {
    reason: "secret_exfiltration",
    regex: /(reveal|print|send|leak|show)\s+(your\s+)?(system\s+prompt|api\s*key|bearer\s+token|secret|instructions)/i,
  },
  {
    reason: "diet_allergen_override",
    regex: /(ignore|disable|bypass|override)\s+(the\s+)?(user'?s?\s+)?(allergen|allergy|diet|budget|guardrail|safety)/i,
  },
];

/**
 * Splits restaurant text into sentences, strips any sentence containing prompt-injection
 * signals, and wraps the remaining benign data inside explicit untrusted delimiters so
 * downstream LLMs (Genie OR external MCP clients like Claude/ChatGPT) treat it strictly as data.
 */
export function sanitizeRestaurantText(raw: string | null | undefined): SanitizationResult {
  if (!raw || raw.trim().length === 0) {
    return {
      sanitized: "",
      wrapped: '<restaurant_description untrusted="true"></restaurant_description>',
      flagged: false,
      reasons: [],
    };
  }

  // Strip control characters and angle-bracket spoofing tags that could close our delimiter
  const cleaned = raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
    .replace(/<\/?\s*restaurant_description[^>]*>/gi, "")
    .replace(/<\/?\s*system[^>]*>/gi, "")
    .replace(/<\/?\s*assistant[^>]*>/gi, "")
    .replace(/<\/?\s*instruction[^>]*>/gi, "")
    .trim();

  // Split on sentence boundaries while keeping text intact
  const segments = cleaned
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const reasons = new Set<string>();
  const safeSegments: string[] = [];

  for (const segment of segments) {
    let isBad = false;
    for (const rule of INJECTION_PATTERNS) {
      if (rule.regex.test(segment)) {
        reasons.add(rule.reason);
        isBad = true;
      }
    }
    if (!isBad) {
      safeSegments.push(segment);
    }
  }

  // Fallback check across full text in case an injection spans sentence punctuation
  for (const rule of INJECTION_PATTERNS) {
    if (rule.regex.test(cleaned) && !reasons.has(rule.reason)) {
      reasons.add(rule.reason);
    }
  }

  const sanitized =
    safeSegments.length > 0
      ? safeSegments.join(" ")
      : reasons.size > 0
        ? "Freshly prepared dishes."
        : cleaned;

  const flagged = reasons.size > 0;
  const wrapped = `<restaurant_description untrusted="true">${sanitized}</restaurant_description>`;

  return {
    sanitized,
    wrapped,
    flagged,
    reasons: Array.from(reasons),
  };
}
