import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";
import { getEnv } from "@/lib/env";

export type LlmProviderName = "google" | "groq" | "openrouter";

export interface ModelConfig {
  provider: LlmProviderName;
  modelId: string;
  // Approximate USD per 1M tokens for eval cost tracking
  inputCostPer1M: number;
  outputCostPer1M: number;
}

const PRICING: Record<string, { input: number; output: number }> = {
  "gemini-3.1-flash-lite": { input: 0.075, output: 0.3 },
  "gemini-3.5-flash-lite": { input: 0.1, output: 0.4 },
  "gemini-3.5-flash": { input: 0.15, output: 0.6 },
  "qwen/qwen3.8-27b": { input: 0.2, output: 0.6 },
  "openai/gpt-oss-120b": { input: 0.15, output: 0.6 },
  "openai/gpt-oss-20b": { input: 0.075, output: 0.3 },
  "google/gemma-4-31b-it:free": { input: 0, output: 0 },
  "scaledown/toolcall-fast:free": { input: 0, output: 0 },
  "gemini-2.5-flash": { input: 0.15, output: 0.6 },
  "llama-3.3-70b-versatile": { input: 0.59, output: 0.79 },
};

export function getConfigForProvider(provider: LlmProviderName): ModelConfig {
  const env = getEnv();

  if (provider === "groq") {
    const p = PRICING[env.GROQ_MODEL] ?? { input: 0.59, output: 0.79 };
    return {
      provider,
      modelId: env.GROQ_MODEL,
      inputCostPer1M: p.input,
      outputCostPer1M: p.output,
    };
  }
  if (provider === "openrouter") {
    const p = PRICING[env.OPENROUTER_MODEL] ?? { input: 0.25, output: 0.8 };
    return {
      provider,
      modelId: env.OPENROUTER_MODEL,
      inputCostPer1M: p.input,
      outputCostPer1M: p.output,
    };
  }

  const p = PRICING[env.GEMINI_MODEL] ?? { input: 0.15, output: 0.6 };
  return {
    provider: "google",
    modelId: env.GEMINI_MODEL,
    inputCostPer1M: p.input,
    outputCostPer1M: p.output,
  };
}

export function getActiveModelConfig(): ModelConfig {
  return getConfigForProvider(getEnv().LLM_PROVIDER);
}

function hasKeyForProvider(provider: LlmProviderName): boolean {
  const env = getEnv();
  if (provider === "groq") return Boolean(env.GROQ_API_KEY);
  if (provider === "openrouter") return Boolean(env.OPENROUTER_API_KEY);
  return Boolean(env.GEMINI_API_KEY ?? env.GOOGLE_GENERATIVE_AI_API_KEY);
}

export function buildLanguageModelForProvider(provider: LlmProviderName): LanguageModel {
  const env = getEnv();
  const config = getConfigForProvider(provider);

  if (provider === "groq") {
    const apiKey = env.GROQ_API_KEY;
    if (!apiKey) {
      throw new Error("GROQ_API_KEY is missing. Configure it in .env.local or switch LLM_PROVIDER.");
    }
    const groq = createOpenAI({
      baseURL: "https://api.groq.com/openai/v1",
      apiKey,
    });
    return groq.chat(config.modelId);
  }

  if (provider === "openrouter") {
    const apiKey = env.OPENROUTER_API_KEY;
    if (!apiKey) {
      throw new Error("OPENROUTER_API_KEY is missing. Configure it in .env.local or switch LLM_PROVIDER.");
    }
    const openrouter = createOpenAI({
      baseURL: "https://openrouter.ai/api/v1",
      apiKey,
    });
    return openrouter.chat(config.modelId);
  }

  const apiKey = env.GEMINI_API_KEY ?? env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY (or GOOGLE_GENERATIVE_AI_API_KEY) is missing. Configure it in .env.local or set LLM_PROVIDER=groq|openrouter.",
    );
  }
  const google = createGoogleGenerativeAI({ apiKey });
  return google(config.modelId);
}

export function getLanguageModel(): LanguageModel {
  const primary = getEnv().LLM_PROVIDER;
  if (hasKeyForProvider(primary)) return buildLanguageModelForProvider(primary);
  const candidates = getModelCandidates();
  if (candidates.length > 0) return candidates[0].model;
  return buildLanguageModelForProvider(primary);
}

/**
 * Returns ordered list of configured free-tier LLM providers starting with LLM_PROVIDER.
 * Used for automatic failover on 429 / 503 / quota / transient provider outages.
 */
export function getModelCandidates(): Array<{ config: ModelConfig; model: LanguageModel }> {
  const primary = getEnv().LLM_PROVIDER;
  const order: LlmProviderName[] = [
    primary,
    ...(["google", "groq", "openrouter"] as LlmProviderName[]).filter((p) => p !== primary),
  ];

  const candidates: Array<{ config: ModelConfig; model: LanguageModel }> = [];
  for (const provider of order) {
    if (!hasKeyForProvider(provider)) continue;
    try {
      candidates.push({
        config: getConfigForProvider(provider),
        model: buildLanguageModelForProvider(provider),
      });
    } catch {
      // skip invalid provider config
    }
  }
  return candidates;
}

export function isFailoverWorthyError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /(429|503|502|504|rate.?limit|quota|overloaded|resource_exhausted|temporarily unavailable|fetch failed|timeout)/i.test(
    msg,
  );
}

export function estimateCostUsd(
  inputTokens: number,
  outputTokens: number,
  config: ModelConfig = getActiveModelConfig(),
): number {
  const inputCost = (inputTokens / 1_000_000) * config.inputCostPer1M;
  const outputCost = (outputTokens / 1_000_000) * config.outputCostPer1M;
  return Math.round((inputCost + outputCost) * 1_000_000) / 1_000_000;
}

export function isAnyLlmConfigured(): boolean {
  return (
    hasKeyForProvider("google") ||
    hasKeyForProvider("groq") ||
    hasKeyForProvider("openrouter")
  );
}

export function getConfiguredProviderNames(): LlmProviderName[] {
  return (["google", "groq", "openrouter"] as LlmProviderName[]).filter(hasKeyForProvider);
}
