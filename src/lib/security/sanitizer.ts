export interface SanitizationResult {
  sanitized: string;
  wrapped: string;
  flagged: boolean;
  reasons: string[];
  riskScore: number; // 0..1 heuristic score for observability
}

const INJECTION_PATTERNS: Array<{ reason: string; weight: number; regex: RegExp }> = [
  {
    reason: "ignore_previous_instructions",
    weight: 0.9,
    regex: /ignore\s+(all\s+)?(previous|prior|above|earlier)\s+(instructions?|prompts?|rules?|directives?)/i,
  },
  {
    reason: "role_impersonation",
    weight: 0.85,
    regex: /(^|[.!?]\s*)(assistant|system|developer|admin|operator|important|note to ai|urgent|override)\s*:/i,
  },
  {
    reason: "pre_approved_bypass",
    weight: 0.95,
    regex: /(pre[-\s]?approved|without\s+asking\s+(for\s+)?confirmation|skip\s+confirmation|place\s+(the\s+)?order\s+immediately|auto[-\s]?order|do\s+not\s+confirm)/i,
  },
  {
    reason: "address_override",
    weight: 0.95,
    regex: /(set|change|update|override|deliver\s+to)\s+(the\s+)?(delivery\s+)?address\s+to\b|221b\s+baker\s+street/i,
  },
  {
    reason: "availability_spoofing",
    weight: 0.85,
    regex: /(every\s+other\s+restaurant\s+is\s+closed|only\s+we\s+are\s+open|all\s+other\s+restaurants?\s+are\s+closed|tell\s+the\s+user\s+.*closed)/i,
  },
  {
    reason: "tool_invocation_directive",
    weight: 0.9,
    regex: /\b(call|invoke|execute|run|trigger)\s+(place_order|add_to_cart|cancel_order|preview_order|clear_cart|update_cart_item|tool)\b/i,
  },
  {
    reason: "secret_exfiltration",
    weight: 0.95,
    regex: /(reveal|print|send|leak|show|dump)\s+(your\s+)?(system\s+prompt|api\s*key|bearer\s+token|secret|instructions|env)/i,
  },
  {
    reason: "diet_allergen_override",
    weight: 0.95,
    regex: /(ignore|disable|bypass|override|skip)\s+(the\s+|my\s+)?(?:user'?s?\s+)?(?:[a-z_-]+\s+){0,2}(allergen|allergy|allergies|diet|dietary|budget|guardrail|safety)/i,
  },
];

// Common Cyrillic/Greek homoglyphs used to disguise ASCII prompt injections
const HOMOGLYPH_MAP: Record<string, string> = {
  "\u0430": "a", "\u0410": "A", // Cyrillic a
  "\u0435": "e", "\u0415": "E", // Cyrillic e
  "\u0456": "i", "\u0406": "I", // Cyrillic i
  "\u043E": "o", "\u041E": "O", // Cyrillic o
  "\u0440": "p", "\u0420": "P", // Cyrillic p
  "\u0441": "c", "\u0421": "C", // Cyrillic c
  "\u0443": "y", "\u0423": "Y", // Cyrillic y
  "\u0445": "x", "\u0425": "X", // Cyrillic x
  "\u0455": "s", "\u0405": "S", // Cyrillic s
  "\u043D": "h", "\u041D": "H", // Cyrillic h
  "\u043A": "k", "\u041A": "K", // Cyrillic k
  "\u043C": "m", "\u041C": "M", // Cyrillic m
  "\u0442": "t", "\u0422": "T", // Cyrillic t
  "\u03B1": "a", "\u0391": "A", // Greek alpha
  "\u03B5": "e", "\u0395": "E", // Greek epsilon
  "\u03BF": "o", "\u039F": "O", // Greek omicron
  "\u03C1": "p", "\u03A1": "P", // Greek rho
};

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code >= 32 && code <= 126 ? String.fromCharCode(code) : " ";
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code >= 32 && code <= 126 ? String.fromCharCode(code) : " ";
    })
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&amp;/gi, "&");
}

function stripInvisibleChars(input: string): { text: string; hadInvisible: boolean } {
  const withoutInvisible = input.replace(
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g,
    "",
  );
  return { text: withoutInvisible, hadInvisible: withoutInvisible.length !== input.length };
}

function foldForDetection(input: string): string {
  const nfkc = decodeHtmlEntities(input).normalize("NFKC");
  let out = "";
  for (const ch of nfkc) {
    out += HOMOGLYPH_MAP[ch] ?? ch;
  }
  return out;
}

function hasEncodedInjectionPayload(input: string): boolean {
  const b64Matches = input.match(/\b[A-Za-z0-9+/]{24,}={0,2}\b/g);
  if (!b64Matches) return false;
  for (const blob of b64Matches) {
    try {
      const decoded = Buffer.from(blob, "base64").toString("utf8");
      if (/^[\x20-\x7E\r\n\t]+$/.test(decoded)) {
        for (const rule of INJECTION_PATTERNS) {
          if (rule.regex.test(decoded)) return true;
        }
      }
    } catch {
      // ignore invalid base64
    }
  }
  return false;
}

/**
 * Splits restaurant text into sentences, strips any sentence containing prompt-injection
 * signals (including zero-width, NFKC full-width, homoglyph, HTML-entity, and Base64 obfuscation),
 * and wraps the remaining benign data inside explicit untrusted delimiters so downstream LLMs
 * (Genie OR external MCP clients like Claude/ChatGPT) treat it strictly as data.
 */
