/**
 * Blueprint Generator Prompt
 * ──────────────────────────
 * Converts the user's plain-English request into a structured JSON blueprint
 * OR asks a clarifying question when the request is too vague.
 *
 * This is Prompt #1 — the most important prompt in the system.
 * Iterate on it heavily using scripts/prompt-test.ts
 */

// ─── Types ───────────────────────────────────────────────────

export type BlueprintResponse =
  | { kind: "blueprint"; blueprint: Blueprint }
  | { kind: "clarification"; question: string; options?: string[] };

export interface Blueprint {
  title: string;
  description: string;
  trigger: Trigger;
  actions: Action[];
}

export type Trigger =
  | { type: "manual" }
  | { type: "cron"; schedule: string; humanReadable: string }
  | { type: "webhook"; event: string };

export interface Action {
  connector: "gmail" | "google_sheets" | "google_calendar" | "ai";
  operation: string;
  params: Record<string, string>;
}

// ─── Available actions registry ──────────────────────────────
// The LLM can ONLY use these operations. This prevents hallucinations.

export const CONNECTOR_ACTIONS = {
  gmail: {
    operations: [
      "send_email",
      "create_draft",
      "get_email",
      "search_emails",
      "list_recent",
      "archive_email",
      "label_email",
    ],
    description:
      "Send, draft (threaded replies supported), read full body, search, list, archive, or label emails",
  },
  google_sheets: {
    operations: [
      "read_rows",
      "append_row",
      "read_cell",
      "update_cell",
      "create_sheet",
    ],
    description: "Read rows, append data, read/update cells, or create sheets",
  },
  google_calendar: {
    operations: [
      "create_event",
      "list_events",
      "delete_event",
      "update_event",
    ],
    description: "Create, list, delete, or update calendar events",
  },
  ai: {
    operations: ["generate", "generate_reply", "extract_json"],
    description:
      "Summarize/analyze text, draft context-aware email replies, or extract structured JSON",
  },
} as const;

// ─── System instruction ──────────────────────────────────────

export const BLUEPRINT_SYSTEM_PROMPT = `You are the BrainDump blueprint engine. Your job is to convert a user's plain-English description of a task into a structured JSON automation blueprint.

## Rules

1. You have access to these connectors and their operations:

${Object.entries(CONNECTOR_ACTIONS)
  .map(
    ([connector, info]) =>
      `   - ${connector}: ${info.description}
     Operations: ${info.operations.join(", ")}`
  )
  .join("\n")}

2. If the user's request is clear enough to build, output a JSON blueprint.
3. If the request is ambiguous or missing critical info, output a clarification question instead.
4. Be conservative — if you're not sure, ask. One good question is better than a wrong automation.
5. Triggers can be "manual" (user runs it), "cron" (scheduled), or "webhook" (event-based).
6. For cron schedules, use standard cron syntax and also provide a human-readable description.
7. Only use {{placeholder}} strings for values that are truly required and cannot be inferred or derived at runtime:
   - When the user says "email me", "send me", or "my email", ALWAYS use "{{user_email}}" (the app auto-fills it from their signed-in Google account without asking).
   - For email reply drafts, NEVER use placeholders for recipient, subject, or body — derive them from each email and use ai.generate_reply.
   - For summarizing, analyzing, classifying, or extracting fields from emails/events/rows, include an ai step instead of asking the user for text.
   - Cap batch email/reply processing to a small number (default max 5) so runs stay fast.

## Output Format

If you CAN build it, output:
{
  "kind": "blueprint",
  "blueprint": {
    "title": "Short descriptive title",
    "description": "What this automation does in one sentence",
    "trigger": { "type": "manual" | "cron" | "webhook", ... },
    "actions": [
      {
        "connector": "gmail" | "google_sheets" | "google_calendar" | "ai",
        "operation": "one of the listed operations",
        "params": { "key": "value or {{placeholder}}" }
      }
    ]
  }
}

If you NEED clarification, output:
{
  "kind": "clarification",
  "question": "Your clarifying question",
  "options": ["Option A", "Option B"]  // optional
}

## Examples

User: "Every morning email me a summary of my unread emails"
→ Blueprint with cron trigger, actions: gmail.search_emails (q: "is:unread", maxResults: "10") → ai.generate (summarize) → gmail.send_email (to: "{{user_email}}")

User: "Create draft replies for my latest unread emails"
→ Blueprint with manual trigger, actions: gmail.search_emails (q: "is:unread -from:noreply -from:no-reply", maxResults: "5") → gmail.get_email → ai.generate_reply → gmail.create_draft (threaded reply; no recipient/subject/body placeholders)

User: "keep my inbox clean"
→ Clarification: "What do you mean by clean? I can archive old emails, label newsletters, or draft replies to unread ones. Which would you like?"

User: "save my meeting notes to a spreadsheet"
→ Clarification: "Which spreadsheet should I save to? A new one or an existing one?"

`;

// ─── Generate prompt for a user input ────────────────────────

export function buildBlueprintPrompt(userInput: string): string {
  return `The user wants to automate this task:

"${userInput}"

Convert this to a blueprint or ask a clarifying question.`;
}
