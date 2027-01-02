/**
 * Learning Loop & Dynamic Few-Shot Retriever
 * ──────────────────────────────────────────
 * Privacy-first helper that:
 * 1. Sanitizes prompt text (strips emails, URLs, phones, long tokens) before storage
 * 2. Scores similarity between a new request and approved PromptExample rows
 * 3. Injects the top 2 matching winning examples into /api/automate
 */

import { prisma } from "./db";
import type { Blueprint, ExecutionMode } from "./prompts/blueprint";

export interface FewShotExample {
  id: string;
  prompt: string;
  mode: ExecutionMode;
  blueprint: Blueprint;
  tags?: string;
}

const STOP_WORDS = new Set([
  "a", "an", "the", "and", "or", "to", "for", "of", "in", "on", "at", "my",
  "me", "i", "is", "are", "with", "from", "that", "this", "it", "be", "do",
  "can", "you", "please", "some", "any", "all", "into", "about", "as",
]);

/**
 * Strip personal identifiers from tester prompt text before saving it
 * as feedback or a reusable few-shot example.
 */
export function sanitizePromptText(text: string): string {
  return String(text ?? "")
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "<email>")
    .replace(/https?:\/\/\S+/gi, "<url>")
    .replace(/\+?\d[\d\s\-()]{7,}\d/g, "<phone>")
    .replace(/\b[a-zA-Z0-9_-]{28,}\b/g, "<id>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 400);
}

/**
 * Sanitize a blueprint JSON object so no personal email addresses or sheet IDs
 * leak into shared PromptExample records.
 */
