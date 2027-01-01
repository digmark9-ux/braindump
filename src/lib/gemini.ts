/**
 * Gemini API wrapper for BrainDump.
 * Uses @google/generative-ai — free tier via Google AI Studio.
 */

import { GoogleGenerativeAI } from "@google/generative-ai";

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY ?? "");

// ─── Model selection ─────────────────────────────────────────
// Try the primary model first, then a lighter fallback if it is unavailable.
const MODEL_CHAIN = ["gemini-3.8-flash", "gemini-3.5-flash-lite"] as const;
const MAX_ATTEMPTS_PER_MODEL = 2;
const RETRY_DELAY_MS = 1_000;
const REQUEST_TIMEOUT_MS = 20_000;

export interface GenerationOptions {
  /** Temperature 0-1. Lower = more deterministic (good for code gen). */
  temperature?: number;
  /** System instruction prepended to the prompt. */
  systemInstruction?: string;
  /** Force the model to respond in JSON mode. */
  jsonMode?: boolean;
}

function getErrorStatus(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null) return undefined;

  const status = (error as { status?: unknown }).status;
  return typeof status === "number" ? status : undefined;
}

function isRetryableError(error: unknown): boolean {
  const status = getErrorStatus(error);

  if (status !== undefined) {
    return [429, 500, 502, 503, 504].includes(status);
  }

  // Network failures may not include an HTTP status.
  if (!(error instanceof Error)) return false;
  return /fetch|network|socket|timeout|abort|ECONNRESET|ETIMEDOUT/i.test(
    error.message
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function generateWithModel(
  modelName: string,
  prompt: string,
  options: GenerationOptions
): Promise<string> {
  const model = genAI.getGenerativeModel(
    {
      model: modelName,
      systemInstruction: options.systemInstruction,
      generationConfig: {
        temperature: options.temperature ?? 0.4,
        ...(options.jsonMode && { responseMimeType: "application/json" }),
      },
    },
    { timeout: REQUEST_TIMEOUT_MS }
  );

  const result = await model.generateContent(prompt);
  return result.response.text();
}

/**
 * Generate text from a prompt using Gemini.
 * Retries transient failures, then falls back to the next model.
 */
export async function generate(
  prompt: string,
  options: GenerationOptions = {}
): Promise<string> {
  let lastError: unknown;

  for (let modelIndex = 0; modelIndex < MODEL_CHAIN.length; modelIndex++) {
    const modelName = MODEL_CHAIN[modelIndex];
    const isLastModel = modelIndex === MODEL_CHAIN.length - 1;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS_PER_MODEL; attempt++) {
      try {
        return await generateWithModel(modelName, prompt, options);
      } catch (error) {
        lastError = error;

        // Auth, configuration, and prompt errors will not fix themselves.
        if (!isRetryableError(error)) {
          throw error;
        }

        if (isLastModel && attempt === MAX_ATTEMPTS_PER_MODEL) {
          throw error;
        }

        const switchingModels = attempt === MAX_ATTEMPTS_PER_MODEL;
        const delay = attempt * RETRY_DELAY_MS;

        console.warn(
          `[gemini] ${modelName} attempt ${attempt} failed ` +
            `(status: ${getErrorStatus(error) ?? "network"}). ` +
            (switchingModels
              ? "Trying fallback model."
              : `Retrying in ${delay}ms.`)
        );

        await sleep(delay);
      }
    }
  }

  throw lastError ?? new Error("Gemini generation failed");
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
