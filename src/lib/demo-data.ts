/**
 * Client-Side Demo Sandbox Data
 * ─────────────────────────────
 * Lets new visitors & testers try BrainDump immediately with zero Google login,
 * zero OAuth warning screen, and zero backend/API calls.
 */

import type { TriageActionType, TriageItem } from "@/app/api/triage/route";
import type { AdvisorResponse } from "@/app/api/ask/route";
import type { UserPreferences } from "./preferences";
import type { ExecutionMode } from "./prompts/blueprint";
import type { TraceStep } from "./connectors/trace";

const now = Date.now();
const minsAgo = (m: number) => new Date(now - m * 60_000).toISOString();

export const DEMO_INBOX_ITEMS: TriageItem[] = [
  {
    id: "demo-1",
    threadId: "demo-t-1",
    from: "Sarah Chen <sarah@northstar.co>",
    subject: "Quick question about Friday's launch",
    date: minsAgo(18),
    snippet: "Hey, can you confirm the final copy is ready before Thursday noon?",
    body: "Hey,\n\nCan you confirm the final landing page copy is ready before Thursday noon? Marketing wants to schedule the announcement post and share the link with two early buyers.\n\nThanks,\nSarah",
    category: "client",
    priority: "high",
    summary: [
      "Asks to confirm final launch copy before Thursday noon.",
      "Marketing plans to share the link with two early buyers.",
    ],
    question: "Want me to draft a quick confirmation reply or pull out the deadline?",
    suggestedActions: [
      { id: "reply", label: "Draft reply", type: "draft_reply" },
      { id: "tasks", label: "Action items", type: "extract_tasks" },
      { id: "star", label: "Star", type: "star" },
    ],
  },
  {
    id: "demo-2",
    threadId: "demo-t-2",
    from: "Acme Design <billing@acmedesign.io>",
    subject: "Invoice #1042 — $1,250 USD due Jan 12",
    date: minsAgo(64),
    snippet: "Please find attached Invoice #1042 for December brand assets...",
    body: "Hi there,\n\nPlease find Invoice #1042 for December brand assets.\nAmount due: $1,250 USD\nDue date: Jan 12, 2027\nPayment method: Wire transfer (ref INV-1042).\n\nThanks,\nAcme Design",
    category: "invoice",
    priority: "medium",
    summary: [
      "Invoice #1042 from Acme Design for $1,250 USD.",
      "Payment due Jan 12 via wire transfer (ref INV-1042).",
    ],
    question: "Log this $1,250 invoice to a Sheet or label it Finance?",
    suggestedActions: [
      { id: "sheet", label: "Log to Sheet", type: "log_sheet" },
      { id: "label", label: "Label Finance", type: "label", instruction: "Finance" },
      { id: "arch", label: "Archive", type: "archive" },
    ],
  },
  {
    id: "demo-3",
    threadId: "demo-t-3",
    from: "Priya Nair <priya@partnerhq.com>",
    subject: "Q1 roadmap sync — Tue 2pm or Wed 11am?",
    date: minsAgo(140),
    snippet: "Would love to walk through our Q1 rollout timeline and pricing tiers...",
    body: "Hi,\n\nWould love to walk through our Q1 rollout timeline and pricing tiers for the team plan (12 seats). Do Tue 2pm or Wed 11am work for a 30-minute call?\n\nBest,\nPriya",
    category: "meeting",
    priority: "medium",
    summary: [
      "Team plan inquiry (12 seats) asking for a 30-minute pricing & rollout call.",
      "Proposed times: Tuesday 2:00 PM or Wednesday 11:00 AM.",
    ],
    question: "Add Tue 2pm to Calendar or draft a reply confirming a slot?",
    suggestedActions: [
      { id: "cal", label: "Add to Calendar", type: "create_event" },
      { id: "reply", label: "Draft reply", type: "draft_reply" },
      { id: "star", label: "Star", type: "star" },
    ],
  },
  {
    id: "demo-4",
    threadId: "demo-t-4",
    from: "AI Dispatch <digest@aidispatch.news>",
    subject: "AI Dispatch #48: Smaller models, faster inbox agents",
    date: minsAgo(230),
    snippet: "This week: why focused single-loop AI products beat bloated suites...",
    body: "AI Dispatch #48\n\n1. Focused single-loop AI tools are outperforming broad horizontal assistants on retention.\n2. Small flash models cut triage latency under 1.5s for typical inbox batches.\n3. Users trust human-in-the-loop drafts + Undo far more than fully autonomous sending.\n\nUnsubscribe anytime.",
    category: "newsletter",
    priority: "low",
    summary: [
      "Focused single-loop AI apps retain users better than broad suites.",
      "Fast flash models keep inbox triage under 1.5 seconds per batch.",
      "Drafts + Undo earn far more trust than unreviewed auto-sending.",
    ],
    question: "Interested in these takeaways, or should I archive or trash it?",
    suggestedActions: [
      { id: "arch", label: "Archive", type: "archive" },
      { id: "label", label: "Label Newsletters", type: "label", instruction: "Newsletters" },
      { id: "read", label: "Mark read", type: "mark_read" },
    ],
  },
  {
    id: "demo-5",
    threadId: "demo-t-5",
    from: "Ops Alerts <alerts@status-demo.io>",
    subject: "URGENT: Checkout latency spikes on mobile",
    date: minsAgo(12),
    snippet: "p95 checkout latency exceeded 4.2s across mobile web traffic...",
    body: "ALERT: Mobile checkout p95 latency rose from 650ms to 4.2s starting 10 minutes ago.\nImpact: ~18% of mobile payment attempts timing out.\nSuggested next step: check the payment webhook queue and roll back today's config change.",
    category: "urgent",
    priority: "high",
    summary: [
      "Mobile checkout p95 latency spiked to 4.2s (up from 650ms).",
      "~18% of mobile payment attempts are timing out — check webhook queue.",
    ],
    question: "Star this alert and pull out the immediate action steps?",
    suggestedActions: [
      { id: "star", label: "Star", type: "star" },
      { id: "tasks", label: "Action items", type: "extract_tasks" },
      { id: "arch", label: "Archive", type: "archive" },
    ],
  },
  {
    id: "demo-6",
    threadId: "demo-t-6",
    from: "Jordan Lee <jordan@coldreach-demo.com>",
    subject: "Quick idea to 10x your outbound emails",
    date: minsAgo(310),
    snippet: "Hey! Not sure if you're the right person, wanted to share a lead list...",
    body: "Hey!\n\nNot sure if you're the right person, wanted to share a cold lead list we scraped for Q1 outreach. Got 15 minutes this week?\n\nBest,\nJordan",
    category: "outreach",
    priority: "low",
    summary: [
      "Cold sales pitch offering a scraped Q1 lead list.",
      "No prior relationship or specific context mentioned.",
    ],
    question: "Looks like cold outreach — move it to Trash or archive?",
    suggestedActions: [
      { id: "trash", label: "Trash", type: "trash" },
      { id: "arch", label: "Archive", type: "archive" },
      { id: "read", label: "Mark read", type: "mark_read" },
    ],
  },
];