export function sanitizeBlueprintForLearning(raw: unknown): Blueprint | null {
  if (!raw || typeof raw !== "object") return null;
  try {
    const cleaned = JSON.stringify(raw, (key, value) => {
      if (typeof value === "string") {
        if (value === "{{user_email}}") return value;
        if (key === "spreadsheetId" && !value.startsWith("{{")) return "{{spreadsheet_id}}";
        return value
          .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "{{recipient_email}}")
          .replace(/https?:\/\/\S+/gi, "<url>");
      }
      return value;
    });
    const parsed = JSON.parse(cleaned) as Blueprint;
    if (!parsed || !Array.isArray(parsed.actions)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function extractKeywords(text: string): string[] {
  const words = sanitizePromptText(text)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return Array.from(new Set(words));
}

export function scorePromptSimilarity(query: string, candidate: string, tags = ""): number {
  const qTokens = new Set(extractKeywords(query));
  if (qTokens.size === 0) return 0;

  const cTokens = new Set(extractKeywords(`${candidate} ${tags}`));
  if (cTokens.size === 0) return 0;

  let overlap = 0;
  for (const token of qTokens) {
    if (cTokens.has(token)) {
      overlap += 1;
    } else {
      // Partial prefix match (e.g. "summarize" <-> "summary", "invoice" <-> "invoices")
      for (const cToken of cTokens) {
        if (
          token.length >= 4 &&
          cToken.length >= 4 &&
          (cToken.startsWith(token.slice(0, 4)) || token.startsWith(cToken.slice(0, 4)))
        ) {
          overlap += 0.6;
          break;
        }
      }
    }
  }

  return overlap / Math.sqrt(qTokens.size * cTokens.size);
}

// Curated built-in fallback examples used before Postgres has approved rows
const BUILTIN_EXAMPLES: FewShotExample[] = [
  {
    id: "builtin-invoices",
    prompt: "Search my latest 5 emails for invoices and log vendor, amount, and due date to a new Google Sheet",
    mode: "task",
    tags: "invoice receipt extract json sheet log",
    blueprint: {
      mode: "task",
      title: "Extract invoices to Google Sheet",
      description: "Find recent invoice emails, extract billing details with AI, and save them to a new Sheet.",
      trigger: { type: "manual" },
      actions: [
        { connector: "gmail", operation: "search_emails", params: { q: "invoice OR receipt", maxResults: "5" } },
        { connector: "gmail", operation: "get_email", params: { messageId: "{{from_search}}" } },
        { connector: "ai", operation: "extract_json", params: { instruction: "Extract vendor, amount, currency, and dueDate" } },
        { connector: "google_sheets", operation: "create_sheet", params: { title: "Invoice Tracker" } },
        { connector: "google_sheets", operation: "append_row", params: { sheetName: "Sheet1", values: "{{extracted_rows}}" } },
      ],
    },
  },
  {
    id: "builtin-meeting-brief",
    prompt: "Every morning at 8am check my calendar events and unread emails and email me a prioritized brief",
    mode: "automation",
    tags: "morning daily schedule calendar brief summary email",
    blueprint: {
      mode: "automation",
      title: "Morning Calendar & Inbox Brief",
      description: "Combine today's meetings and unread emails into one prioritized brief sent every morning.",
      trigger: { type: "cron", schedule: "0 8 * * *", humanReadable: "Every morning at 8am" },
      actions: [
        { connector: "google_calendar", operation: "list_events", params: { timeMin: "{{today_start}}", timeMax: "{{today_end}}" } },
        { connector: "gmail", operation: "search_emails", params: { q: "is:unread", maxResults: "5" } },
        { connector: "ai", operation: "generate", params: { prompt: "Create a concise prioritized morning game plan." } },
        { connector: "gmail", operation: "send_email", params: { to: "{{user_email}}", subject: "Your Morning Brief", body: "{{ai_output}}" } },
      ],
    },
  },
  {
    id: "builtin-draft-replies",
    prompt: "Draft threaded replies to my latest 3 unread emails",
    mode: "task",
    tags: "draft reply threaded unread email",
    blueprint: {
      mode: "task",
      title: "Draft replies to unread emails",
      description: "Read full bodies of recent unread emails and save threaded AI draft replies.",
      trigger: { type: "manual" },
      actions: [
        { connector: "gmail", operation: "search_emails", params: { q: "is:unread -from:noreply -from:no-reply", maxResults: "5" } },
        { connector: "gmail", operation: "get_email", params: { messageId: "{{from_search}}" } },
        { connector: "ai", operation: "generate_reply", params: { email: "{{email}}" } },
        { connector: "gmail", operation: "create_draft", params: { to: "{{email.from}}", subject: "Re: {{email.subject}}", body: "{{ai_reply}}" } },
      ],
    },
  },
];

export async function getFewShotExamples(
  query: string,
  limit: number = 2
): Promise<FewShotExample[]> {
  let pool: FewShotExample[] = [...BUILTIN_EXAMPLES];

  if (process.env.DATABASE_URL) {
    try {
      const rows = await prisma.promptExample.findMany({
        where: { approved: true },
        orderBy: [{ usedCount: "desc" }, { updatedAt: "desc" }],
        take: 40,
      });

      const dbExamples: FewShotExample[] = [];
      for (const row of rows) {
        try {
          const parsed = JSON.parse(row.blueprint) as Blueprint;
          if (parsed && Array.isArray(parsed.actions)) {
            dbExamples.push({
              id: row.id,
              prompt: row.prompt,
              mode: row.mode === "automation" ? "automation" : "task",
              blueprint: parsed,
              tags: row.tags,
            });
          }
        } catch {
          // skip malformed row
        }
      }

      if (dbExamples.length > 0) {
        pool = [...dbExamples, ...BUILTIN_EXAMPLES];
      }
    } catch (err) {
      console.warn("[learning] Falling back to built-in examples:", err);
    }
  }

  const ranked = pool
    .map((ex) => ({
      ex,
      score: scorePromptSimilarity(query, ex.prompt, ex.tags),
    }))
    .filter((entry) => entry.score >= 0.22)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  // Increment usage count asynchronously for DB-backed winners
  const dbIds = ranked
    .map((r) => r.ex.id)
    .filter((id) => !id.startsWith("builtin-"));
  if (dbIds.length > 0 && process.env.DATABASE_URL) {
    prisma.promptExample
      .updateMany({
        where: { id: { in: dbIds } },
        data: { usedCount: { increment: 1 } },
      })
      .catch(() => {});
  }

  return ranked.map((r) => r.ex);
}

export function formatFewShotBlock(examples: FewShotExample[]): string {
  if (examples.length === 0) return "";
  const formatted = examples.map(
    (ex, idx) =>
      `Example ${idx + 1} (${ex.mode}):\nUser: "${ex.prompt}"\nBlueprint: ${JSON.stringify(ex.blueprint)}`
  );
  return [
    "## Verified Winning Examples (from past testers — follow these patterns when relevant)",
    ...formatted,
  ].join("\n\n");
}

export interface FeedbackGuidanceItem {
  id: string;
  area: string;
  rating: string | null;
  note: string;
}

/**
 * Retrieve recent sanitized tester feedback notes from Postgres so the AI
 * directly learns from real user feedback on future responses.
 * Prioritizes the current user's own notes, then recent global tester notes.
 */
export async function getRecentFeedbackGuidance(
  userId?: string,
  limit: number = 5
): Promise<FeedbackGuidanceItem[]> {
  if (!process.env.DATABASE_URL) return [];

  try {
    const [personalRows, globalRows] = await Promise.all([
      userId
        ? prisma.feedback.findMany({
            where: {
              userId,
              kind: "user_feedback",
              note: { not: "" },
            },
            orderBy: { createdAt: "desc" },
            take: limit,
            select: { id: true, title: true, rating: true, note: true },
          })
        : Promise.resolve([]),
      prisma.feedback.findMany({
        where: {
          kind: "user_feedback",
          note: { not: "" },
          ...(userId ? { userId: { not: userId } } : {}),
        },
        orderBy: { createdAt: "desc" },
        take: limit,
        select: { id: true, title: true, rating: true, note: true },
      }),
    ]);

    const seen = new Set<string>();
    const combined: FeedbackGuidanceItem[] = [];
    for (const row of [...personalRows, ...globalRows]) {
      const cleanNote = sanitizePromptText(row.note).slice(0, 220);
      if (!cleanNote) continue;
      const dedupKey = cleanNote.toLowerCase();
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);
      combined.push({
        id: row.id,
        area: row.title || "General",
        rating: row.rating,
        note: cleanNote,
      });
      if (combined.length >= limit) break;
    }

    return combined;
  } catch (err) {
    console.warn("[learning] Could not load feedback guidance:", err);
    return [];
  }
}

export function formatFeedbackGuidanceBlock(items: FeedbackGuidanceItem[]): string {
  if (!items || items.length === 0) return "";
  const lines = items.map((item) => {
    const tag = item.rating === "up" ? "Keep doing" : "Improve";
    return `- [${item.area} · ${tag}] ${item.note}`;
  });
  return [
    "## Past Tester Feedback (apply these lessons to improve your response)",
    ...lines,
  ].join("\n");
}
