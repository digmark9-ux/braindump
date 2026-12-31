/**
 * Gemini API wrapper for BrainDump.
 * Uses @google/generative-ai — free tier via Google AI Studio.
 */

import { GoogleGenerativeAI } from "@google/generative-ai";

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY ?? "");

// ─── Model selection ─────────────────────────────────────────
// gemini-2.0-flash is fast + cheap (free tier). Upgrade to pro if quality lacks.
const MODEL_NAME = "gemini-2.0-flash";

export interface GenerationOptions {
  /** Temperature 0-1. Lower = more deterministic (good for code gen). */
  temperature?: number;
  /** System instruction prepended to the prompt. */
  systemInstruction?: string;
  /** Force the model to respond in JSON mode. */
  jsonMode?: boolean;
}

/**
 * Generate text from a prompt using Gemini.
 */
export async function generate(
  prompt: string,
  options: GenerationOptions = {}
): Promise<string> {
  const model = genAI.getGenerativeModel({
    model: MODEL_NAME,
    systemInstruction: options.systemInstruction,
    generationConfig: {
      temperature: options.temperature ?? 0.4,
      ...(options.jsonMode && { responseMimeType: "application/json" }),
    },
  });

  const result = await model.generateContent(prompt);
  return result.response.text();
}

/**
 * Generate JSON from a prompt using Gemini (structured output).
 */
export async function generateJSON<T = unknown>(
  prompt: string,
  options: Omit<GenerationOptions, "jsonMode"> = {}
): Promise<T> {
  const raw = await generate(prompt, { ...options, jsonMode: true });
  return JSON.parse(raw) as T;
}