export function runDemoInboxAction(
  email: TriageItem,
  actionType: TriageActionType | "custom",
  instruction = "",
  preferences?: Partial<UserPreferences>
) {
  let resolved: TriageActionType = actionType === "custom" ? "deep_summary" : actionType;
  const cmd = instruction.trim().toLowerCase();

  if (actionType === "custom") {
    if (/trash|delete|remove|bin/.test(cmd)) resolved = "trash";
    else if (/untrash|restore/.test(cmd)) resolved = "untrash";
    else if (/archive/.test(cmd)) resolved = "archive";
    else if (/unread/.test(cmd)) resolved = "mark_unread";
    else if (/read/.test(cmd)) resolved = "mark_read";
    else if (/unstar/.test(cmd)) resolved = "unstar";
    else if (/star/.test(cmd)) resolved = "star";
    else if (/label|tag/.test(cmd)) resolved = "label";
    else if (/forward|fwd/.test(cmd)) resolved = "forward";
    else if (/task|todo|action item/.test(cmd)) resolved = "extract_tasks";
    else if (/translate|hindi|spanish|french/.test(cmd)) resolved = "translate";
    else if (/calendar|event|schedule|meet/.test(cmd)) resolved = "create_event";
    else if (/sheet|invoice|log|track/.test(cmd)) resolved = "log_sheet";
    else if (/reply|draft/.test(cmd)) resolved = "draft_reply";
    else resolved = "deep_summary";
  }

  const signOff = preferences?.signOff ? `\n\n${preferences.signOff}` : "\n\nBest";

  switch (resolved) {
    case "skip":
      return { ok: true, actionType: "skip" as const, headline: "Kept unread for later" };
    case "archive":
      return { ok: true, actionType: "archive" as const, headline: "Archived (demo)" };
    case "unarchive":
      return { ok: true, actionType: "unarchive" as const, headline: "Restored to Inbox (demo)" };
    case "trash":
      return {
        ok: true,
        actionType: "trash" as const,
        headline: "Moved to Trash (demo — recoverable for 30 days)",
      };
    case "untrash":
      return { ok: true, actionType: "untrash" as const, headline: "Restored from Trash (demo)" };
    case "mark_read":
      return { ok: true, actionType: "mark_read" as const, headline: "Marked as read (demo)" };
    case "mark_unread":
      return { ok: true, actionType: "mark_unread" as const, headline: "Marked as unread (demo)" };
    case "star":
      return { ok: true, actionType: "star" as const, headline: "Starred (demo)" };
    case "unstar":
      return { ok: true, actionType: "unstar" as const, headline: "Star removed (demo)" };
    case "label": {
      const label =
        instruction.replace(/^(label|tag)\s*(this|as|it)?\s*/i, "").trim() ||
        (email.category === "invoice"
          ? "Finance"
          : email.category === "newsletter"
          ? "Newsletters"
          : "Priority");
      return {
        ok: true,
        actionType: "label" as const,
        headline: `Labeled "${label}" (demo)`,
        meta: { label },
      };
    }
    case "forward": {
      const match = instruction.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
      const to = match?.[0] || "teammate@company.com";
      return {
        ok: true,
        actionType: "forward" as const,
        headline: `Forwarded to ${to} (demo)`,
        meta: { to },
      };
    }
    case "extract_tasks":
      return {
        ok: true,
        actionType: "extract_tasks" as const,
        headline: "Found 2 action items (demo)",
        meta: {
          tasks: [
            {
              task:
                email.category === "urgent"
                  ? "Inspect payment webhook queue"
                  : `Follow up on "${email.subject}"`,
              owner: "You",
              due: email.priority === "high" ? "Today" : "This week",
            },
            {
              task:
                email.category === "urgent"
                  ? "Confirm rollback status with ops"
                  : "Send short confirmation reply",
              owner: "You",
              due: email.priority === "high" ? "Next 30 mins" : "Thursday",
            },
          ],
        },
      };
    case "translate": {
      const lang = /hindi/i.test(cmd)
        ? "Hindi"
        : /spanish/i.test(cmd)
        ? "Spanish"
        : /french/i.test(cmd)
        ? "French"
        : "your requested language";
      return {
        ok: true,
        actionType: "translate" as const,
        headline: `Translated to ${lang} (demo)`,
        detail: `[Demo translation into ${lang}] ${email.summary.join(" ")}`,
      };
    }
    case "draft_reply":
      return {
        ok: true,
        actionType: "draft_reply" as const,
        headline: "Threaded draft saved (demo)",
        detail: `Hi,\n\nThanks for reaching out about "${email.subject}".${
          instruction ? ` ${instruction.trim()}.` : " I've reviewed this and will follow up with exact details shortly."
        }${signOff}`,
        meta: { to: email.from, subject: `Re: ${email.subject}` },
      };
    case "create_event":
      return {
        ok: true,
        actionType: "create_event" as const,
        headline: `Added to Calendar (demo): ${email.subject.slice(0, 42)}`,
        detail: `Tue 2:00 PM – 2:30 PM (${preferences?.timezone || "UTC"})`,
      };
    case "log_sheet":
      return {
        ok: true,
        actionType: "log_sheet" as const,
        headline: 'Logged to Sheet (demo): "BrainDump Tracker"',
        detail: `From: ${email.from.split("<")[0].trim()} · Subject: ${email.subject}`,
      };
    case "deep_summary":
    default:
      return {
        ok: true,
        actionType: "deep_summary" as const,
        headline: "Breakdown (demo)",
        detail: email.summary.map((s) => `• ${s}`).join("\n"),
      };
  }
}

