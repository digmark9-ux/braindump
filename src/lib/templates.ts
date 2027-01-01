export type TemplateCategory = "all" | "inbox" | "calendar" | "sheets" | "ai";

export type TemplateConnector = "gmail" | "google_sheets" | "google_calendar" | "ai";

export interface PromptTemplate {
  id: string;
  title: string;
  prompt: string;
  category: Exclude<TemplateCategory, "all">;
  connectors: TemplateConnector[];
  trigger: "manual" | "cron";
  highlight?: boolean;
}

export const TEMPLATE_CATEGORIES: Array<{ id: TemplateCategory; label: string }> = [
  { id: "all", label: "All" },
  { id: "inbox", label: "Inbox" },
  { id: "calendar", label: "Calendar" },
  { id: "sheets", label: "Sheets" },
  { id: "ai", label: "AI Workflows" },
];

export const PROMPT_TEMPLATES: PromptTemplate[] = [
  // ─── Inbox ───────────────────────────────────────────────────
  {
    id: "seed-demo-inbox",
    title: "Seed Diverse Demo Inbox (8 Emails)",
    prompt:
      "Send 8 diverse, realistic dummy emails to me with full multi-line bodies: (1) a client question from Sarah Chen asking if Friday's launch copy is ready before Thursday noon, (2) Invoice #1042 from Acme Design for $1,250 USD due Jan 12 with wire details, (3) an urgent escalation about checkout latency spikes affecting mobile users needing an immediate check, (4) a meeting request from Priya proposing Tue 2pm or Wed 11am for a Q1 roadmap sync, (5) a weekly tech newsletter 'AI Dispatch #48' with an unsubscribe link, (6) a recruiter outreach from Jordan at Linear for a Product Engineer role, (7) an airline booking confirmation receipt (Flight 6E-204, BLR to DEL on Jan 18, ₹6,450), and (8) a detailed 3-paragraph project status update with 3 clear action items and owners.",
    category: "inbox",
    connectors: ["gmail"],
    trigger: "manual",
    highlight: true,
  },
  {
    id: "unread-ai-digest",
    title: "Morning Unread Digest",
    prompt: "Every morning at 8am, email me a concise AI summary of my unread emails grouped by priority",
    category: "inbox",
    connectors: ["gmail", "ai"],
    trigger: "cron",
    highlight: true,
  },
  {
    id: "threaded-draft-replies",
    title: "Draft Replies to Unread",
    prompt: "Create threaded draft replies for my latest 3 unread emails from real people (skip newsletters)",
    category: "inbox",
    connectors: ["gmail", "ai"],
    trigger: "manual",
    highlight: true,
  },
  {
    id: "recent-5-emails",
    title: "Quick Inbox Snapshot",
    prompt: "List my recent 5 emails with sender, subject, and a one-line summary",
    category: "inbox",
    connectors: ["gmail"],
    trigger: "manual",
  },
  {
    id: "archive-newsletters",
    title: "Archive Old Newsletters",
    prompt: "Find up to 10 unread newsletter emails (unsubscribe or noreply) and archive them",
    category: "inbox",
    connectors: ["gmail"],
    trigger: "manual",
  },
  {
    id: "urgent-triage",
    title: "Urgent Email Triage",
    prompt: "Scan my latest 5 unread emails, pick out any urgent ones using AI, and email me a prioritized alert",
    category: "inbox",
    connectors: ["gmail", "ai"],
    trigger: "manual",
  },

  // ─── Calendar ────────────────────────────────────────────────
  {
    id: "daily-meeting-brief",
    title: "Daily Meeting Brief",
    prompt: "List my calendar events for today and email me an AI morning brief with talking points",
    category: "calendar",
    connectors: ["google_calendar", "ai", "gmail"],
    trigger: "cron",
    highlight: true,
  },
  {
    id: "weekly-agenda",
    title: "Week Ahead Summary",
    prompt: "Check my calendar for the next 7 days and email me a clean schedule summary grouped by day",
    category: "calendar",
    connectors: ["google_calendar", "ai", "gmail"],
    trigger: "cron",
  },
  {
    id: "focus-block",
    title: "Schedule Focus Block",
    prompt: "Create a 90-minute Deep Work calendar event tomorrow morning at 9am",
    category: "calendar",
    connectors: ["google_calendar"],
    trigger: "manual",
  },
  {
    id: "meeting-prep-draft",
    title: "Meeting Follow-Up Draft",
    prompt: "Look at my upcoming calendar events today and draft a quick check-in email to me with prep notes",
    category: "calendar",
    connectors: ["google_calendar", "ai", "gmail"],
    trigger: "manual",
  },

  // ─── Sheets ──────────────────────────────────────────────────
  {
    id: "invoice-sheet-logger",
    title: "Invoice Tracker Sheet",
    prompt: "Search my latest 5 emails for invoices, extract vendor and amount as JSON, and create a new Google Sheet to log them",
    category: "sheets",
    connectors: ["gmail", "ai", "google_sheets"],
    trigger: "manual",
    highlight: true,
  },
  {
    id: "create-task-tracker",
    title: "New Task Spreadsheet",
    prompt: "Create a new Google Sheet titled Weekly Tasks and add a starter header row",
    category: "sheets",
    connectors: ["google_sheets"],
    trigger: "manual",
  },
  {
    id: "sheet-email-report",
    title: "Sheet Status Digest",
    prompt: "Read rows A1:D20 from my spreadsheet, summarize progress with AI, and email me a status update",
    category: "sheets",
    connectors: ["google_sheets", "ai", "gmail"],
    trigger: "cron",
  },
  {
    id: "github-alerts-sheet",
    title: "GitHub Alerts to Sheet",
    prompt: "Find my last 5 emails from github.com and create a Google Sheet listing their subject, sender, and date",
    category: "sheets",
    connectors: ["gmail", "google_sheets"],
    trigger: "manual",
  },

  // ─── AI Workflows ────────────────────────────────────────────
  {
    id: "extract-action-items",
    title: "Extract Action Items",
    prompt: "Read my latest 5 unread emails and use AI to extract a structured JSON list of action items and deadlines",
    category: "ai",
    connectors: ["gmail", "ai"],
    trigger: "manual",
  },
  {
    id: "invoice-json",
    title: "Parse Invoices to JSON",
    prompt: "Search my recent 5 emails for invoices or receipts and extract vendor, amount, and date as JSON",
    category: "ai",
    connectors: ["gmail", "ai"],
    trigger: "manual",
  },
  {
    id: "tldr-latest-emails",
    title: "Executive TL;DR",
    prompt: "Fetch the full text of my 3 most recent emails and give me a 3-bullet executive TL;DR for each",
    category: "ai",
    connectors: ["gmail", "ai"],
    trigger: "manual",
  },
  {
    id: "client-reply-coach",
    title: "Polite Follow-Up Drafts",
    prompt: "Find my 3 most recent unread emails, read their full body, and draft concise professional replies in each thread",
    category: "ai",
    connectors: ["gmail", "ai"],
    trigger: "manual",
  },
  {
    id: "day-planner",
    title: "AI Day Planner",
    prompt: "Combine today's calendar events and my 5 most recent unread emails into a prioritized AI game plan for the day",
    category: "ai",
    connectors: ["google_calendar", "gmail", "ai"],
    trigger: "cron",
  },
  {
    id: "trash-promos",
    title: "Trash Promo & Newsletter Clutter",
    prompt: "Find up to 5 unread promotional or newsletter emails and move them to Gmail Trash (dry-run preview first)",
    category: "inbox",
    connectors: ["gmail", "ai"],
    trigger: "manual",
    highlight: true,
  },
  {
    id: "auto-label-inbox",
    title: "Auto-Label Unread Inbox",
    prompt: "Classify my 5 latest unread emails with AI (Finance, Meetings, Newsletters, Urgent, Travel, Updates) and apply matching Gmail labels, creating any missing labels automatically",
    category: "inbox",
    connectors: ["gmail", "ai"],
    trigger: "manual",
    highlight: true,
  },
  {
    id: "extract-action-items",
    title: "Extract Action Items & Deadlines",
    prompt: "Read my 5 most recent unread emails and extract every concrete action item with owner, due date, and priority into a clean list",
    category: "ai",
    connectors: ["gmail", "ai"],
    trigger: "manual",
  },
  {
    id: "find-free-slots",
    title: "Find Free Meeting Slots Tomorrow",
    prompt: "Check my Google Calendar for tomorrow between 9am and 6pm and list all open 30-minute meeting slots",
    category: "calendar",
    connectors: ["google_calendar"],
    trigger: "manual",
  },
];
