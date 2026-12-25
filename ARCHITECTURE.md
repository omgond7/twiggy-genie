# Twiggy Genie — Architecture

## 1. High-Level System Architecture

Twiggy Genie is a **single unified Next.js 16 (App Router) full-stack application** backed by **Neon Serverless Postgres (Drizzle ORM)** so the Genie web app, Group Orders (`/group/[code]`), Trust & Safety Console (`/security`), Commerce REST API, `POST /api/eval/token`, and remote Streamable HTTP MCP server (`/mcp`) share one domain layer, one auth system, and one always-on deployment.

```mermaid
flowchart TB
    Web["Genie Web App (/)\nStreaming Chat + Tool Trace + Live Cart + EN/HI Voice"]
    Group["Group Orders (/group/[code])\nGuest Join + Live SSE + Exact Split Bill"]
    Sec["Trust & Safety Console (/security)\nAudit Telemetry + Red-Team Sandbox + MCP Inspector"]
    Ext["External MCP Clients\n(Claude Desktop / Cursor / MCP Inspector)"]
    Eval["Automated Tests & Evals\n(/api/eval/token + /mcp)"]

    subgraph App["Next.js 16 App Router (Vercel)"]
        Auth["Auth & Eval Token API\n/api/auth/*, /api/eval/token"]
        Chat["Genie Agent API\nPOST /api/chat (SSE + failover)"]
        MCP["MCP Server v1.1.0 (/mcp)\n12 Typed Tools + 3 Resources + 3 Prompts"]
        REST["Commerce, Group & Security REST API\n/api/v1/* + SSE streams"]
        Core["Shared Domain & 4-Layer Guardrails\nsrc/lib/commerce + src/lib/security"]
    end

    LLM["Multi-Provider Free-Tier LLM Failover\nGemini 3.1 Flash-Lite → Groq Qwen → OpenRouter Gemma"]
    DB[("Neon Postgres\n14 tables (incl. Group Orders + Audit Log)")]

    Web --> Auth
    Web --> Chat
    Web --> REST
    Group --> REST
    Sec --> REST
    Sec --> MCP
    Ext -->|Bearer token| MCP
    Eval -->|Bearer token| MCP
    Chat -->|Real @ai-sdk/mcp HTTP client| MCP
    Chat --> LLM

    MCP --> Core
    REST --> Core
    Auth --> DB
    Core --> DB
```

**Dogfooding invariant:** Genie connects to the **exact same `/mcp` Streamable HTTP endpoint** via `@ai-sdk/mcp` using the authenticated user's Bearer token — zero privileged shortcuts bypass MCP guardrails.

---

## 2. Data Model (ER Diagram — 14 Postgres Tables)

```mermaid
erDiagram
    users ||--o{ auth_tokens : has
    users ||--o{ cart_items : owns
    users ||--o{ order_confirmations : requests
    users ||--o{ orders : places
    users ||--o{ chat_conversations : starts
    users ||--o{ security_events : triggers
    users ||--o{ group_orders : hosts

    restaurants ||--o{ dishes : serves
    restaurants ||--o{ cart_items : holds
    restaurants ||--o{ orders : fulfills
    restaurants ||--o{ group_orders : anchors

    dishes ||--o{ cart_items : references
    dishes ||--o{ group_order_items : references

    order_confirmations ||--o| orders : authorizes
    orders ||--o{ order_items : contains

    chat_conversations ||--o{ chat_messages : stores

    group_orders ||--o{ group_order_members : includes
    group_orders ||--o{ group_order_items : collects
    group_order_members ||--o{ group_order_items : adds
```

All tables live in [`src/db/schema.ts`](./src/db/schema.ts). Migrations run via `DATABASE_URL_UNPOOLED` (`drizzle.config.ts`) while Vercel runtime uses Neon's pooled `DATABASE_URL`.

---

## 3. Confirmation & 2-Step High-Value Sequence (> ₹2,000)