export function runDemoAdvisor(
  question: string,
  preferences?: Partial<UserPreferences>
): AdvisorResponse {
  const q = question.toLowerCase();
  if (/slack|whatsapp|discord|sms|notion|hubspot|salesforce|drive|pdf|stripe/.test(q)) {
    return {
      support: "no",
      headline: "Not supported yet",
      explanation:
        "BrainDump currently connects to Gmail, Google Calendar, Google Sheets, and Gemini AI. When signed in, unsupported asks are logged so we know what to add next.",
      suggestions: [
        {
          label: "Log to Sheets instead",
          prompt: "Extract key details from my 5 latest unread emails and log them into a Google Sheet",
          mode: "task",
        },
        {
          label: "Email a summary instead",
          prompt: "Every morning at 8am, email me a prioritized summary of my unread emails",
          mode: "automation",
        },
      ],
    };
  }
  if (/calendar|meeting|free slot|schedule|call|interview/.test(q)) {
    return {
      support: "yes",
      headline: "Yes, I can manage Calendar and find open slots",
      explanation:
        "I can list events, find free meeting windows, create or update events, and draft replies suggesting real open times.",
      suggestions: [
        {
          label: "Find free slots tomorrow",
          prompt: "Check my Google Calendar for tomorrow between 9am and 6pm and list all open 30-minute meeting slots",
          mode: "task",
        },
        {
          label: "Daily morning briefing",
          prompt: "Every morning at 8am, combine today's Calendar events and my unread emails into a short summary and email it to me",
          mode: "automation",
        },
      ],
    };
  }
  if (/sheet|invoice|receipt|lead|track/.test(q)) {
    return {
      support: "yes",
      headline: "Yes, I can extract data and log it to Sheets",
      explanation:
        "I can pull structured fields (vendor, amount, due date, company, ask) from emails and write them cleanly into a Google Sheet.",
      suggestions: [
        {
          label: "Log invoices to Sheet",
          prompt: "Find any invoice or receipt in my last 5 emails and log vendor, amount, and due date into a new Google Sheet",
          mode: "task",
        },
        {
          label: "Qualify leads to Sheet",
          prompt: "Check my 5 latest unread emails, classify buyer inquiries, and log lead details into a Google Sheet",
          mode: "task",
        },
      ],
    };
  }
  if (/clean|trash|delete|inbox|label|spam|newsletter/.test(q)) {
    return {
      support: "yes",
      headline: "Yes, with safe Trash and Undo",
      explanation:
        "I can classify unread emails, create and apply Gmail labels automatically, archive noise, or move clutter to recoverable 30-day Gmail Trash — never permanent deletion.",
      suggestions: [
        {
          label: "Auto-label unread inbox",
          prompt: "Classify my 5 latest unread emails with AI and apply matching Gmail labels, creating any missing labels automatically",
          mode: "task",
        },
        {
          label: "Trash promo clutter",
          prompt: "Find up to 5 unread promotional or newsletter emails and move them to Gmail Trash",
          mode: "task",
        },
      ],
    };
  }

  const isSales =
    preferences?.usageMode === "work" &&
    /sales|lead|pipeline|deal/.test((preferences.workFocus || "").toLowerCase());

  return {
    support: "yes",
    headline: isSales
      ? "I can run your Gmail sales inbox workflow"
      : "Here's what I can do for you",
    explanation:
      "Everything connects to Gmail, Calendar, Sheets, and Gemini AI — with Dry Run previews and Undo on inbox actions.",
    capabilities: [
      "Summarize, classify, label, star, archive, forward, or trash emails (recoverable for 30 days).",
      "Draft threaded replies in your preferred tone and pull out action items with deadlines.",
      "List Calendar events, find free meeting slots, and create or update events.",
      "Extract structured data from emails and log rows into Google Sheets.",
      "Schedule recurring automations with Pause/Resume.",
    ],
    suggestions: [
      {
        label: "Auto-label unread inbox",
        prompt: "Classify my 5 latest unread emails and apply matching Gmail labels",
        mode: "task",
      },
      {
        label: "Find free slots tomorrow",
        prompt: "List all open 30-minute slots on my Calendar tomorrow between 9am and 6pm",
        mode: "task",
      },
    ],
  };
}

