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

export interface ActionItem {
  task: string;
  owner?: string;
  due?: string;
  priority?: "high" | "medium" | "low";
}

export interface EmailClassification {
  category: string;
  priority: "high" | "medium" | "low";
  reason: string;
}

export interface AIHelpers {
  generate: (prompt: string, systemInstruction?: string) => Promise<string>;
  generateReply: (
    email: Pick<EmailSummary, "from" | "subject" | "snippet"> & { body?: string }
  ) => Promise<string>;
  extractJSON: <T = unknown>(text: string, instruction: string) => Promise<T>;
  summarize: (
    text: string,
    style?: "bullets" | "tldr" | "executive"
  ) => Promise<string>;
  classifyEmail: (
    email: Pick<EmailSummary, "from" | "subject" | "snippet"> & { body?: string },
    categories?: string[]
  ) => Promise<EmailClassification>;
  extractActionItems: (text: string) => Promise<ActionItem[]>;
  translate: (text: string, targetLanguage: string) => Promise<string>;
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

    summarize: async (text, style = "bullets") => {
      consumeCall();
      if (dryRun) {
        console.log(`[DRY RUN] Would summarize text (${style})`);
        return `• [Dry run ${style} summary] Key takeaway extracted from ${String(text ?? "").length} chars.`;
      }

      const stylePrompt =
        style === "tldr"
          ? "Summarize this in 1-2 crisp sentences (TL;DR)."
          : style === "executive"
          ? "Write a tight executive brief: headline takeaway, key facts/numbers, and recommended next step."
          : "Summarize this into 3-5 crisp, scannable bullet points.";

      const base =
        "You summarize content accurately with zero filler or preamble.";
      return generate(`${stylePrompt}\n\nContent:\n${String(text ?? "").slice(0, 8000)}`, {
        systemInstruction: prefBlock ? `${base}\n\n${prefBlock}` : base,
      });
    },

    classifyEmail: async (email, categories) => {
      consumeCall();
      const allowed =
        Array.isArray(categories) && categories.length > 0
          ? categories
          : ["Urgent", "Client", "Finance", "Meetings", "Newsletters", "Travel", "Recruiting", "Promos", "Updates", "Other"];

      if (dryRun) {
        console.log(`[DRY RUN] Would classify "${email.subject}"`);
        const lower = `${email.subject} ${email.snippet}`.toLowerCase();
        const category = /invoice|receipt|payment/.test(lower)
          ? "Finance"
          : /newsletter|digest|unsubscribe/.test(lower)
          ? "Newsletters"
          : /meeting|sync|call/.test(lower)
          ? "Meetings"
          : allowed[0] || "Other";
        return {
          category,
          priority: /urgent|asap|invoice/.test(lower) ? "high" : "medium",
          reason: "[Dry run] Matched email subject/snippet keywords.",
        };
      }

      const content = email.body?.trim() || email.snippet || "";
      const prompt = [
        `Classify this email into ONE category from: ${allowed.join(", ")}.`,
        "Also assign priority: \"high\", \"medium\", or \"low\", and a short reason.",
        "",
        `From: ${email.from}`,
        `Subject: ${email.subject}`,
        "Body:",
        content.slice(0, 3500),
        "",
        'Return valid JSON: { "category": "...", "priority": "high|medium|low", "reason": "..." }',
      ].join("\n");

      const parsed = await generateJSON<Partial<EmailClassification>>(prompt, {
        systemInstruction:
          "You classify emails accurately for automated inbox triage. Return valid JSON only.",
      });
      return {
        category: String(parsed?.category || "Other"),
        priority:
          parsed?.priority === "high" || parsed?.priority === "low"
            ? parsed.priority
            : "medium",
        reason: String(parsed?.reason || ""),
      };
    },

    extractActionItems: async (text) => {
      consumeCall();
      if (dryRun) {
        console.log(`[DRY RUN] Would extract action items from ${String(text ?? "").length} chars`);
        return [
          {
            task: "[Dry run] Review and confirm launch copy",
            owner: "You",
            due: "Thursday noon",
            priority: "high",
          },
        ];
      }

      const prompt = [
        "Extract concrete action items / to-dos from this text.",
        "For each item include: task (short imperative), owner (if named), due (if mentioned), priority (high|medium|low).",
        "If there are no action items, return { \"items\": [] }.",
        "",
        "Text:",
        String(text ?? "").slice(0, 8000),
        "",
        'Return valid JSON: { "items": [{ "task": "...", "owner": "...", "due": "...", "priority": "medium" }] }',
      ].join("\n");

      const parsed = await generateJSON<{ items?: ActionItem[] }>(prompt, {
        systemInstruction:
          "You extract clear, actionable tasks with owners and deadlines. Return valid JSON only.",
      });
      if (!Array.isArray(parsed?.items)) return [];
      return parsed.items
        .filter((item) => item && typeof item.task === "string" && item.task.trim())
        .map((item) => ({
          task: item.task.trim(),
          owner: item.owner ? String(item.owner).trim() : undefined,
          due: item.due ? String(item.due).trim() : undefined,
          priority:
            item.priority === "high" || item.priority === "low"
              ? item.priority
              : "medium",
        }));
    },

    translate: async (text, targetLanguage) => {
      consumeCall();
      if (dryRun) {
        console.log(`[DRY RUN] Would translate text into ${targetLanguage}`);
        return `[Dry run translation to ${targetLanguage}] ${String(text ?? "").slice(0, 120)}`;
      }

      const base =
        "You are an accurate, natural translator. Return only the translated text with no explanation.";
      return generate(
        `Translate the following text into ${targetLanguage}, preserving formatting:\n\n${String(text ?? "").slice(0, 7000)}`,
        { systemInstruction: base }
      );
    },
  };
}