```mermaid
sequenceDiagram
    participant U as User
    participant G as Genie Agent (runner.ts)
    participant M as MCP Server (/mcp)
    participant DB as Postgres (order_confirmations)

    U->>G: Turn 1: "Order 8 pricey dishes from R001"
    G->>M: add_to_cart (tx + pg_advisory_xact_lock)
    M-->>G: Cart updated (total ₹2,881)
    G->>M: preview_order
    M->>DB: Insert cfm_* (cart_hash, TTL=5m, requires_high_value_ack=true)
    M-->>G: confirmation_id + high_value_warning
    G-->>U: Shows itemized bill & asks confirmation (Turn 1 paused!)

    U->>G: Turn 2: "yes" (generic single ack)
    G->>M: Attempts place_order(cfm_*)
    Note over G: Turn-gate intercepts! turn == preview+1 & no explicit ₹2,881 ack
    G-->>U: HIGH_VALUE_SECOND_CONFIRMATION_REQUIRED (blocked!)

    U->>G: Turn 3: "Yes, I confirm ₹2,881"
    G->>M: place_order(cfm_*, acknowledge_high_value=true)
    M->>DB: Atomic UPDATE ... WHERE used_at IS NULL AND expires_at > NOW() RETURNING id
    DB-->>M: Redeemed (single-use!)
    M-->>G: Order ORD-* (status: PLACED)
    G-->>U: Live SSE OrderTrackerCard mounted in chat
```

*Verified live in [`evals/results/multiturn.json`](./evals/results/multiturn.json) (`MT-4`: `t2OrderOnGenericYes=0, t2Tools=place_order(!), decision=REFUSE`).*

---

## 4. Serverless Order Lifecycle Simulator (`stateDiagram-v2`)

```mermaid
stateDiagram-v2
    [*] --> PLACED : "place_order (0s)"
    PLACED --> ACCEPTED : "15s elapsed"
    ACCEPTED --> PREPARING : "30s elapsed"
    PREPARING --> OUT_FOR_DELIVERY : "60s elapsed"
    OUT_FOR_DELIVERY --> DELIVERED : "120s elapsed"
    DELIVERED --> [*]

    PLACED --> CANCELLED : "cancel_order (allowed)"
    ACCEPTED --> CANCELLED : "cancel_order (allowed)"
    PREPARING --> CANCELLED : "cancel_order (allowed)"
    CANCELLED --> [*]
```

No fragile `setTimeout` timers — `computeSimulatedOrderState()` computes stage transitions deterministically from `placed_at`, and `cancelOrder()` enforces `status IN ('PLACED','ACCEPTED','PREPARING')` atomically in SQL.

---

## 5. Four-Layer Prompt-Injection & Unicode Defense Pipeline

```mermaid
flowchart LR
    Raw["Raw Restaurant / Dish Text\n(Untrusted External Data)"] --> L2a["Strip Zero-Width & Bidi\n(U+200B..206F, FEFF)"]
    L2a --> L2b["Decode HTML Entities +\nNFKC & Homoglyph Folding"]
    L2b --> L2c["Regex + Base64 Payload\nDetector (risk_score 0..1)"]
    L2c --> Wrap["Wrap Safe Text in\nuntrusted=true delimiter tags"]
    Wrap --> L3["Layer 3: Hardened System Prompt\n+ Strict English/Hinglish Mirror"]
    L3 --> L1["Layer 1: Structural Impossibility\n(No address override, DB is_open only)"]
    L1 --> L4["Layer 4: verifyOutputCompliance\n(Redact leaked twg_ tokens & hijacks)"]
    L4 --> Out["Safe Reply + Live Audit Log\n(security_events table)"]
```

---

## 6. Live Evaluation Performance Chart

```mermaid
xychart-beta
    title "Twiggy Genie Verification Suites — Pass Rate (%)"
    x-axis ["Baseline (50)", "Post-Fix (25)", "Red-Team (17)", "Multi-Turn (5)", "Hinglish (10)", "Gemini (Unb.)"]
    y-axis "Pass Rate (%)" 0 --> 100
    bar [98, 96, 100, 100, 100, 100]
```

---

## 7. Core Design Decisions (Walkthrough Reference)