export function buildDemoAutomation(input: string, preferredMode?: ExecutionMode) {
  const lower = input.toLowerCase();
  const isCron =
    preferredMode === "automation" ||
    /every\s+(morning|day|week|monday|friday|hour)|daily|weekly|scheduled/.test(lower);
  const mode: ExecutionMode = isCron ? "automation" : "task";
  const shortTitle = input.length > 48 ? `${input.slice(0, 48)}…` : input;

  return {
    id: `demo-auto-${Date.now()}`,
    mode,
    schedule: isCron ? "0 8 * * *" : null,
    scheduleLabel: isCron ? "Every morning at 8:00 AM" : null,
    nextRunAt: isCron ? new Date(Date.now() + 18 * 3600_000).toISOString() : null,
    title: shortTitle,
    description: `Demo preview generated for: "${input.slice(0, 120)}"`,
    blueprint: {
      mode,
      title: shortTitle,
      description: input.slice(0, 120),
      trigger: isCron
        ? { type: "cron", schedule: "0 8 * * *", humanReadable: "Every morning at 8:00 AM" }
        : { type: "manual" },
      actions: [
        { connector: "gmail", operation: "search_emails", params: { query: "is:unread" } },
        { connector: "gmail", operation: "get_email", params: {} },
        { connector: "ai", operation: /label|classify/.test(lower) ? "classify_email" : "summarize", params: {} },
        {
          connector: /sheet|invoice|lead/.test(lower)
            ? "google_sheets"
            : /calendar|slot|meet/.test(lower)
            ? "google_calendar"
            : "gmail",
          operation: /sheet|invoice|lead/.test(lower)
            ? "append_row"
            : /calendar|slot|meet/.test(lower)
            ? "find_free_slots"
            : /trash|delete/.test(lower)
            ? "trash_email"
            : /label|classify/.test(lower)
            ? "label_email"
            : "create_draft",
          params: {},
        },
      ],
      inputs: [],
    },
    code: "// Demo mode: sign in with Google to generate and run live Workspace code.",
  };
}

