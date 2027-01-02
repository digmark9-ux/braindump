/**
 * Execution Trace Collector
 * ─────────────────────────
 * Records real connector method calls during an automation run (both dry-run
 * and live) so the UI can animate a genuine step-by-step execution trace with
 * actual durations and summaries.
 */

export interface TraceStep {
  id: number;
  connector:
    | "gmail"
    | "google_sheets"
    | "google_calendar"
    | "outlook_mail"
    | "outlook_calendar"
    | "excel"
    | "ai";
  operation: string;
  label: string;
  status: "success" | "error";
  durationMs: number;
  detail?: string;
}

const MAX_TRACE_STEPS = 40;

const OP_LABELS: Record<string, string> = {
  "gmail.sendEmail": "Send Email",
  "gmail.createDraft": "Create Draft Reply",
  "gmail.getEmail": "Read Email Body",
  "gmail.searchEmails": "Search Emails",
  "gmail.listRecent": "List Recent Emails",
  "gmail.archiveEmail": "Archive Email",
  "gmail.unarchiveEmail": "Restore Email to Inbox",
  "gmail.trashEmail": "Move Email to Trash",
  "gmail.untrashEmail": "Restore Email from Trash",
  "gmail.markRead": "Mark Email Read",
  "gmail.markUnread": "Mark Email Unread",
  "gmail.starEmail": "Star Email",
  "gmail.unstarEmail": "Unstar Email",
  "gmail.labelEmail": "Label Email",
  "gmail.listLabels": "List Gmail Labels",
  "gmail.ensureLabel": "Find or Create Label",
  "gmail.forwardEmail": "Forward Email",
  "outlook_mail.sendEmail": "Send Outlook Email",
  "outlook_mail.createDraft": "Create Outlook Draft",
  "outlook_mail.getEmail": "Read Outlook Email",
  "outlook_mail.searchEmails": "Search Outlook Emails",
  "outlook_mail.listRecent": "List Recent Outlook Emails",
  "outlook_mail.archiveEmail": "Archive Outlook Email",
  "outlook_mail.unarchiveEmail": "Restore Outlook Email",
  "outlook_mail.trashEmail": "Move Outlook Email to Deleted",
  "outlook_mail.untrashEmail": "Restore Outlook Email",
  "outlook_mail.markRead": "Mark Outlook Email Read",
  "outlook_mail.markUnread": "Mark Outlook Email Unread",
  "outlook_mail.starEmail": "Flag Outlook Email",
  "outlook_mail.unstarEmail": "Clear Outlook Flag",
  "outlook_mail.labelEmail": "Categorize Outlook Email",
  "outlook_mail.listLabels": "List Outlook Categories",
  "outlook_mail.ensureLabel": "Find or Create Category",
  "outlook_mail.forwardEmail": "Forward Outlook Email",
  "google_sheets.readRows": "Read Sheet Rows",
  "google_sheets.appendRow": "Append Sheet Row",
  "google_sheets.readCell": "Read Sheet Cell",
  "google_sheets.updateCell": "Update Sheet Cell",
  "google_sheets.createSheet": "Create Spreadsheet",
  "google_sheets.listTabs": "List Sheet Tabs",
  "excel.readRows": "Read Excel Rows",
  "excel.appendRow": "Append Excel Row",
  "excel.readCell": "Read Excel Cell",
  "excel.updateCell": "Update Excel Cell",
  "excel.createSheet": "Create Excel Workbook",
  "excel.listTabs": "List Excel Worksheets",
  "google_calendar.createEvent": "Create Calendar Event",
  "google_calendar.listEvents": "List Calendar Events",
  "google_calendar.findFreeSlots": "Find Free Time Slots",
  "google_calendar.deleteEvent": "Delete Calendar Event",
  "google_calendar.updateEvent": "Update Calendar Event",
  "outlook_calendar.createEvent": "Create Outlook Event",
  "outlook_calendar.listEvents": "List Outlook Events",
  "outlook_calendar.findFreeSlots": "Find Outlook Free Slots",
  "outlook_calendar.deleteEvent": "Delete Outlook Event",
  "outlook_calendar.updateEvent": "Update Outlook Event",
  "ai.generate": "Generate with AI",
  "ai.generateReply": "Draft Reply with AI",
  "ai.extractJSON": "Extract JSON with AI",
  "ai.summarize": "Summarize with AI",
  "ai.classifyEmail": "Classify Email with AI",
  "ai.extractActionItems": "Extract Action Items",
  "ai.translate": "Translate with AI",
};

