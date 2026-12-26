import { createGoogle } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";

export const PROVIDER = (process.env.LLM_PROVIDER ?? "google") as "google" | "groq" | "openrouter";

const defaults = {
  google: "gemini-3.5-flash",
  groq: "openai/gpt-oss-120b",
  openrouter: "google/gemini-3.5-flash",
} as const;

export const MODEL_ID = process.env.LLM_MODEL ?? process.env.GEMINI_MODEL ?? defaults[PROVIDER];
export const MAX_RETRIES = Number(process.env.LLM_MAX_RETRIES ?? 4);
const knownPrices: Record<string, [number, number]> = {
  "openai/gpt-oss-120b": [0.33, 0.71],
};

export const PRICE_IN_PER_M = Number(process.env.LLM_PRICE_IN_PER_M ?? knownPrices[MODEL_ID]?.[0] ?? 0);
export const PRICE_OUT_PER_M = Number(process.env.LLM_PRICE_OUT_PER_M ?? knownPrices[MODEL_ID]?.[1] ?? 0);

export function languageModel(): LanguageModel {
  switch (PROVIDER) {
    case "groq":
      return createGroq({ apiKey: process.env.GROQ_API_KEY })(MODEL_ID);
    case "openrouter":
      return createOpenAICompatible({
        name: "openrouter",
        baseURL: "https://openrouter.ai/api/v1",
        apiKey: process.env.OPENROUTER_API_KEY,
      })(MODEL_ID);
    default:
      return createGoogle({ apiKey: process.env.GEMINI_API_KEY ?? process.env.GOOGLE_GENERATIVE_AI_API_KEY })(MODEL_ID);
  }
}
