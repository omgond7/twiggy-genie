import { z } from "zod";

const EnvSchema = z.object({
  DATABASE_URL: z.string().min(1).default("postgresql://postgres:postgres@localhost:5432/twiggy_genie"),
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  LLM_PROVIDER: z.enum(["google", "groq", "openrouter"]).default("google"),
  GEMINI_API_KEY: z.string().optional(),
  GOOGLE_GENERATIVE_AI_API_KEY: z.string().optional(),
  GROQ_API_KEY: z.string().optional(),
  OPENROUTER_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default("gemini-3.1-flash-lite"),
  GROQ_MODEL: z.string().default("qwen/qwen3.8-27b"),
  OPENROUTER_MODEL: z.string().default("google/gemma-4-31b-it:free"),
  SESSION_SECRET: z.string().default("dev-twiggy-genie-secret-change-in-production"),
});

export type AppEnv = z.infer<typeof EnvSchema>;

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (cachedEnv) return cachedEnv;
  const parsed = EnvSchema.safeParse({
    DATABASE_URL: process.env.DATABASE_URL || undefined,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL || undefined,
    LLM_PROVIDER: process.env.LLM_PROVIDER || undefined,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY || undefined,
    GOOGLE_GENERATIVE_AI_API_KEY: process.env.GOOGLE_GENERATIVE_AI_API_KEY || undefined,
    GROQ_API_KEY: process.env.GROQ_API_KEY || undefined,
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY || undefined,
    GEMINI_MODEL: process.env.GEMINI_MODEL || undefined,
    GROQ_MODEL: process.env.GROQ_MODEL || undefined,
    OPENROUTER_MODEL: process.env.OPENROUTER_MODEL || undefined,
    SESSION_SECRET: process.env.SESSION_SECRET || undefined,
  });
  if (!parsed.success) {
    throw new Error(`Invalid environment configuration: ${parsed.error.message}`);
  }
  cachedEnv = parsed.data;
  return cachedEnv;
}

export function resetEnvCache(): void {
  cachedEnv = null;
}