function summarizeDetail(rawKey: string, args: unknown[], result: unknown): string | undefined {
  const key = rawKey
    .replace(/^outlook_mail\./, "gmail.")
    .replace(/^outlook_calendar\./, "google_calendar.")
    .replace(/^excel\./, "google_sheets.");
  if (key === "gmail.searchEmails") {
    const count = Array.isArray(result) ? result.length : 0;
    const q = typeof args[0] === "string" ? args[0] : "";
    return `${count} match${count === 1 ? "" : "es"}${q ? ` for "${q.slice(0, 40)}"` : ""}`;
  }
  if (key === "gmail.listRecent") {
    const count = Array.isArray(result) ? result.length : 0;
    return `Fetched ${count} email${count === 1 ? "" : "s"}`;
  }
  if (key === "gmail.getEmail" && result && typeof result === "object") {
    const subject = (result as { subject?: string }).subject;
    return subject ? `"${subject.slice(0, 48)}"` : "Loaded full body";
  }
  if (key === "gmail.createDraft" || key === "gmail.sendEmail") {
    const to = typeof args[0] === "string" ? args[0] : "";
    const subject = typeof args[1] === "string" ? args[1] : "";
    return `To ${to.slice(0, 40)}${subject ? ` · "${subject.slice(0, 64)}"` : ""}`;
  }
  if (key === "gmail.forwardEmail") {
    const to = typeof args[1] === "string" ? args[1] : "";
    return to ? `Forwarded to ${to.slice(0, 40)}` : "Forwarded email";
  }
  if (key === "gmail.ensureLabel" && typeof args[0] === "string") {
    return `Label "${args[0].slice(0, 32)}"`;
  }
  if (key === "gmail.listLabels") {
    const count = Array.isArray(result) ? result.length : 0;
    return `${count} label${count === 1 ? "" : "s"}`;
  }
  if (key === "gmail.trashEmail") {
    return "Moved to Trash (recoverable)";
  }
  if (key === "google_calendar.listEvents") {
    const count = Array.isArray(result) ? result.length : 0;
    return `${count} event${count === 1 ? "" : "s"} found`;
  }
  if (key === "google_calendar.findFreeSlots") {
    const count = Array.isArray(result) ? result.length : 0;
    return `${count} open slot${count === 1 ? "" : "s"}`;
  }
  if (key === "google_calendar.createEvent" && args[0] && typeof args[0] === "object") {
    const summary = (args[0] as { summary?: string }).summary;
    return summary ? `"${summary.slice(0, 48)}"` : "Created event";
  }
  if (key === "google_sheets.createSheet") {
    return typeof args[0] === "string" ? `"${args[0].slice(0, 40)}"` : "Created sheet";
  }
  if (key === "google_sheets.readRows") {
    const rows = Array.isArray(result) ? result.length : 0;
    return `${rows} row${rows === 1 ? "" : "s"} read`;
  }
  if (key === "google_sheets.listTabs") {
    const count = Array.isArray(result) ? result.length : 0;
    return `${count} tab${count === 1 ? "" : "s"}`;
  }
  if (key === "ai.generateReply" && args[0] && typeof args[0] === "object") {
    const subject = (args[0] as { subject?: string }).subject;
    return subject ? `Replied to "${subject.slice(0, 42)}"` : "Drafted reply";
  }
  if (key === "ai.classifyEmail" && result && typeof result === "object") {
    const cat = (result as { category?: string }).category;
    const prio = (result as { priority?: string }).priority;
    return cat ? `${cat}${prio ? ` (${prio})` : ""}` : "Classified email";
  }
  if (key === "ai.extractActionItems") {
    const count = Array.isArray(result) ? result.length : 0;
    return `${count} action item${count === 1 ? "" : "s"}`;
  }
  if (key === "ai.translate" && typeof args[1] === "string") {
    return `Translated to ${args[1].slice(0, 24)}`;
  }
  if (key === "ai.summarize") {
    const len = typeof result === "string" ? result.length : 0;
    return `${len} chars summary`;
  }
  if (key === "ai.generate") {
    const len = typeof result === "string" ? result.length : 0;
    return `${len} chars generated`;
  }
  if (key === "ai.extractJSON") {
    return "Structured JSON extracted";
  }
  return undefined;
}

export class TraceCollector {
  private steps: TraceStep[] = [];
  private nextId = 1;

  wrap<T extends object>(
    connector: TraceStep["connector"],
    helpers: T
  ): T {
    const collector = this;
    const wrapped: Record<string, unknown> = {};

    for (const [opName, fn] of Object.entries(helpers)) {
      if (typeof fn !== "function") {
        wrapped[opName] = fn;
        continue;
      }

      wrapped[opName] = async (...args: unknown[]) => {
        const key = `${connector}.${opName}`;
        const label = OP_LABELS[key] ?? opName;
        const start = Date.now();
        try {
          const result = await (fn as (...a: unknown[]) => Promise<unknown>)(...args);
          if (collector.steps.length < MAX_TRACE_STEPS) {
            collector.steps.push({
              id: collector.nextId++,
              connector,
              operation: opName,
              label,
              status: "success",
              durationMs: Date.now() - start,
              detail: summarizeDetail(key, args, result),
            });
          }
          return result;
        } catch (err) {
          if (collector.steps.length < MAX_TRACE_STEPS) {
            const msg = err instanceof Error ? err.message : String(err);
            collector.steps.push({
              id: collector.nextId++,
              connector,
              operation: opName,
              label,
              status: "error",
              durationMs: Date.now() - start,
              detail: msg.slice(0, 120),
            });
          }
          throw err;
        }
      };
    }

    return wrapped as T;
  }

  getSteps(): TraceStep[] {
    return this.steps;
  }
}
