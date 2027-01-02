/**
 * Gemini API wrapper for BrainDump.
 * Uses @google/generative-ai — free tier via Google AI Studio.
 */

import { GoogleGenerativeAI } from "@google/generative-ai";

// ─── Model selection ─────────────────────────────────────────
// Try the primary model first, then a lighter fallback if it is unavailable.
const MODEL_CHAIN = ["gemini-3.8-flash", "gemini-3.5-flash-lite"] as const;
const MAX_ATTEMPTS_PER_MODEL = 2;
const RETRY_DELAY_MS = 1_000;
const REQUEST_TIMEOUT_MS = 20_000;

export interface GenerationOptions {
  /** System instruction prepended to the prompt. */
  systemInstruction?: string;
  /** Force the model to respond in JSON mode. */
  jsonMode?: boolean;
  /** Retained for caller compatibility; Gemini 3.x ignores temperature. */
  temperature?: number;
  /** Per-request timeout override in milliseconds. */
  timeoutMs?: number;
  /** Max retries per model before switching to the fallback model. */
  maxAttemptsPerModel?: number;
  /** Absolute epoch ms deadline; stops retrying/waiting once exceeded. */
  deadlineMs?: number;
}

function getClient(): GoogleGenerativeAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured in environment variables.");
  }
  return new GoogleGenerativeAI(apiKey);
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
  options: GenerationOptions,
  timeoutMs: number
): Promise<string> {
  const genAI = getClient();
  const model = genAI.getGenerativeModel(
    {
      model: modelName,
      systemInstruction: options.systemInstruction,
      generationConfig: {
        ...(options.jsonMode && { responseMimeType: "application/json" }),
      },
    },
    { timeout: timeoutMs }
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
  const maxAttempts = options.maxAttemptsPerModel ?? MAX_ATTEMPTS_PER_MODEL;
  const baseTimeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;

  for (let modelIndex = 0; modelIndex < MODEL_CHAIN.length; modelIndex++) {
    const modelName = MODEL_CHAIN[modelIndex];
    const isLastModel = modelIndex === MODEL_CHAIN.length - 1;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      let attemptTimeout = baseTimeoutMs;
      if (options.deadlineMs !== undefined) {
        const remaining = options.deadlineMs - Date.now();
        if (remaining < 2_500) {
          throw (
            lastError ??
            new Error("The AI took too long to respond. Please try again.")
          );
        }
        attemptTimeout = Math.min(baseTimeoutMs, remaining - 500);
      }

      try {
        return await generateWithModel(modelName, prompt, options, attemptTimeout);
      } catch (error) {
        lastError = error;

        // Auth, configuration, and prompt errors will not fix themselves.
        if (!isRetryableError(error)) {
          throw error;
        }

        if (isLastModel && attempt === maxAttempts) {
          throw error;
        }

        const switchingModels = attempt === maxAttempts;
        const delay = attempt * RETRY_DELAY_MS;
        if (
          options.deadlineMs !== undefined &&
          options.deadlineMs - Date.now() < delay + 2_500
        ) {
          throw error;
        }
        const message = error instanceof Error ? error.message : String(error);

        console.warn(
          `[gemini] ${modelName} attempt ${attempt} failed ` +
            `(status: ${getErrorStatus(error) ?? "network"}): ${message}. ` +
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

export function extractJSON(raw: string): string {
  const trimmed = raw.trim();

  // 1. Try direct parse first (handles both objects and arrays without slicing)
  try {
    JSON.parse(trimmed);
    return trimmed;
  } catch {
    // fall through to extraction
  }

  // 2. Try markdown code fence if present
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    const inner = fenced[1].trim();
    try {
      JSON.parse(inner);
      return inner;
    } catch {
      // continue trying bracket extraction on inner content
    }
  }

  // 3. Respect whichever top-level delimiter comes first: array `[` vs object `{`
  const firstBracket = trimmed.indexOf("[");
  const lastBracket = trimmed.lastIndexOf("]");
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");

  const hasArray = firstBracket !== -1 && lastBracket > firstBracket;
  const hasObject = firstBrace !== -1 && lastBrace > firstBrace;

  if (hasArray && (!hasObject || firstBracket < firstBrace)) {
    return trimmed.slice(firstBracket, lastBracket + 1);
  }
  if (hasObject) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

/**
 * Generate JSON from a prompt using Gemini (structured output).
 */
export async function generateJSON<T = unknown>(
  prompt: string,
  options: Omit<GenerationOptions, "jsonMode"> = {}
): Promise<T> {
  const raw = await generate(prompt, { ...options, jsonMode: true });
  try {
    return JSON.parse(extractJSON(raw)) as T;
  } catch {
    throw new Error(
      `Gemini returned invalid JSON: ${raw.slice(0, 200)}${raw.length > 200 ? "..." : ""}`
    );
  }
}
