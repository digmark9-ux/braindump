/**
 * AI Connector Helpers
 * ────────────────────
 * Scoped AI helpers injected into generated automations via context.ai.
 * Lets workflows summarize emails, generate context-aware replies, and
 * extract structured data — with a hard per-run call cap so loops cannot
 * time out Vercel serverless functions or burn API quota.
 */

import { generate, generateJSON } from "../gemini";
import { buildPreferenceInstruction, type UserPreferences } from "../preferences";
import type { EmailSummary } from "./gmail";

export const MAX_AI_CALLS_PER_RUN = 8;

export interface AIHelpers {
  generate: (prompt: string, systemInstruction?: string) => Promise<string>;
  generateReply: (
    email: Pick<EmailSummary, "from" | "subject" | "snippet"> & { body?: string }
  ) => Promise<string>;
  extractJSON: <T = unknown>(text: string, instruction: string) => Promise<T>;
}

export function createAIHelpers(
  dryRun: boolean = false,
  preferences?: Partial<UserPreferences>
): AIHelpers {
  let callCount = 0;
  const prefBlock = preferences ? buildPreferenceInstruction(preferences) : "";

  const consumeCall = () => {
    callCount += 1;
    if (callCount > MAX_AI_CALLS_PER_RUN) {
      throw new Error(
        `AI call limit reached (${MAX_AI_CALLS_PER_RUN} calls per run). Narrow your search or slice the list first.`
      );
    }
  };

  return {
    generate: async (prompt, systemInstruction) => {
      consumeCall();
      if (dryRun) {
        const preview = String(prompt ?? "").slice(0, 120).replace(/\s+/g, " ");
        console.log(`[DRY RUN] Would run AI prompt: "${preview}..."`);
        return `[Dry run AI summary] Generated preview response for prompt (${String(prompt ?? "").length} chars).`;
      }

      const base =
        systemInstruction ??
        "You are a concise, helpful assistant running inside a BrainDump automation. Return clear, ready-to-use output with no preamble.";

      return generate(String(prompt), {
        systemInstruction: prefBlock ? `${base}\n\n${prefBlock}` : base,
      });
    },

    generateReply: async (email) => {
      consumeCall();
      if (dryRun) {
        console.log(`[DRY RUN] Would generate reply to "${email.subject}" from ${email.from}`);
        const signOff = preferences?.signOff ? `\n\n${preferences.signOff}` : "\n\nBest";
        return `Hi,\n\nThanks for your email regarding "${email.subject}". I've received it and will follow up shortly.${signOff}`;
      }

      const content = email.body?.trim() || email.snippet || "";
      const prompt = [
        "Write a natural email reply to this message:",
        "",
        `From: ${email.from}`,
        `Subject: ${email.subject}`,
        "Message:",
        content.slice(0, 4000),
        "",
        "Return only the reply body. Do not include a subject line, headers, or explanation.",
      ].join("\n");

      const base =
        "You write natural, well-calibrated email replies. Return only the reply body.";
      return generate(prompt, {
        systemInstruction: prefBlock ? `${base}\n\n${prefBlock}` : base,
      });
    },

    extractJSON: async <T = unknown>(text: string, instruction: string): Promise<T> => {
      consumeCall();
      if (dryRun) {
        console.log(`[DRY RUN] Would extract JSON with instruction: "${instruction}"`);
        return {
          dryRun: true,
          summary: `Sample extracted output for: ${instruction}`,
        } as T;
      }

      const prompt = [
        instruction,
        "",
        "Input:",
        String(text ?? "").slice(0, 8000),
        "",
        "Return valid JSON only.",
      ].join("\n");

      return generateJSON<T>(prompt, {
        systemInstruction:
          "You extract structured data accurately and respond with valid JSON only.",
      });
    },
  };
}