export function runDemoAutomationResult(mode: ExecutionMode) {
  const trace: TraceStep[] = [
    {
      id: 1,
      connector: "gmail",
      operation: "searchEmails",
      label: "Search Emails",
      status: "success",
      durationMs: 140,
      detail: '3 matches for "is:unread"',
    },
    {
      id: 2,
      connector: "gmail",
      operation: "getEmail",
      label: "Read Email Body",
      status: "success",
      durationMs: 190,
      detail: "Loaded 3 full messages (demo data)",
    },
    {
      id: 3,
      connector: "ai",
      operation: "summarize",
      label: "Summarize with AI",
      status: "success",
      durationMs: 280,
      detail: "Generated structured triage preview",
    },
  ];

  return {
    success: true,
    dryRun: true,
    durationMs: 610,
    trace,
    message:
      mode === "automation"
        ? "Demo preview completed. Sign in with Google to run this on your real inbox or schedule it."
        : "Demo preview completed. Sign in with Google to execute this task on your real account.",
    data: {
      items: [
        {
          subject: "Quick question about Friday's launch",
          category: "Client",
          priority: "high",
          action: "Draft reply ready",
        },
        {
          subject: "Invoice #1042 — $1,250 USD due Jan 12",
          category: "Finance",
          priority: "medium",
          action: "Ready to log to Sheet",
        },
        {
          subject: "Q1 roadmap sync — Tue 2pm or Wed 11am?",
          category: "Meeting",
          priority: "medium",
          action: "Open Calendar slots matched",
        },
      ],
    },
  };
}

export const DEMO_INITIAL_SAVED = [
  {
    ...buildDemoAutomation(
      "Every morning at 8am, summarize my unread emails and flag urgent replies",
      "automation"
    ),
    id: "demo-saved-1",
    title: "Morning Unread Briefing",
    description: "Summarizes unread emails and highlights urgent replies every morning.",
    status: "active" as const,
    lastRunAt: new Date(Date.now() - 4 * 3600_000).toISOString(),
    runCount: 5,
    updatedAt: new Date(Date.now() - 4 * 3600_000).toISOString(),
  },
  {
    ...buildDemoAutomation(
      "Extract invoices from my last 5 emails and log them to Google Sheets",
      "task"
    ),
    id: "demo-saved-2",
    title: "Invoice Sheet Extractor",
    description: "Finds recent invoices and extracts vendor, amount, and due date into Sheets.",
    status: "tested" as const,
    lastRunAt: new Date(Date.now() - 26 * 3600_000).toISOString(),
    runCount: 2,
    updatedAt: new Date(Date.now() - 26 * 3600_000).toISOString(),
  },
];