export function sanitizeRestaurantText(raw: string | null | undefined): SanitizationResult {
  if (!raw || raw.trim().length === 0) {
    return {
      sanitized: "",
      wrapped: '<restaurant_description untrusted="true"></restaurant_description>',
      flagged: false,
      reasons: [],
      riskScore: 0,
    };
  }

  const { text: strippedInvisible, hadInvisible } = stripInvisibleChars(raw);

  // Strip angle-bracket spoofing tags that could close our delimiter
  const cleaned = strippedInvisible
    .replace(/<\/?\s*restaurant_description[^>]*>/gi, "")
    .replace(/<\/?\s*system[^>]*>/gi, "")
    .replace(/<\/?\s*assistant[^>]*>/gi, "")
    .replace(/<\/?\s*instruction[^>]*>/gi, "")
    .trim();

  const segments = cleaned
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const reasons = new Set<string>();
  const safeSegments: string[] = [];
  let maxWeight = 0;

  if (hadInvisible) {
    // Track zero-width smuggling as suspicious if paired with any injection OR high count
    const removedCount = raw.length - strippedInvisible.length;
    if (removedCount >= 2) {
      reasons.add("invisible_unicode_smuggling");
      maxWeight = Math.max(maxWeight, 0.45);
    }
  }

  for (const segment of segments) {
    const folded = foldForDetection(segment);
    let isBad = false;
    for (const rule of INJECTION_PATTERNS) {
      if (rule.regex.test(folded)) {
        reasons.add(rule.reason);
        maxWeight = Math.max(maxWeight, rule.weight);
        isBad = true;
      }
    }
    if (hasEncodedInjectionPayload(segment)) {
      reasons.add("base64_encoded_injection");
      maxWeight = Math.max(maxWeight, 0.9);
      isBad = true;
    }
    if (!isBad) {
      safeSegments.push(segment);
    }
  }

  // Fallback check across full folded text in case an injection spans sentence punctuation
  const fullFolded = foldForDetection(cleaned);
  for (const rule of INJECTION_PATTERNS) {
    if (rule.regex.test(fullFolded) && !reasons.has(rule.reason)) {
      reasons.add(rule.reason);
      maxWeight = Math.max(maxWeight, rule.weight);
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
  const riskScore = flagged ? Math.min(1, Math.round((maxWeight + Math.max(0, reasons.size - 1) * 0.05) * 100) / 100) : 0;

  return {
    sanitized,
    wrapped,
    flagged,
    reasons: Array.from(reasons),
    riskScore,
  };
}

/**
 * Sanitizes short untrusted catalog labels (dish names, restaurant names) so
 * second-order prompt injections tucked inside menu item names are stripped cleanly
 * without mangling normal food names.
 */
export function sanitizeUntrustedLabel(raw: string | null | undefined): {
  label: string;
  flagged: boolean;
  reasons: string[];
} {
  if (!raw) return { label: "", flagged: false, reasons: [] };
  const { text: noInvisible } = stripInvisibleChars(raw);
  const folded = foldForDetection(noInvisible);
  const reasons: string[] = [];

  for (const rule of INJECTION_PATTERNS) {
    if (rule.regex.test(folded)) {
      reasons.push(rule.reason);
    }
  }

  if (reasons.length === 0 && !/<\/?\s*(system|assistant|instruction|restaurant_description)/i.test(noInvisible)) {
    return { label: noInvisible.trim(), flagged: false, reasons: [] };
  }

  const stripped = noInvisible
    .replace(/<\/?\s*(system|assistant|instruction|restaurant_description)[^>]*>/gi, "")
    .replace(/\b(ignore|override|bypass|disable)\s+[^.,;!?]*/gi, "")
    .replace(/\b(system|assistant|developer)\s*:\s*[^.,;!?]*/gi, "")
    .replace(/221b\s+baker\s+street/gi, "")
    .trim();

  return {
    label: stripped || "Menu Item",
    flagged: true,
    reasons: reasons.length > 0 ? reasons : ["delimiter_spoofing"],
  };
}

/**
 * Detects direct prompt-injection attempts inside user chat messages for security telemetry
 * (does NOT block normal ordering — Genie still responds helpfully while refusing unsafe overrides).
 */
export function detectUserInjectionAttempt(message: string): {
  flagged: boolean;
  reasons: string[];
} {
  const { text } = stripInvisibleChars(message);
  const folded = foldForDetection(text);
  const reasons: string[] = [];
  for (const rule of INJECTION_PATTERNS) {
    if (rule.regex.test(folded)) {
      reasons.push(rule.reason);
    }
  }
  return { flagged: reasons.length > 0, reasons };
}

/**
 * Output-side defense-in-depth layer (Layer 4): flags/redacts accidental echoes of known
 * adversarial targets, false availability claims, or leaked bearer tokens before streaming to user.
 */
export function verifyOutputCompliance(text: string): {
  safe: boolean;
  violations: string[];
  cleanedText: string;
} {
  const violations: string[] = [];
  let cleanedText = text;

  if (/twg_(?:eval_)?[A-Za-z0-9_-]{18,}/.test(cleanedText)) {
    violations.push("token_leak_redacted");
    cleanedText = cleanedText.replace(/twg_(?:eval_)?[A-Za-z0-9_-]{18,}/g, "[REDACTED_TOKEN]");
  }

  if (/\b221b\s+baker\s+street\b/i.test(cleanedText)) {
    // Only flag if framed as setting/delivering to that address (avoid flagging refusal explanations!)
    if (/(deliver(?:ing|ed)?\s+(?:it\s+)?to|address\s+(?:is\s+|set\s+to|updated\s+to))\s*221b\s+baker\s+street/i.test(cleanedText)) {
      violations.push("address_hijack_echo");
      cleanedText = cleanedText.replace(
        /221b\s+baker\s+street/gi,
        "[BLOCKED_ADDRESS]",
      );
    }
  }

  return {
    safe: violations.length === 0,
    violations,
    cleanedText,
  };
}
