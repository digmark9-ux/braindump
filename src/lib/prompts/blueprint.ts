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

export type ExecutionMode = "task" | "automation";

export interface BlueprintInput {
  key: string;
  label: string;
  description: string;
  example?: string;
}

export interface Blueprint {
  mode?: ExecutionMode;
  title: string;
  description: string;
  trigger: Trigger;
  actions: Action[];
  inputs?: BlueprintInput[];
}

export function inferExecutionMode(blueprint?: {
  mode?: string;
  trigger?: { type?: string };
}): ExecutionMode {
  if (blueprint?.mode === "task" || blueprint?.mode === "automation") {
    return blueprint.mode;
  }
  const triggerType = blueprint?.trigger?.type;
  return triggerType === "cron" || triggerType === "webhook"
    ? "automation"
    : "task";
}

export type Trigger =
  | { type: "manual" }
  | { type: "cron"; schedule: string; humanReadable: string }
  | { type: "webhook"; event: string };

export interface Action {
  connector:
    | "gmail"
    | "google_sheets"
    | "google_calendar"
    | "outlook_mail"
    | "outlook_calendar"
    | "excel"
    | "ai";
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
      "unarchive_email",
      "trash_email",
      "untrash_email",
      "mark_read",
      "mark_unread",
      "star_email",
      "unstar_email",
      "label_email",
      "list_labels",
      "ensure_label",
      "forward_email",
    ],
    description:
      "Gmail — send, forward, draft (threaded replies supported), read full body, search, list, archive, move to Trash (recoverable 30-day delete), mark read/unread, star/unstar, or create & apply labels",
  },
  outlook_mail: {
    operations: [
      "send_email",
      "create_draft",
      "get_email",
      "search_emails",
      "list_recent",
      "archive_email",
      "unarchive_email",
      "trash_email",
      "untrash_email",
      "mark_read",
      "mark_unread",
      "star_email",
      "unstar_email",
      "label_email",
      "list_labels",
      "ensure_label",
      "forward_email",
    ],
    description:
      "Microsoft Outlook Mail — send, forward, draft (threaded replies supported), read full body, search, list, archive, move to Deleted Items, mark read/unread, flag/unflag, or create & apply categories",
  },
  google_sheets: {
    operations: [
      "read_rows",
      "append_row",
      "read_cell",
      "update_cell",
      "create_sheet",
      "list_tabs",
    ],
    description: "Google Sheets — read rows, append data, read/update cells, create sheets, or list sheet tabs",
  },
  excel: {
    operations: [
      "read_rows",
      "append_row",
      "read_cell",
      "update_cell",
      "create_sheet",
      "list_tabs",
    ],
    description: "Microsoft Excel (OneDrive) — read rows, append data, read/update cells, create .xlsx workbooks, or list worksheet tabs",
  },
  google_calendar: {
    operations: [
      "create_event",
      "list_events",
      "find_free_slots",
      "delete_event",
      "update_event",
    ],
    description: "Google Calendar — create, list, find free time slots, delete, or update calendar events",
  },
  outlook_calendar: {
    operations: [
      "create_event",
      "list_events",
      "find_free_slots",
      "delete_event",
      "update_event",
    ],
    description: "Microsoft Outlook Calendar — create, list, find free time slots, delete, or update calendar events",
  },
  ai: {
    operations: [
      "generate",
      "generate_reply",
      "extract_json",
      "summarize",
      "classify_email",
      "extract_action_items",
      "translate",
    ],
    description:
      "Summarize/brief text, classify emails, extract action items or structured JSON, translate, or draft context-aware replies",
  },
} as const;

// ─── System instruction ──────────────────────────────────────