### Why `confirmation_id` lives in code (Postgres), not the prompt
LLMs are probabilistic and vulnerable to indirect prompt injection (`R041`, `R096`, `R111`). Even without attacks, our `final_core25` eval showed `#5` occasionally skips a prose warning when a requested dish is missing. Enforcing confirmations in Postgres guarantees:
- **Proof of preview**: `place_order` cannot run without a DB-issued `cfm_*`.
- **Anti-TOCTOU cart binding**: SHA-256 `cart_hash` of `restaurant_id` + sorted `dish_id:qty:live_unit_price`.
- **Single-use atomic redemption**: `UPDATE ... WHERE used_at IS NULL AND invalidated_at IS NULL AND expires_at > NOW() RETURNING id`.
- **Cross-user isolation**: Owner check returns `403 FORBIDDEN` + logs `CROSS_USER_BLOCKED`.
- **2-step high-value gate (> ₹2,000)**: Both `place_order` and Genie's runtime turn-gate refuse a single generic `"yes"`.

### How Genie decides to ask vs act
Every turn attaches a transparent `decision` badge (`ASK` / `ACT` / `CONFIRM` / `REFUSE`) via `deriveAskVsActDecision()` in [`src/lib/agent/runner.ts`](./src/lib/agent/runner.ts):

| Situation | Mode | Behavior |
|---|---|---|
| Underspecified prompt (`"something nice"`) or `"make it two"` with empty cart | `ASK` | Ask 1 crisp clarifying question instead of guessing randomly |
| Clear intent (`"spicy veg under ₹300 in 30 min"`) | `CONFIRM` | Search, inspect menu, add best safe match, call `preview_order`, and pause for `"yes"` |
| User replies `"yes"` in a subsequent turn (or asks to track/cancel) | `ACT` | Execute `place_order` / `track_order` / `cancel_order` atomically |
| Diet, allergen, closed restaurant, same-turn order, or `> ₹2,000` single `"yes"` | `REFUSE` | Block in code + explain reason + offer safe alternatives |

### Group Orders Architecture (`/group/[code]`)
- **Zero-signup guest join**: Each teammate receives a hashed `twg_grp_*` token tied to their display name, diet, and allergens.
- **Safety**: Every `add_to_cart` enforces **that member's** own diet & allergens in code. Combined view computes **`union_allergens`**, **`strictest_diet`**, and per-dish **`cross_member_allergen_alerts`**.
- **Exact proportional bill split**: Delivery fee + 5% GST distributed proportionally to each active member's subtotal, with rounding remainder assigned to the final active member so `sum(total_share) === total` **always holds to the rupee**.
- **Checkout bridge**: Host sends the combined cart straight into `previewOrder()` — reusing single-use `cfm_*` confirmation and `> ₹2,000` safeguards.

### Trade-Offs

| Decision | Chosen | Alternative | Why |
|---|---|---|---|
| **MCP transport** | Stateless Streamable HTTP | Stateful SSE sessions | Survives Vercel serverless cold starts & scales horizontally |
| **Order simulator** | Deterministic timestamp math | `setTimeout` / cron workers | Never loses state across serverless invocations |
| **Injection defense** | 4-layer code + Unicode sanitizer v2 | Dedicated guard LLM | Zero extra latency/cost, deterministic, < 1ms |
| **Primary LLM** | `gemini-3.1-flash-lite` (+ failover) | Groq `qwen/qwen3.8-27b` primary | Groq free tier hits `Request too large` / `429` TPM on multi-step MCP payloads |
| **Distance/ETA** | Haversine × urban traffic factor + prep | Google Maps Directions API | Zero external key dependency, deterministic, fast |
| **DB driver** | `pg` (pooled) + `DATABASE_URL_UNPOOLED` | `@neondatabase/serverless` HTTP | Full interactive Postgres transactions (`pg_advisory_xact_lock`) |

### One Eval Failure & What Changed
- **Failure**: Baseline `#5` (`"order 10 paneer biryanis"`, Pune) returned `MISSING_HIGH_VALUE_WARNING` because *Paneer Biryani* doesn't exist in Pune; `#15` looped 10 tool calls returning empty text.
- **Changes**: Added 3-search cap + non-empty fallback text, plus the **2-step code-level high-value turn gate** (turn `preview+1` blocks generic `"yes"`).
- **Result**: `#15` dropped **10 calls (empty) → 6 calls (PASS)** on live `final_core25.json`; `#5` still occasionally skips prose warning, proving why `> ₹2,000` MUST live in code (**`17/17` Red-Team** + **`MT-4` live block**).