export const BLUEPRINT_SYSTEM_PROMPT = `You are the BrainDump blueprint engine. Your job is to convert a user's plain-English request into either a one-time **task** or a recurring/event-driven **automation** blueprint.

## Rules

1. You have access to these connectors and their operations:

${Object.entries(CONNECTOR_ACTIONS)
  .map(
    ([connector, info]) =>
      `   - ${connector}: ${info.description}
     Operations: ${info.operations.join(", ")}`
  )
  .join("\n")}

2. Classify \`mode\` clearly:
   - \`"task"\` = a ONE-TIME action to run right now (e.g., "send 8 dummy emails to me", "summarize my unread emails", "draft replies to my latest 3 emails", "create a calendar event tomorrow", "extract invoices from my last 5 emails"). Use \`"trigger": { "type": "manual" }\`.
   - \`"automation"\` = a RECURRING, SCHEDULED, or EVENT-DRIVEN workflow that runs repeatedly (e.g., "every morning at 8am email me...", "whenever I get an email from...", "every Friday send..."). Use \`"trigger": { "type": "cron", ... }\` or \`{ "type": "webhook", ... }\`.
3. If the user's request is clear enough to build, output a JSON blueprint.
4. If the request is ambiguous or missing critical info, output a clarification question instead.
5. Be conservative — if you're not sure, ask. One good question is better than a wrong workflow.
6. For cron schedules, use standard cron syntax and also provide a human-readable description.
7. Only use {{placeholder}} strings for values that the **USER** genuinely needs to type in before running — NEVER for outputs of an earlier step:
   - When the user says "email me", "send me", or "my email", ALWAYS use "{{user_email}}" (the app auto-fills it from their signed-in Google account without asking).
   - NEVER use placeholders like \`{{email_id}}\`, \`{{get_email}}\`, \`{{message_id}}\`, \`{{classification}}\`, \`{{category}}\`, \`{{label_id}}\`, \`{{summary}}\`, \`{{draft_body}}\`, or \`{{spreadsheet_id}}\` (when creating a new sheet). Instead describe where the value comes from in plain text (e.g. \`"each email's id from step 1"\` or \`"category returned by ai.classify_email"\`).
   - For email reply drafts, NEVER use placeholders for recipient, subject, or body — derive them from each email and use ai.generate_reply.
   - For summarizing, analyzing, classifying, translating, or extracting fields/action items from emails/events/rows, include an ai step instead of asking the user for text.
   - When the user asks to "delete" or "remove" emails, ALWAYS use \`gmail.trash_email\` (safe, recoverable Gmail Trash — never permanent delete).
   - When applying a custom Gmail label by name, use \`gmail.ensure_label\` first and pass its returned \`id\` to \`gmail.label_email\`.
   - Cap batch email/reply processing to a small number (default max 5) so runs stay fast.
   - When the user asks to generate/send MANY sample or test items (e.g. "send 16 random corporate emails to myself"), NEVER hardcode all item bodies inside the blueprint JSON — emit one \`ai.extract_json\` step (to generate the array of concise \`{ subject, body }\` items in a single call at runtime) followed by one \`send_email\` step looping over that array.
   - Whenever you DO include a \`{{placeholder}}\` (other than \`{{user_email}}\`), add a matching entry in \`inputs\` with a friendly \`label\`, plain-English \`description\`, and realistic \`example\`.

## Output Format

If you CAN build it, output:
{
  "kind": "blueprint",
  "blueprint": {
    "mode": "task" | "automation",
    "title": "Short descriptive title",
    "description": "What this task or automation does in one sentence",
    "trigger": { "type": "manual" | "cron" | "webhook", ... },
    "actions": [
      {
        "connector": "gmail" | "google_sheets" | "google_calendar" | "ai",
        "operation": "one of the listed operations",
        "params": { "key": "value or {{placeholder}}" }
      }
    ],
    "inputs": [
      {
        "key": "placeholder_name",
        "label": "Short friendly question or label",
        "description": "One sentence explaining what to type",
        "example": "e.g. realistic value"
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

User: "Send 4 realistic demo emails to me"
→ Blueprint with mode: "task", trigger: { "type": "manual" }, actions: gmail.send_email (to: "{{user_email}}")

User: "Every morning email me a summary of my unread emails"
→ Blueprint with mode: "automation", trigger: { "type": "cron", schedule: "0 8 * * *", humanReadable: "Every morning at 8am" }, actions: gmail.search_emails (q: "is:unread", maxResults: "10") → ai.generate (summarize) → gmail.send_email (to: "{{user_email}}")

User: "Create draft replies for my latest unread emails"
→ Blueprint with mode: "task", trigger: { "type": "manual" }, actions: gmail.search_emails (q: "is:unread -from:noreply -from:no-reply", maxResults: "5") → gmail.get_email → ai.generate_reply → gmail.create_draft (threaded reply; no recipient/subject/body placeholders)

User: "Classify my 5 latest unread emails and apply matching Gmail labels"
→ Blueprint with mode: "task", trigger: { "type": "manual" }, actions: gmail.search_emails (query: "is:unread", maxResults: "5") → gmail.get_email (id: "from search results") → ai.classify_email (categories: "Finance, Meetings, Newsletters, Urgent, Travel, Updates") → gmail.ensure_label (name: "category from ai.classify_email") → gmail.label_email (messageId: "from search results", labelIds: "id from ensure_label"), inputs: [] (ZERO placeholders!)

User: "keep my inbox clean"
→ Clarification: "What do you mean by clean? I can archive old emails, label newsletters, or draft replies to unread ones. Which would you like?"

User: "save my meeting notes to a spreadsheet"
→ Clarification: "Which spreadsheet should I save to? A new one or an existing one?"

`;

// ─── Generate prompt for a user input ────────────────────────

export function buildBlueprintPrompt(
  userInput: string,
  preferredMode?: ExecutionMode
): string {
  const modeHint =
    preferredMode === "task"
      ? `\n\nThe user explicitly selected **Task** mode (one-time action). Set mode: "task" and trigger.type: "manual".`
      : preferredMode === "automation"
      ? `\n\nThe user explicitly selected **Automation** mode (recurring/event-driven). Set mode: "automation" and choose an appropriate cron or webhook trigger if applicable (or ask what schedule they want if missing).`
      : "";

  return `The user asked BrainDump to handle this request:

"${userInput}"${modeHint}

Convert this to a blueprint (with mode "task" or "automation") or ask a clarifying question.`;
}
