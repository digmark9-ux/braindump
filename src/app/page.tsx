"use client";

/**
 * BrainDump — Main App
 * ────────────────────
 * Voice or type a sentence → visual blueprint → dry run with live trace → approve & run.
 * Includes a categorized 18-prompt library and persistent My Automations view.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSession, signIn, signOut, SessionProvider } from "next-auth/react";
import { PROMPT_TEMPLATES } from "@/lib/templates";
import type { TraceStep } from "@/lib/connectors/trace";
import ResultView from "@/components/ResultView";
import InteractiveInbox from "@/components/InteractiveInbox";
import SpotlightTour, { type TourStep } from "@/components/SpotlightTour";
import CapabilityAdvisor from "@/components/CapabilityAdvisor";
import OnboardingModal from "@/components/OnboardingModal";
import FeedbackModal, { type FeedbackSubmitPayload } from "@/components/FeedbackModal";
import {
  DEFAULT_USER_PREFERENCES,
  sanitizePreferences,
  type NewsletterHabit,
  type ReplyTone,
  type UsageMode,
  type UserPreferences,
} from "@/lib/preferences";
import {
  EMPTY_MEMORY,
  deriveLearnedNotes,
  dismissHabit,
  recordInboxAction,
  recordWorkflowAction,
  sanitizeMemory,
  type MemoryCounters,
} from "@/lib/memory";

export default function Home() {
  return (
    <SessionProvider>
      <App />
    </SessionProvider>
  );
}

// ─── Types ────────────────────────────────────────────────────

type ExecutionMode = "task" | "automation";
type ModeFilter = "all" | ExecutionMode;

function getItemMode(item?: { mode?: ExecutionMode; blueprint?: any }): ExecutionMode {
  if (item?.mode === "task" || item?.mode === "automation") return item.mode;
  const triggerType = item?.blueprint?.trigger?.type;
  return triggerType === "cron" || triggerType === "webhook" ? "automation" : "task";
}

interface AutomationPayload {
  id: string;
  token?: string;
  persisted?: boolean;
  mode?: ExecutionMode;
  schedule?: string | null;
  scheduleLabel?: string | null;
  nextRunAt?: string | null;
  title: string;
  description: string;
  blueprint: any;
  code: string;
}

interface SavedAutomation extends AutomationPayload {
  status: "draft" | "tested" | "active" | "paused" | "error";
  lastRunAt: string | null;
  runCount: number;
  updatedAt: string;
}

interface RunResultPayload {
  success: boolean;
  message: string;
  data?: unknown;
  dryRun?: boolean;
  durationMs?: number;
  trace?: TraceStep[];
}

type AppState =
  | { phase: "input" }
  | { phase: "loading" }
  | {
      phase: "clarification";
      question: string;
      options?: string[];
      originalInput: string;
    }
  | {
      phase: "preview";
      automation: AutomationPayload;
    }
  | {
      phase: "running";
      automation: AutomationPayload;
    }
  | {
      phase: "result";
      automation: AutomationPayload;
      runResult: RunResultPayload;
    };

type ActiveTab = "build" | "inbox" | "automations";

const STORAGE_KEY_PREFIX = "braindump_automations_v1_";

const SIDE_EFFECT_OPS = new Set([
  "send_email",
  "forward_email",
  "archive_email",
  "trash_email",
  "mark_read",
  "mark_unread",
  "star_email",
  "unstar_email",
  "label_email",
  "delete_event",
  "update_event",
  "create_event",
  "append_row",
  "update_cell",
  "create_sheet",
  "create_draft",
]);

function extractPlaceholders(blueprint: any): string[] {
  const found = new Set<string>();
  const text = JSON.stringify(blueprint ?? {});
  const matches = text.matchAll(/\{\{([a-zA-Z0-9_]+)\}\}/g);
  for (const match of matches) {
    found.add(match[1]);
  }
  return Array.from(found);
}

/**
 * Only ask the user for placeholders that the generated script actually reads
 * from `context.params` — this hides accidental internal runtime placeholders
 * like `{{get_email}}`, `{{email_id}}`, or `{{classification}}` produced by
 * earlier workflow steps.
 */
function isPlaceholderUsedInCode(key: string, code: string): boolean {
  if (!code) return true;
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const dotOrBracket = new RegExp(
    `\\bparams\\s*(?:\\.\\s*${escaped}|\\[\\s*['"]${escaped}['"]\\s*\\])\\b`
  );
  if (dotOrBracket.test(code)) return true;
  const destructured = new RegExp(`\\{[^}]*\\b${escaped}\\b[^}]*\\}\\s*=\\s*(?:context\\.)?params\\b`);
  return destructured.test(code);
}

const RUNTIME_STEP_KEYS = new Set([
  "get_email",
  "email_id",
  "message_id",
  "thread_id",
  "classification",
  "category",
  "label_id",
  "label_ids",
  "ai_result",
  "ai_reply",
  "draft_body",
  "summary_result",
  "extracted_json",
  "action_items",
  "free_slots",
]);

function filterUserPlaceholders(blueprint: any, code: string): string[] {
  const declaredInputs = new Set<string>(
    Array.isArray(blueprint?.inputs)
      ? blueprint.inputs.map((inp: any) => String(inp?.key || "")).filter(Boolean)
      : []
  );
  return extractPlaceholders(blueprint).filter((key) => {
    if (key === "user_email") return true;
    if (declaredInputs.has(key)) return true;
    if (RUNTIME_STEP_KEYS.has(key.toLowerCase())) return false;
    return isPlaceholderUsedInCode(key, code);
  });
}

const FRIENDLY_OP_LABELS: Record<string, string> = {
  search_emails: "Find matching emails",
  list_recent: "List recent emails",
  get_email: "Read full email",
  send_email: "Send email",
  create_draft: "Save draft reply",
  forward_email: "Forward email",
  archive_email: "Archive email",
  unarchive_email: "Restore email to Inbox",
  trash_email: "Move email to Trash (recoverable)",
  untrash_email: "Restore email from Trash",
  mark_read: "Mark email as read",
  mark_unread: "Mark email as unread",
  star_email: "Star email",
  unstar_email: "Remove star",
  list_labels: "List Gmail labels",
  ensure_label: "Find or create Gmail label",
  label_email: "Apply Gmail label",
  classify_email: "Sort email into a category with AI",
  generate_reply: "Write a reply with AI",
  extract_action_items: "Pull out to-dos & deadlines with AI",
  extract_json: "Pull out structured details with AI",
  summarize: "Summarize with AI",
  translate: "Translate with AI",
  generate: "Process with AI",
  create_event: "Add Calendar event",
  list_events: "Check Calendar events",
  find_free_slots: "Find open meeting times",
  delete_event: "Delete Calendar event",
  update_event: "Update Calendar event",
  read_rows: "Read Google Sheet rows",
  append_row: "Add a row to Google Sheet",
  read_cell: "Read a Sheet cell",
  update_cell: "Update a Sheet cell",
  create_sheet: "Create a new Google Sheet",
  list_tabs: "List tabs in Google Sheet",
};

function formatOperationLabel(op: string): string {
  if (FRIENDLY_OP_LABELS[op]) return FRIENDLY_OP_LABELS[op];
  return op
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

const FRIENDLY_PARAM_INFO: Record<
  string,
  { label: string; description: string; example: string }
> = {
  recipient_email: {
    label: "Who should receive this email?",
    description: "The email address to send the message to.",
    example: "alex@company.com",
  },
  to: {
    label: "Recipient email address",
    description: "Who should receive this email.",
    example: "alex@company.com",
  },
  forward_to: {
    label: "Who should I forward this to?",
    description: "The email address to forward matching emails to.",
    example: "team@company.com",
  },
  sender: {
    label: "From which sender?",
    description: "Name or email address to filter messages from.",
    example: "sarah@company.com",
  },
  spreadsheet_id: {
    label: "Which Google Sheet?",
    description: "Paste the Sheet ID from its URL (between /d/ and /edit).",
    example: "1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms",
  },
  sheet_name: {
    label: "Which tab name in the Sheet?",
    description: "Usually Sheet1 unless you renamed the tab.",
    example: "Sheet1",
  },
  query: {
    label: "Which emails should I look for?",
    description: "Use plain words or Gmail search filters (like is:unread).",
    example: "is:unread invoice",
  },
  search_query: {
    label: "Which emails should I look for?",
    description: "Use plain words or Gmail search filters (like is:unread).",
    example: "is:unread from:newsletter",
  },
  label: {
    label: "Gmail label name",
    description: "Folder/label to apply (created automatically if missing).",
    example: "Finance",
  },
  label_name: {
    label: "Gmail label name",
    description: "Folder/label to apply (created automatically if missing).",
    example: "Finance",
  },
  categories: {
    label: "Labels / categories to sort into",
    description: "Comma-separated list of folder names AI can choose from.",
    example: "Finance, Meetings, Newsletters, Urgent",
  },
  target_language: {
    label: "Language to translate into",
    description: "Which language you want the email written in.",
    example: "Hindi",
  },
  language: {
    label: "Language to translate into",
    description: "Which language you want the output written in.",
    example: "Hindi",
  },
  max_results: {
    label: "How many emails to check?",
    description: "A small number keeps runs fast (recommended: 3 to 5).",
    example: "5",
  },
  subject: {
    label: "Email subject line",
    description: "Title shown in the recipient's inbox.",
    example: "Weekly Summary",
  },
  note: {
    label: "Optional note to include",
    description: "A short intro message added above the forwarded email.",
    example: "FYI — sharing this invoice with you.",
  },
  event_title: {
    label: "Calendar event title",
    description: "What the meeting or reminder should be called.",
    example: "Q1 Roadmap Sync",
  },
  duration: {
    label: "Meeting length (minutes)",
    description: "How long each open slot or event should be.",
    example: "30",
  },
};

function describeParameter(
  key: string,
  blueprint: any
): { label: string; description: string; example: string } {
  const fromBlueprint = Array.isArray(blueprint?.inputs)
    ? blueprint.inputs.find((inp: any) => inp?.key === key)
    : null;
  if (fromBlueprint?.label) {
    return {
      label: String(fromBlueprint.label),
      description: String(fromBlueprint.description || ""),
      example: String(fromBlueprint.example || `Enter ${formatOperationLabel(key).toLowerCase()}`),
    };
  }

  const known = FRIENDLY_PARAM_INFO[key.toLowerCase()];
  if (known) return known;

  // Fallback: explain which step actually uses this placeholder
  const actions: Array<{ operation?: string; params?: Record<string, unknown> }> =
    Array.isArray(blueprint?.actions) ? blueprint.actions : [];
  const token = `{{${key}}}`;
  for (let i = 0; i < actions.length; i++) {
    const p = actions[i]?.params ?? {};
    for (const [field, val] of Object.entries(p)) {
      if (typeof val === "string" && val.includes(token)) {
        return {
          label: key
            .split("_")
            .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
            .join(" "),
          description: `Used in step ${i + 1} (${formatOperationLabel(
            actions[i].operation || "step"
          )}) for "${field.replace(/_/g, " ")}".`,
          example: `e.g. your ${key.replace(/_/g, " ")}`,
        };
      }
    }
  }

  const readable = key.replace(/_/g, " ");
  return {
    label: readable.charAt(0).toUpperCase() + readable.slice(1),
    description: "Value passed in when you run this live.",
    example: `Enter ${readable}`,
  };
}

function formatConnectorLabel(connector: string): string {
  const labels: Record<string, string> = {
    gmail: "Gmail",
    google_sheets: "Sheets",
    google_calendar: "Calendar",
    outlook_mail: "Outlook Mail",
    outlook_calendar: "Outlook Cal",
    excel: "Excel",
    microsoft_teams: "Teams",
    ai: "AI",
  };
  return labels[connector] ?? connector;
}

function getUniqueConnectors(blueprint: any): string[] {
  const actions: Array<{ connector?: string }> = Array.isArray(blueprint?.actions)
    ? blueprint.actions
    : [];
  return Array.from(new Set(actions.map((a) => a.connector).filter(Boolean) as string[]));
}

function formatRelativeTime(iso: string | null): string {
  if (!iso) return "Never run";
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return "Just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function formatNextRun(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const diffMs = date.getTime() - Date.now();
  if (diffMs <= 60_000) return "Due soon";
  if (diffMs < 3_600_000) return `In ${Math.ceil(diffMs / 60_000)}m`;
  if (diffMs < 86_400_000) {
    return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  return date.toLocaleDateString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

// ─── Landing / Auth Gate ──────────────────────────────────────

interface ClientConnectionStatus {
  google: {
    connected: boolean;
    available: boolean;
    email?: string;
    isPrimary: boolean;
    error?: string;
  };
  microsoft: {
    connected: boolean;
    available: boolean;
    email?: string;
    isPrimary: boolean;
    error?: string;
  };
  teams: {
    connected: false;
    available: false;
    comingSoon: true;
  };
}

function App() {
  const { data: session, status } = useSession();
  const [authAvailability, setAuthAvailability] = useState<{
    google: boolean;
    microsoft: boolean;
  }>({ google: true, microsoft: true });

  useEffect(() => {
    if (session) return;
    fetch("/api/connections")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: ClientConnectionStatus | null) => {
        if (!data) return;
        setAuthAvailability({
          google: Boolean(data.google?.available),
          microsoft: Boolean(data.microsoft?.available),
        });
      })
      .catch(() => {});
  }, [session]);

  if (status === "loading") {
    return (
      <div className="container">
        <div className="loading" style={{ minHeight: "75vh" }}>
          <div className="spinner" />
          <span>Loading BrainDump...</span>
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="container">
        <div className="signin-page">
          <div className="hero-badge">
            <span className="hero-dot" />
            <span>Powered by Gemini + Google &amp; Microsoft</span>
          </div>
          <h1>Do a task once, or automate it forever.</h1>
          <p className="signin-sub">
            Connect Google, Microsoft, or both. Ask for a task or automation,
            approve the plan, and it runs right away.
          </p>
          <div className="signin-actions">
            <button
              className="btn-google"
              disabled={!authAvailability.google}
              onClick={() => signIn("google")}
            >
              <svg width="20" height="20" viewBox="0 0 24 24">
                <path
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  fill="#4285F4"
                />
                <path
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  fill="#34A853"
                />
                <path
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  fill="#FBBC05"
                />
                <path
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  fill="#EA4335"
                />
              </svg>
              Continue with Google
            </button>
            <button
              className="btn-microsoft"
              disabled={!authAvailability.microsoft}
              onClick={() => signIn("azure-ad")}
              title={
                authAvailability.microsoft
                  ? "Sign in with Outlook or Microsoft 365"
                  : "Microsoft sign-in is not configured yet"
              }
            >
              <svg width="18" height="18" viewBox="0 0 21 21" aria-hidden="true">
                <rect x="1" y="1" width="9" height="9" fill="#f25022" />
                <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
                <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
                <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
              </svg>
              Continue with Microsoft
            </button>
          </div>
          {!authAvailability.microsoft && (
            <p className="conn-notice">
              Microsoft sign-in will activate once Azure AD credentials are added in deployment env vars.
            </p>
          )}
          <div className="service-pills">
            <span className="flow-connector connector-gmail">Gmail</span>
            <span className="flow-connector connector-outlook_mail">Outlook</span>
            <span className="flow-connector connector-google_calendar">Calendar</span>
            <span className="flow-connector connector-google_sheets">Sheets</span>
            <span className="flow-connector connector-excel">Excel</span>
            <span className="flow-connector connector-ai">Gemini AI</span>
          </div>

          <div className="landing-preview">
            <div className="trace-header">
              <span>Live Workflow Preview</span>
              <span className="badge badge-success">Dry Run Ready</span>
            </div>
            <div className="landing-prompt">
              &ldquo;Every morning, summarize my unread emails and draft threaded replies to real people.&rdquo;
            </div>
            <div className="flow-list">
              <div className="flow-step">
                <span className="flow-index">1</span>
                <span className="flow-connector connector-gmail">Gmail</span>
                <span>Search unread emails (skip newsletters)</span>
              </div>
              <div className="flow-step">
                <span className="flow-index">2</span>
                <span className="flow-connector connector-gmail">Gmail</span>
                <span>Read full email body &amp; thread headers</span>
              </div>
              <div className="flow-step">
                <span className="flow-index">3</span>
                <span className="flow-connector connector-ai">AI</span>
                <span>Generate concise, context-aware reply</span>
              </div>
              <div className="flow-step">
                <span className="flow-index">4</span>
                <span className="flow-connector connector-gmail">Gmail</span>
                <span>Save threaded draft reply for review</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return <MainApp session={session} />;
}

// ─── Main App Component ───────────────────────────────────────

function MainApp({ session }: { session: any }) {
  const storageKey = `${STORAGE_KEY_PREFIX}${session.userId || session.user?.email || "default"}`;
  const prefsKey = `braindump_prefs_v1_${session.userId || session.user?.email || "default"}`;
  const tourKey = `braindump_tour_v1_seen_${session.userId || session.user?.email || "default"}`;

  const [tab, setTab] = useState<ActiveTab>("build");
  const [state, setState] = useState<AppState>({ phase: "input" });
  const [input, setInput] = useState("");
  const [loadingMessage, setLoadingMessage] = useState("Building your automation...");
  const [errorMessage, setErrorMessage] = useState<{
    title: string;
    details?: string;
  } | null>(null);
  const [params, setParams] = useState<Record<string, string>>({});
  const [savedAutomations, setSavedAutomations] = useState<SavedAutomation[]>([]);
  const [preferredMode, setPreferredMode] = useState<ModeFilter>("all");
  const [savedFilter, setSavedFilter] = useState<ModeFilter>("all");
  const [isListening, setIsListening] = useState(false);
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_USER_PREFERENCES);
  const [showPrefs, setShowPrefs] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showFeedback, setShowFeedback] = useState(false);
  const [showTour, setShowTour] = useState(false);
  const [connections, setConnections] = useState<ClientConnectionStatus | null>(null);
  const [connBanner, setConnBanner] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);
  const tourReturnTabRef = useRef<ActiveTab | null>(null);
  const tourAutoCheckedRef = useRef(false);
  const recognitionRef = useRef<any>(null);

  const onboardKey = `braindump_onboard_v1_${session.userId || session.user?.email || "default"}`;
  const memoryKey = `braindump_memory_v1_${session.userId || session.user?.email || "default"}`;
  const memoryRef = useRef<MemoryCounters>(EMPTY_MEMORY);

  const refreshConnections = useCallback(async () => {
    try {
      const res = await fetch("/api/connections");
      if (!res.ok) return;
      const data = (await res.json()) as ClientConnectionStatus;
      setConnections(data);
    } catch {
      // ignore transient network errors
    }
  }, []);

  useEffect(() => {
    refreshConnections();
    if (typeof window === "undefined") return;
    const qs = new URLSearchParams(window.location.search);
    const connected = qs.get("connected");
    const connectError = qs.get("connect_error");
    const reason = qs.get("reason");
    if (connected === "microsoft" || connected === "google") {
      setConnBanner({
        kind: "success",
        text: `${connected === "microsoft" ? "Microsoft" : "Google"} account connected.`,
      });
      qs.delete("connected");
      const cleanUrl = `${window.location.pathname}${qs.toString() ? `?${qs.toString()}` : ""}`;
      window.history.replaceState({}, "", cleanUrl);
      window.setTimeout(() => setConnBanner(null), 5000);
    } else if (connectError) {
      setConnBanner({
        kind: "error",
        text: `Could not connect ${connectError}${reason ? `: ${reason}` : "."}`,
      });
      qs.delete("connect_error");
      qs.delete("reason");
      const cleanUrl = `${window.location.pathname}${qs.toString() ? `?${qs.toString()}` : ""}`;
      window.history.replaceState({}, "", cleanUrl);
    }
  }, [refreshConnections]);

  const handleDisconnectProvider = useCallback(
    async (provider: "google" | "microsoft") => {
      try {
        const res = await fetch("/api/connections/disconnect", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ provider }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setConnBanner({
            kind: "error",
            text: data.error || `Failed to disconnect ${provider}.`,
          });
          return;
        }
        await refreshConnections();
      } catch {
        setConnBanner({
          kind: "error",
          text: `Network error disconnecting ${provider}.`,
        });
      }
    },
    [refreshConnections]
  );

  useEffect(() => {
    try {
      const raw = localStorage.getItem(memoryKey);
      if (raw) {
        memoryRef.current = sanitizeMemory(JSON.parse(raw));
      }
    } catch {
      memoryRef.current = EMPTY_MEMORY;
    }
  }, [memoryKey]);

  // On first visit: show Personal vs Work setup first, then auto-play the Spotlight Tour
  useEffect(() => {
    if (tourAutoCheckedRef.current) return;
    if (tab !== "build" || state.phase !== "input" || errorMessage) return;
    tourAutoCheckedRef.current = true;
    try {
      const doneOnboarding = localStorage.getItem(onboardKey) === "1";
      const seenTour = localStorage.getItem(tourKey) === "1";
      if (!doneOnboarding) {
        const timer = window.setTimeout(() => setShowOnboarding(true), 220);
        return () => window.clearTimeout(timer);
      }
      if (!seenTour) {
        const timer = window.setTimeout(() => setShowTour(true), 380);
        return () => window.clearTimeout(timer);
      }
    } catch {
      // ignore storage errors
    }
  }, [onboardKey, tourKey, tab, state.phase, errorMessage]);

  const markTourSeen = useCallback(() => {
    try {
      localStorage.setItem(tourKey, "1");
    } catch {
      // ignore storage errors
    }
  }, [tourKey]);

  const handleStartTour = useCallback(() => {
    setShowPrefs(false);
    setErrorMessage(null);
    if (tab !== "build") {
      tourReturnTabRef.current = tab;
      setTab("build");
    } else {
      tourReturnTabRef.current = null;
    }
    if (state.phase !== "input") {
      setState({ phase: "input" });
    }
    window.setTimeout(() => setShowTour(true), 120);
  }, [tab, state.phase]);

  const handleCloseTour = useCallback(() => {
    setShowTour(false);
    markTourSeen();
    if (tourReturnTabRef.current) {
      setTab(tourReturnTabRef.current);
      tourReturnTabRef.current = null;
    }
  }, [markTourSeen]);

  const handleLoadDemoPrompt = useCallback(() => {
    setShowTour(false);
    markTourSeen();
    tourReturnTabRef.current = null;
    const demo = PROMPT_TEMPLATES.find((t) => t.id === "seed-demo-inbox");
    setTab("build");
    setState({ phase: "input" });
    if (demo) {
      setPreferredMode("task");
      setInput(demo.prompt);
    }
    window.setTimeout(() => {
      const el = document.querySelector('[data-tour="composer"]') as HTMLElement | null;
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 100);
  }, [markTourSeen]);

  const tourSteps = useMemo<TourStep[]>(
    () => [
      {
        selector: '[data-tour="mode-switch"]',
        title: "Tasks vs Automations",
        body: "Use Auto to let BrainDump decide, pick Task for a one-time action right now, or Automation for recurring scheduled workflows.",
        padding: 6,
      },
      {
        selector: '[data-tour="composer"]',
        title: "Describe what you need",
        body: "Type in plain English (or click Speak). I'll ask if anything is unclear, show the plan for approval, and run it once you say go.",
        padding: 8,
      },
      {
        selector: '[data-tour="advisor"]',
        title: "Ask what I can do",
        body: "Not sure if something is supported? Ask right here — I'll answer honestly and give you ready-to-run suggestions.",
        padding: 8,
      },
      {
        selector: '[data-tour="nav-inbox"]',
        title: "Inbox triage",
        body: "Get crisp summaries, a short question per email, and one-click actions (archive, Trash with Undo, star, label, reply, calendar, or Sheet).",
        padding: 6,
      },
      {
        selector: '[data-tour="nav-library"]',
        title: "Your Library",
        body: "Re-run saved tasks, view cron schedules, or Pause and Resume recurring automations anytime.",
        padding: 6,
      },
      {
        selector: '[data-tour="prefs-btn"]',
        title: "Preferences & replay",
        body: "Set your timezone, tone, and custom instructions here. Click the ? icon beside it anytime to replay this tour.",
        padding: 8,
        ctaLabel: "Load demo inbox prompt",
        onCta: handleLoadDemoPrompt,
      },
    ],
    [handleLoadDemoPrompt]
  );

  // Hydrate per-user preferences + real browser timezone
  useEffect(() => {
    const detectedTz =
      typeof Intl !== "undefined"
        ? Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
        : "UTC";
    let localPrefs: UserPreferences = {
      ...DEFAULT_USER_PREFERENCES,
      timezone: detectedTz,
    };
    try {
      const raw = localStorage.getItem(prefsKey);
      if (raw) {
        const parsed = sanitizePreferences(JSON.parse(raw));
        localPrefs = {
          ...parsed,
          timezone:
            parsed.timezone && parsed.timezone !== "UTC"
              ? parsed.timezone
              : detectedTz,
        };
      }
    } catch {
      // ignore corrupted preferences
    }
    setPreferences(localPrefs);

    // Sync from Postgres if DATABASE_URL is configured
    fetch("/api/preferences")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.persisted && data.preferences) {
          const remote = sanitizePreferences(data.preferences);
          const merged: UserPreferences = {
            ...remote,
            timezone:
              remote.timezone && remote.timezone !== "UTC"
                ? remote.timezone
                : detectedTz,
          };
          setPreferences(merged);
          try {
            localStorage.setItem(prefsKey, JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
      })
      .catch(() => {});
  }, [prefsKey]);

  const updatePreferences = useCallback(
    (next: UserPreferences) => {
      const clean = sanitizePreferences(next);
      setPreferences(clean);
      try {
        localStorage.setItem(prefsKey, JSON.stringify(clean));
      } catch {
        // ignore storage quota errors
      }
      fetch("/api/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferences: clean }),
      }).catch(() => {});
    },
    [prefsKey]
  );

  const persistMemory = useCallback(
    (nextMemory: MemoryCounters) => {
      memoryRef.current = nextMemory;
      try {
        localStorage.setItem(memoryKey, JSON.stringify(nextMemory));
      } catch {
        // ignore storage quota errors
      }
      const derived = deriveLearnedNotes(nextMemory);
      setPreferences((prev) => {
        const same =
          prev.learnedNotes.length === derived.length &&
          prev.learnedNotes.every((n, i) => n === derived[i]);
        if (same) return prev;
        const next = { ...prev, learnedNotes: derived };
        try {
          localStorage.setItem(prefsKey, JSON.stringify(next));
        } catch {
          // ignore
        }
        fetch("/api/preferences", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ preferences: next }),
        }).catch(() => {});
        return next;
      });
    },
    [memoryKey, prefsKey]
  );

  const handleObserveInboxAction = useCallback(
    (event: { actionType: string; category: string; from: string; label?: string }) => {
      const { next, learned } = recordInboxAction(memoryRef.current, event);
      persistMemory(next);
      return learned;
    },
    [persistMemory]
  );

  const handleObserveWorkflow = useCallback(
    (kind: "task" | "automation" | "refine") => {
      const { next } = recordWorkflowAction(memoryRef.current, kind);
      persistMemory(next);
    },
    [persistMemory]
  );

  const handleForgetHabit = useCallback(
    (note: string) => {
      const next = dismissHabit(memoryRef.current, note);
      persistMemory(next);
    },
    [persistMemory]
  );

  const sendFeedback = useCallback(
    (payload: {
      kind: string;
      rating: "up" | "down";
      mode?: ExecutionMode;
      title: string;
      note?: string;
      prompt?: string;
      blueprint?: unknown;
    }) => {
      fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }).catch(() => {});
    },
    []
  );

  const handleSubmitWrittenFeedback = useCallback(
    async (payload: FeedbackSubmitPayload): Promise<{ persisted: boolean }> => {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "user_feedback",
          rating: payload.rating,
          title: payload.area,
          note: payload.note,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Could not save feedback.");
      }
      const data = await res.json().catch(() => ({}));

      if (payload.applyToMyAI) {
        const concise = `[${payload.area}] ${payload.note}`.slice(0, 180);
        const existing = preferences.customNotes.trim();
        if (!existing.includes(payload.note.slice(0, 40))) {
          const merged = existing ? `${existing}\n${concise}` : concise;
          updatePreferences({
            ...preferences,
            customNotes: merged.slice(-500),
          });
        }
      }

      return { persisted: Boolean(data?.persisted) };
    },
    [preferences, updatePreferences]
  );

  const persistLocal = useCallback(
    (list: SavedAutomation[]) => {
      try {
        localStorage.setItem(storageKey, JSON.stringify(list.slice(0, 30)));
      } catch {
        // ignore storage quota errors
      }
    },
    [storageKey]
  );

  // Hydrate saved automations from localStorage + optional backend DB
  useEffect(() => {
    let local: SavedAutomation[] = [];
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        local = JSON.parse(raw) as SavedAutomation[];
        setSavedAutomations(local);
      }
    } catch {
      // ignore corrupted localStorage
    }

    fetch("/api/automations")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data || !Array.isArray(data.automations) || data.automations.length === 0) {
          return;
        }
        const byId = new Map<string, SavedAutomation>();
        for (const item of local) byId.set(item.id, item);
        for (const remote of data.automations as SavedAutomation[]) {
          byId.set(remote.id, {
            ...remote,
            status:
              remote.status === "active" ||
              remote.status === "paused" ||
              remote.status === "error"
                ? remote.status
                : remote.runCount > 0
                ? "tested"
                : "draft",
          });
        }
        const merged = Array.from(byId.values()).sort(
          (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
        );
        setSavedAutomations(merged);
        persistLocal(merged);
      })
      .catch(() => {
        // ignore background sync failures
      });
  }, [storageKey, persistLocal]);

  const upsertSavedAutomation = useCallback(
    (
      automation: AutomationPayload,
      patch?: Partial<
        Pick<
          SavedAutomation,
          "status" | "lastRunAt" | "runCount" | "schedule" | "scheduleLabel" | "nextRunAt"
        >
      >
    ) => {
      setSavedAutomations((prev) => {
        const existing = prev.find((a) => a.id === automation.id);
        const now = new Date().toISOString();
        const nextItem: SavedAutomation = {
          ...automation,
          schedule:
            patch?.schedule !== undefined
              ? patch.schedule
              : automation.schedule ?? existing?.schedule ?? null,
          scheduleLabel:
            patch?.scheduleLabel !== undefined
              ? patch.scheduleLabel
              : automation.scheduleLabel ?? existing?.scheduleLabel ?? null,
          nextRunAt:
            patch?.nextRunAt !== undefined
              ? patch.nextRunAt
              : automation.nextRunAt ?? existing?.nextRunAt ?? null,
          status: patch?.status ?? existing?.status ?? "draft",
          lastRunAt: patch?.lastRunAt ?? existing?.lastRunAt ?? null,
          runCount:
            patch?.runCount !== undefined
              ? patch.runCount
              : existing?.runCount ?? 0,
          updatedAt: now,
        };
        const next = [nextItem, ...prev.filter((a) => a.id !== automation.id)];
        persistLocal(next);
        return next;
      });
    },
    [persistLocal]
  );

  const handleTogglePause = async (item: SavedAutomation) => {
    const targetStatus: "active" | "paused" =
      item.status === "paused" ? "active" : "paused";

    // Optimistically update local UI + storage
    setSavedAutomations((prev) => {
      const next = prev.map((a) =>
        a.id === item.id
          ? {
              ...a,
              status: targetStatus,
              nextRunAt: targetStatus === "paused" ? null : a.nextRunAt ?? null,
              updatedAt: new Date().toISOString(),
            }
          : a
      );
      persistLocal(next);
      return next;
    });

    try {
      const res = await fetch(`/api/automations/${encodeURIComponent(item.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: targetStatus }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        // Revert optimistic update on failure
        setSavedAutomations((prev) => {
          const reverted = prev.map((a) => (a.id === item.id ? item : a));
          persistLocal(reverted);
          return reverted;
        });
        setErrorMessage({
          title: data?.error || "Could not update automation schedule.",
          details: data?.details,
        });
        return;
      }
      if (data?.persisted) {
        setSavedAutomations((prev) => {
          const synced = prev.map((a) =>
            a.id === item.id
              ? {
                  ...a,
                  status: data.status as SavedAutomation["status"],
                  nextRunAt: data.nextRunAt ?? null,
                  updatedAt: new Date().toISOString(),
                }
              : a
          );
          persistLocal(synced);
          return synced;
        });
      }
    } catch (error) {
      setSavedAutomations((prev) => {
        const reverted = prev.map((a) => (a.id === item.id ? item : a));
        persistLocal(reverted);
        return reverted;
      });
      setErrorMessage({
        title: "Could not update automation schedule.",
        details: error instanceof Error ? error.message : String(error),
      });
    }
  };

  const handleDeleteSaved = async (id: string) => {
    setSavedAutomations((prev) => {
      const next = prev.filter((a) => a.id !== id);
      persistLocal(next);
      return next;
    });
    fetch(`/api/automations?id=${encodeURIComponent(id)}`, { method: "DELETE" }).catch(
      () => {}
    );
  };

  // Voice BrainDump dictation (Web Speech API)
  const handleToggleVoice = () => {
    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      return;
    }

    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setErrorMessage({
        title: "Voice input isn't supported in this browser.",
        details: "Try Chrome, Edge, or Safari to dictate your automation.",
      });
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = "en-US";
    recognition.interimResults = true;
    recognition.continuous = false;

    const baseText = input.trim();
    recognition.onresult = (event: any) => {
      let transcript = "";
      for (let i = 0; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript;
      }
      setInput(baseText ? `${baseText} ${transcript}` : transcript);
    };
    recognition.onerror = () => setIsListening(false);
    recognition.onend = () => setIsListening(false);

    recognitionRef.current = recognition;
    setErrorMessage(null);
    setIsListening(true);
    recognition.start();
  };

  const filteredSaved = useMemo(() => {
    if (savedFilter === "all") return savedAutomations;
    return savedAutomations.filter((item) => getItemMode(item) === savedFilter);
  }, [savedAutomations, savedFilter]);

  const savedTasksCount = useMemo(
    () => savedAutomations.filter((item) => getItemMode(item) === "task").length,
    [savedAutomations]
  );
  const savedAutosCount = savedAutomations.length - savedTasksCount;

  const handleSubmit = async (
    userInput: string,
    clarificationAnswer?: string,
    explicitMode?: ExecutionMode
  ) => {
    const promptInput = (clarificationAnswer ? userInput : userInput || input).trim();
    if (!promptInput) return;

    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
    }

    const modeToSend =
      explicitMode ?? (preferredMode !== "all" ? preferredMode : undefined);

    setTab("build");
    setErrorMessage(null);
    setLoadingMessage(
      modeToSend === "task"
        ? "Preparing your task..."
        : modeToSend === "automation"
        ? "Designing your automation..."
        : "Designing blueprint & generating steps..."
    );
    setState({ phase: "loading" });

    try {
      const res = await fetch("/api/automate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          input: promptInput,
          clarificationAnswer,
          preferredMode: modeToSend,
          preferences,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setErrorMessage({
          title:
            res.status === 504
              ? "That took too long and timed out."
              : data.error || `Request failed (${res.status})`,
          details:
            res.status === 504
              ? "Try retrying once, or ask for fewer items at a time (e.g. 5 emails instead of 16)."
              : data.details,
        });
        setState({ phase: "input" });
        return;
      }

      if (data.kind === "clarification") {
        setState({
          phase: "clarification",
          question: data.question,
          options: data.options,
          originalInput: promptInput,
        });
        return;
      }

      setParams({});
      upsertSavedAutomation(data.automation, { status: "draft" });
      setState({ phase: "preview", automation: data.automation });
    } catch (error) {
      setErrorMessage({
        title: "Network error. Please try again.",
        details: error instanceof Error ? error.message : String(error),
      });
      setState({ phase: "input" });
    }
  };

  const handleRefine = async (refinement: string, baseAutomation?: AutomationPayload) => {
    const previous = baseAutomation ?? (state.phase === "preview" ? state.automation : undefined);
    if (!previous || !refinement.trim()) return;
    setErrorMessage(null);
    setLoadingMessage("Updating your workflow...");
    setState({ phase: "loading" });

    try {
      const res = await fetch("/api/automate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          previousBlueprint: previous.blueprint,
          refinement: refinement.trim(),
          preferences,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMessage({
          title: data.error || `Update failed (${res.status})`,
          details: data.details,
        });
        setState({ phase: "preview", automation: previous });
        return;
      }

      if (data.kind === "clarification") {
        setState({
          phase: "clarification",
          question: data.question,
          options: data.options,
          originalInput: `${previous.title} — ${refinement.trim()}`,
        });
        return;
      }

      upsertSavedAutomation(data.automation, { status: "draft" });
      setState({ phase: "preview", automation: data.automation });
    } catch (error) {
      setErrorMessage({
        title: "Network error updating workflow.",
        details: error instanceof Error ? error.message : String(error),
      });
      setState({ phase: "preview", automation: previous });
    }
  };

  const executeRun = async (automation: AutomationPayload, dryRun: boolean) => {
    setTab("build");
    setErrorMessage(null);
    setState({ phase: "running", automation });

    try {
      const res = await fetch("/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          automationId: automation.id,
          automationToken: automation.token,
          dryRun,
          params,
          preferences,
        }),
      });

      const result = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMessage({
          title: result.error || `${dryRun ? "Dry" : "Live"} run failed (${res.status})`,
          details: result.details,
        });
        setState({ phase: "preview", automation });
        return;
      }

      const existing = savedAutomations.find((a) => a.id === automation.id);
      upsertSavedAutomation(automation, {
        status: !result.success ? "error" : dryRun ? "tested" : "active",
        lastRunAt: new Date().toISOString(),
        runCount: (existing?.runCount ?? 0) + 1,
        ...(result.nextRunAt !== undefined ? { nextRunAt: result.nextRunAt } : {}),
      });
      if (!dryRun && result.success) {
        handleObserveWorkflow(getItemMode(automation));
      }

      setState({
        phase: "result",
        automation,
        runResult: { ...result, dryRun },
      });
    } catch (error) {
      setErrorMessage({
        title: "Run failed. Please try again.",
        details: error instanceof Error ? error.message : String(error),
      });
      setState({ phase: "preview", automation });
    }
  };

  const handleFixWithAI = async () => {
    if (state.phase !== "result") return;
    const { automation, runResult } = state;
    setErrorMessage(null);
    setLoadingMessage("Diagnosing & fixing automation with AI...");
    setState({ phase: "loading" });

    try {
      const res = await fetch("/api/fix", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          automationId: automation.id,
          blueprint: automation.blueprint,
          code: automation.code,
          errorMessage: runResult.message || "Execution failed",
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMessage({
          title: data.error || `Auto-fix failed (${res.status})`,
          details: data.details,
        });
        setState({ phase: "result", automation, runResult });
        return;
      }

      const updated: AutomationPayload = {
        ...automation,
        code: data.code,
        token: data.token,
      };
      upsertSavedAutomation(updated, { status: "draft" });
      setState({ phase: "preview", automation: updated });
    } catch (error) {
      setErrorMessage({
        title: "Network error while fixing automation.",
        details: error instanceof Error ? error.message : String(error),
      });
      setState({ phase: "result", automation, runResult });
    }
  };

  const handleOpenSaved = (saved: SavedAutomation) => {
    setParams({});
    setErrorMessage(null);
    setTab("build");
    setState({ phase: "preview", automation: saved });
  };

  const handleReset = () => {
    setInput("");
    setParams({});
    setErrorMessage(null);
    setTab("build");
    setState({ phase: "input" });
  };

  return (
    <div className="container">
      {/* Top Navigation Bar */}
      <nav className="topbar">
        <button className="brand" onClick={handleReset}>
          <span>BrainDump</span>
        </button>

        <div className="nav-tabs">
          <button
            className={`nav-tab ${tab === "build" ? "active" : ""}`}
            onClick={() => setTab("build")}
          >
            Build
          </button>
          <button
            className={`nav-tab ${tab === "inbox" ? "active" : ""}`}
            data-tour="nav-inbox"
            onClick={() => setTab("inbox")}
          >
            Inbox
          </button>
          <button
            className={`nav-tab ${tab === "automations" ? "active" : ""}`}
            data-tour="nav-library"
            onClick={() => setTab("automations")}
          >
            Library
            {savedAutomations.length > 0 && (
              <span className="nav-count">{savedAutomations.length}</span>
            )}
          </button>
        </div>

        <div className="user-pill">
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => setShowFeedback(true)}
          >
            Feedback
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={handleStartTour}
            title="Replay tutorial"
            aria-label="Replay tutorial"
          >
            ?
          </button>
          <button
            type="button"
            className="icon-btn"
            data-tour="prefs-btn"
            onClick={() => setShowPrefs(true)}
            title={`Memory & preferences (${preferences.timezone})`}
            aria-label="Memory and preferences"
          >
            ⚙
          </button>
          {session.user?.image && (
            <img
              src={session.user.image}
              alt=""
              className="user-avatar"
              referrerPolicy="no-referrer"
            />
          )}
          {connections && (
            <span
              className="conn-chips"
              title="Connected accounts — manage in Preferences"
              onClick={() => setShowPrefs(true)}
              style={{ cursor: "pointer" }}
            >
              {connections.google.connected && <span className="conn-chip">G</span>}
              {connections.microsoft.connected && <span className="conn-chip">M</span>}
            </span>
          )}
          {session.user?.email && <span>{session.user.email.split("@")[0]}</span>}
          <button className="link-btn" onClick={() => signOut()}>
            Sign out
          </button>
        </div>
      </nav>

      {/* Connection linking feedback banner */}
      {connBanner && (
        <div
          className={`result ${connBanner.kind === "error" ? "result-error" : "result-success"}`}
          style={{ marginBottom: "1rem", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}
        >
          <p className="result-message">{connBanner.text}</p>
          <button
            type="button"
            className="link-btn"
            onClick={() => setConnBanner(null)}
            aria-label="Dismiss"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Session expired warning */}
      {session.error === "RefreshAccessTokenError" && (
        <div className="result result-error" style={{ marginBottom: "1rem" }}>
          <p className="result-message">
            Your {session.primaryProvider === "microsoft" ? "Microsoft" : "Google"} session expired.{" "}
            <button
              className="link-btn"
              style={{ color: "inherit", fontWeight: 600 }}
              onClick={() =>
                signIn(session.primaryProvider === "microsoft" ? "azure-ad" : "google")
              }
            >
              Sign in again
            </button>{" "}
            to keep running tasks and automations.
          </p>
        </div>
      )}

      {/* Inline API error banner */}
      {errorMessage && (
        <div className="result result-error" style={{ marginBottom: "1rem" }}>
          <p className="result-message" style={{ fontWeight: 600 }}>
            {errorMessage.title}
          </p>
          {errorMessage.details && (
            <p
              style={{
                fontSize: "0.78rem",
                marginTop: "0.3rem",
                color: "var(--text-muted)",
                fontFamily: "var(--font-mono)",
                wordBreak: "break-word",
              }}
            >
              {errorMessage.details}
            </p>
          )}
        </div>
      )}

      {/* Tab: Interactive Inbox */}
      {tab === "inbox" ? (
        <InteractiveInbox
          preferences={preferences}
          onObserveAction={handleObserveInboxAction}
          onFeedback={sendFeedback}
        />
      ) : tab === "automations" ? (
        <div className="section-block">
          <div className="section-head">
            <h2>Saved Tasks &amp; Automations ({filteredSaved.length})</h2>
            <button className="btn btn-primary btn-sm" onClick={handleReset}>
              + New
            </button>
          </div>
          {savedAutomations.length > 0 && (
            <div className="filter-pills" style={{ marginBottom: "0.9rem" }}>
              <button
                className={`filter-pill ${savedFilter === "all" ? "active" : ""}`}
                onClick={() => setSavedFilter("all")}
              >
                All ({savedAutomations.length})
              </button>
              <button
                className={`filter-pill ${savedFilter === "task" ? "active" : ""}`}
                onClick={() => setSavedFilter("task")}
              >
                Tasks ({savedTasksCount})
              </button>
              <button
                className={`filter-pill ${savedFilter === "automation" ? "active" : ""}`}
                onClick={() => setSavedFilter("automation")}
              >
                Automations ({savedAutosCount})
              </button>
            </div>
          )}
          {filteredSaved.length === 0 ? (
            <div className="empty-state">
              <p>
                {savedAutomations.length === 0
                  ? "Nothing saved yet. Run a task or build an automation."
                  : `No ${savedFilter === "task" ? "tasks" : "automations"} saved yet.`}
              </p>
              <button className="btn btn-primary btn-sm" onClick={handleReset}>
                New
              </button>
            </div>
          ) : (
            <div className="auto-grid">
              {filteredSaved.map((item) => (
                <SavedAutomationCard
                  key={item.id}
                  item={item}
                  onOpen={() => handleOpenSaved(item)}
                  onQuickRun={() => executeRun(item, true)}
                  onTogglePause={() => handleTogglePause(item)}
                  onDelete={() => handleDeleteSaved(item.id)}
                />
              ))}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Phase: Input / Homepage */}
          {state.phase === "input" && (
            <>
              <div className="hero">
                <h1>Run a task once, or automate it.</h1>
                <p>
                  Describe what you want in plain English. Preview every step safely before anything runs live.
                </p>
                {preferences.onboardingComplete && (
                  <div className="mode-context-line">
                    <span className="mode-context-tag">
                      {preferences.usageMode === "work" ? "Work" : "Personal"}
                    </span>
                    {preferences.usageMode === "work" && preferences.workFocus && (
                      <span>
                        {preferences.workFocus.length > 56
                          ? `${preferences.workFocus.slice(0, 56)}…`
                          : preferences.workFocus}
                      </span>
                    )}
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => setShowPrefs(true)}
                    >
                      Edit
                    </button>
                  </div>
                )}
              </div>

              {/* Plain Composer */}
              <div className="composer-card" data-tour="composer">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", marginBottom: "0.45rem", flexWrap: "wrap" }}>
                  <div className="mode-switch" data-tour="mode-switch" role="group" aria-label="Execution mode">
                    <button
                      type="button"
                      className={`mode-pill ${preferredMode === "all" ? "active" : ""}`}
                      onClick={() => setPreferredMode("all")}
                    >
                      Auto
                    </button>
                    <button
                      type="button"
                      className={`mode-pill mode-task ${preferredMode === "task" ? "active" : ""}`}
                      onClick={() => setPreferredMode("task")}
                    >
                      Task
                    </button>
                    <button
                      type="button"
                      className={`mode-pill mode-automation ${preferredMode === "automation" ? "active" : ""}`}
                      onClick={() => setPreferredMode("automation")}
                    >
                      Automation
                    </button>
                  </div>
                  <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                    {preferredMode === "task"
                      ? "Runs once"
                      : preferredMode === "automation"
                      ? "Runs on a schedule"
                      : "Auto-detect"}
                  </span>
                </div>

                <textarea
                  className="input-box"
                  placeholder={
                    preferredMode === "task"
                      ? "Draft replies to my latest 3 unread emails"
                      : preferredMode === "automation"
                      ? "Every morning at 8am, email me a summary of my unread emails"
                      : "Tell BrainDump what to do with Gmail, Calendar, or Sheets..."
                  }
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && input.trim()) {
                      handleSubmit(input);
                    }
                  }}
                />
                <div className="composer-footer">
                  <div className="composer-left">
                    <button
                      type="button"
                      className={`mic-btn ${isListening ? "listening" : ""}`}
                      onClick={handleToggleVoice}
                      title="Dictate your request"
                    >
                      <span>{isListening ? "Stop" : "Speak"}</span>
                    </button>
                    <span className="shortcut-hint">Cmd / Ctrl + Enter</span>
                  </div>
                  <button
                    className="btn btn-primary"
                    disabled={!input.trim()}
                    onClick={() => handleSubmit(input)}
                  >
                    {preferredMode === "task"
                      ? "Run Task"
                      : preferredMode === "automation"
                      ? "Build Automation"
                      : "Build"}
                  </button>
                </div>
              </div>

              {/* Ask what BrainDump can do */}
              <CapabilityAdvisor
                preferences={preferences}
                onSelectPrompt={(prompt, mode, runNow) => {
                  setPreferredMode(mode);
                  setInput(prompt);
                  if (runNow) {
                    handleSubmit(prompt, undefined, mode);
                  } else {
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }
                }}
                onOpenInbox={() => setTab("inbox")}
              />

              {/* Compact recent strip */}
              {savedAutomations.length > 0 && (
                <div className="section-block">
                  <div className="section-head">
                    <h2 style={{ fontSize: "0.86rem", color: "var(--text-muted)", fontWeight: 500 }}>
                      Recent
                    </h2>
                    <button
                      className="link-btn"
                      onClick={() => setTab("automations")}
                    >
                      View all ({savedAutomations.length})
                    </button>
                  </div>
                  <div className="auto-grid">
                    {savedAutomations.slice(0, 2).map((item) => (
                      <SavedAutomationCard
                        key={item.id}
                        item={item}
                        onOpen={() => handleOpenSaved(item)}
                        onQuickRun={() => executeRun(item, true)}
                        onTogglePause={() => handleTogglePause(item)}
                        onDelete={() => handleDeleteSaved(item.id)}
                      />
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {/* Phase: Loading */}
          {state.phase === "loading" && (
            <div className="loading">
              <div className="spinner" />
              <span>{loadingMessage}</span>
            </div>
          )}

          {/* Phase: Clarification */}
          {state.phase === "clarification" && (
            <ClarificationPhase
              state={state}
              onAnswer={(answer) => handleSubmit(state.originalInput, answer)}
              onBack={handleReset}
            />
          )}

          {/* Phase: Approval */}
          {state.phase === "preview" && (
            <PreviewPhase
              automation={state.automation}
              userEmail={session.user?.email}
              params={params}
              onParamChange={(key, value) =>
                setParams((prev) => ({ ...prev, [key]: value }))
              }
              onRefine={handleRefine}
              onApprove={() => executeRun(state.automation, false)}
              onDryRun={() => executeRun(state.automation, true)}
              onBack={handleReset}
            />
          )}

          {/* Phase: Running */}
          {state.phase === "running" && (
            <div className="loading">
              <div className="spinner" />
              <span>
                {getItemMode(state.automation) === "task"
                  ? "Running task steps..."
                  : "Executing automation steps..."}
              </span>
            </div>
          )}

          {/* Phase: Result with live animated Execution Trace + Smart Cards */}
          {state.phase === "result" && (
            <ResultView
              title={state.automation.title}
              mode={getItemMode(state.automation)}
              runResult={state.runResult}
              onApprove={() => executeRun(state.automation, false)}
              onFixWithAI={handleFixWithAI}
              onPromoteToAutomation={() =>
                handleRefine(
                  "Convert this one-time task into a recurring automation running every morning at 8am",
                  state.automation
                )
              }
              onFeedback={(rating, note) =>
                sendFeedback({
                  kind: "workflow_result",
                  rating,
                  mode: getItemMode(state.automation),
                  title: state.automation.title,
                  note,
                  prompt: state.automation.description,
                  blueprint: state.automation.blueprint,
                })
              }
              onEdit={() =>
                setState({ phase: "preview", automation: state.automation })
              }
              onReset={handleReset}
            />
          )}
        </>
      )}

      {showPrefs && (
        <PreferencesModal
          preferences={preferences}
          connections={connections}
          onDisconnectProvider={handleDisconnectProvider}
          onSave={(next) => {
            updatePreferences(next);
            setShowPrefs(false);
          }}
          onReset={() => {
            const tz =
              typeof Intl !== "undefined"
                ? Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
                : "UTC";
            memoryRef.current = EMPTY_MEMORY;
            try {
              localStorage.removeItem(memoryKey);
            } catch {
              // ignore
            }
            updatePreferences({ ...DEFAULT_USER_PREFERENCES, timezone: tz });
          }}
          onForgetHabit={handleForgetHabit}
          onReplayTour={handleStartTour}
          onClose={() => setShowPrefs(false)}
        />
      )}

      {showOnboarding && (
        <OnboardingModal
          initialMode={preferences.usageMode}
          initialFocus={preferences.workFocus}
          onComplete={({ usageMode, workFocus }) => {
            try {
              localStorage.setItem(onboardKey, "1");
            } catch {
              // ignore storage errors
            }
            updatePreferences({
              ...preferences,
              usageMode,
              workFocus,
              onboardingComplete: true,
            });
            setShowOnboarding(false);
            try {
              if (localStorage.getItem(tourKey) !== "1") {
                window.setTimeout(() => setShowTour(true), 240);
              }
            } catch {
              // ignore storage errors
            }
          }}
          onSkip={() => {
            try {
              localStorage.setItem(onboardKey, "1");
            } catch {
              // ignore storage errors
            }
            setShowOnboarding(false);
            try {
              if (localStorage.getItem(tourKey) !== "1") {
                window.setTimeout(() => setShowTour(true), 240);
              }
            } catch {
              // ignore storage errors
            }
          }}
        />
      )}

      {showFeedback && (
        <FeedbackModal
          onSubmit={handleSubmitWrittenFeedback}
          onClose={() => setShowFeedback(false)}
        />
      )}

      <SpotlightTour open={showTour} steps={tourSteps} onClose={handleCloseTour} />
    </div>
  );
}

// ─── User Memory & Preferences Modal ──────────────────────────

function PreferencesModal({
  preferences,
  connections,
  onDisconnectProvider,
  onSave,
  onReset,
  onForgetHabit,
  onReplayTour,
  onClose,
}: {
  preferences: UserPreferences;
  connections: ClientConnectionStatus | null;
  onDisconnectProvider: (provider: "google" | "microsoft") => Promise<void>;
  onSave: (next: UserPreferences) => void;
  onReset: () => void;
  onForgetHabit: (note: string) => void;
  onReplayTour: () => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<UserPreferences>(preferences);
  const [busyProvider, setBusyProvider] = useState<string | null>(null);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  return (
    <div className="prefs-backdrop" onClick={onClose}>
      <div className="prefs-modal" onClick={(e) => e.stopPropagation()}>
        <div className="card-header prefs-modal-head">
          <span className="card-title">Memory &amp; Preferences</span>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <p style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
          BrainDump uses these preferences to tailor every reply, summary, calendar event, and inbox question.
        </p>

        {connections && (
          <div className="prefs-field">
            <label>Connected accounts</label>
            <div className="conn-list">
              <div className="conn-row">
                <div className="conn-row-info">
                  <span className="conn-row-title">
                    Google
                    {connections.google.connected && (
                      <span className="badge badge-success">Connected</span>
                    )}
                  </span>
                  <span className="conn-row-sub">
                    {connections.google.connected
                      ? connections.google.email || "Gmail, Calendar & Sheets"
                      : "Gmail, Calendar & Sheets"}
                  </span>
                </div>
                {connections.google.connected ? (
                  connections.google.isPrimary ? (
                    <span className="badge badge-muted">Primary</span>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={busyProvider === "google"}
                      onClick={async () => {
                        setBusyProvider("google");
                        await onDisconnectProvider("google");
                        setBusyProvider(null);
                      }}
                    >
                      Disconnect
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    disabled={!connections.google.available}
                    onClick={() => {
                      window.location.href = "/api/connections/connect?provider=google";
                    }}
                  >
                    {connections.google.available ? "Connect" : "Not set up"}
                  </button>
                )}
              </div>

              <div className="conn-row">
                <div className="conn-row-info">
                  <span className="conn-row-title">
                    Microsoft
                    {connections.microsoft.connected && (
                      <span className="badge badge-success">Connected</span>
                    )}
                  </span>
                  <span className="conn-row-sub">
                    {connections.microsoft.connected
                      ? connections.microsoft.email || "Outlook Mail, Calendar & Excel"
                      : "Outlook Mail, Calendar & Excel (OneDrive)"}
                  </span>
                </div>
                {connections.microsoft.connected ? (
                  connections.microsoft.isPrimary ? (
                    <span className="badge badge-muted">Primary</span>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={busyProvider === "microsoft"}
                      onClick={async () => {
                        setBusyProvider("microsoft");
                        await onDisconnectProvider("microsoft");
                        setBusyProvider(null);
                      }}
                    >
                      Disconnect
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    disabled={!connections.microsoft.available}
                    title={
                      connections.microsoft.available
                        ? "Link Outlook Mail, Calendar, and Excel"
                        : "Add AZURE_AD_CLIENT_ID and AZURE_AD_CLIENT_SECRET to enable"
                    }
                    onClick={() => {
                      window.location.href = "/api/connections/connect?provider=microsoft";
                    }}
                  >
                    {connections.microsoft.available ? "Connect" : "Not set up"}
                  </button>
                )}
              </div>

              <div className="conn-row" style={{ opacity: 0.65 }}>
                <div className="conn-row-info">
                  <span className="conn-row-title">
                    Microsoft Teams
                    <span className="badge badge-muted">Coming soon</span>
                  </span>
                  <span className="conn-row-sub">
                    Will use the same Microsoft account to link Teams messages with Gmail &amp; Outlook.
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="prefs-field">
          <label>Using BrainDump for</label>
          <div className="mode-switch" role="group" aria-label="Usage mode">
            <button
              type="button"
              className={`mode-pill ${draft.usageMode === "personal" ? "active" : ""}`}
              onClick={() =>
                setDraft((prev) => ({
                  ...prev,
                  usageMode: "personal" as UsageMode,
                }))
              }
            >
              Personal
            </button>
            <button
              type="button"
              className={`mode-pill ${draft.usageMode === "work" ? "active" : ""}`}
              onClick={() =>
                setDraft((prev) => ({
                  ...prev,
                  usageMode: "work" as UsageMode,
                }))
              }
            >
              Work
            </button>
          </div>
        </div>

        {draft.usageMode === "work" && (
          <div className="prefs-field">
            <label htmlFor="pref-work-focus">What will you mainly use it for?</label>
            <textarea
              id="pref-work-focus"
              placeholder="e.g. Sales follow-ups, tracking inbound leads in Sheets, and booking demo calls."
              value={draft.workFocus}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, workFocus: e.target.value }))
              }
            />
          </div>
        )}

        <div className="prefs-field">
          <label htmlFor="pref-tone">Reply tone</label>
          <select
            id="pref-tone"
            value={draft.replyTone}
            onChange={(e) =>
              setDraft((prev) => ({ ...prev, replyTone: e.target.value as ReplyTone }))
            }
          >
            <option value="concise">Concise (default)</option>
            <option value="friendly">Friendly &amp; warm</option>
            <option value="formal">Formal &amp; executive</option>
            <option value="casual">Casual &amp; brief</option>
          </select>
        </div>

        <div className="prefs-field">
          <label htmlFor="pref-signoff">Email sign-off (optional)</label>
          <input
            id="pref-signoff"
            type="text"
            placeholder="e.g. Best, Alex"
            value={draft.signOff}
            onChange={(e) => setDraft((prev) => ({ ...prev, signOff: e.target.value }))}
          />
        </div>

        <div className="prefs-field">
          <label htmlFor="pref-newsletter">Newsletter default</label>
          <select
            id="pref-newsletter"
            value={draft.newsletterDefault}
            onChange={(e) =>
              setDraft((prev) => ({
                ...prev,
                newsletterDefault: e.target.value as NewsletterHabit,
              }))
            }
          >
            <option value="ask">Ask me every time</option>
            <option value="summarize">Always pull key takeaways first</option>
            <option value="archive">Lean toward archiving</option>
          </select>
        </div>

        <div className="prefs-field">
          <label htmlFor="pref-tz">Timezone (auto-detected)</label>
          <input
            id="pref-tz"
            type="text"
            value={draft.timezone}
            onChange={(e) => setDraft((prev) => ({ ...prev, timezone: e.target.value }))}
          />
        </div>

        <div className="prefs-field">
          <label htmlFor="pref-notes">Custom instructions</label>
          <textarea
            id="pref-notes"
            placeholder="e.g. Keep summaries to 3 bullets max. Skip automated promos."
            value={draft.customNotes}
            onChange={(e) => setDraft((prev) => ({ ...prev, customNotes: e.target.value }))}
          />
        </div>

        <div className="prefs-field">
          <label>Observed habits</label>
          {draft.learnedNotes.length === 0 ? (
            <p style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>
              BrainDump learns your preferences slowly as you archive, star, label, or reply in Inbox.
            </p>
          ) : (
            <div className="learned-pills">
              {draft.learnedNotes.map((note) => (
                <span
                  key={note}
                  className="badge badge-muted"
                  style={{ gap: "0.35rem", paddingRight: "0.35rem" }}
                >
                  <span>{note}</span>
                  <button
                    type="button"
                    onClick={() => {
                      onForgetHabit(note);
                      setDraft((prev) => ({
                        ...prev,
                        learnedNotes: prev.learnedNotes.filter((n) => n !== note),
                      }));
                    }}
                    aria-label={`Forget habit: ${note}`}
                    title="Forget this habit"
                    style={{
                      background: "none",
                      border: "none",
                      color: "var(--text-muted)",
                      cursor: "pointer",
                      fontSize: "0.8rem",
                      lineHeight: 1,
                      padding: 0,
                    }}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "0.75rem",
            flexWrap: "wrap",
            fontSize: "0.8rem",
          }}
        >
          <a href="/admin/feedback" className="link-btn">
            Review feedback &amp; learned examples →
          </a>
          <button type="button" className="link-btn" onClick={onReplayTour}>
            ? Replay tutorial
          </button>
        </div>

        <div className="submit-row" style={{ marginTop: "0.25rem", justifyContent: "space-between" }}>
          <button type="button" className="btn btn-danger btn-sm" onClick={onReset}>
            Reset memory
          </button>
          <div style={{ display: "inline-flex", gap: "0.5rem" }}>
            <button type="button" className="btn btn-outline btn-sm" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => onSave(draft)}>
              Save preferences
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Saved Task / Automation Card ─────────────────────────────

function SavedAutomationCard({
  item,
  onOpen,
  onQuickRun,
  onTogglePause,
  onDelete,
}: {
  item: SavedAutomation;
  onOpen: () => void;
  onQuickRun: () => void;
  onTogglePause: () => void;
  onDelete: () => void;
}) {
  const mode = getItemMode(item);
  const connectors = getUniqueConnectors(item.blueprint);
  const isScheduled = Boolean(
    item.schedule || item.scheduleLabel || item.blueprint?.trigger?.type === "cron"
  );
  const scheduleText =
    item.scheduleLabel ||
    (item.blueprint?.trigger?.type === "cron"
      ? item.blueprint.trigger.humanReadable
      : null);
  const nextRunText =
    item.status === "active" ? formatNextRun(item.nextRunAt) : null;
  const canTogglePause =
    mode === "automation" &&
    (item.status === "active" || item.status === "paused" || isScheduled);

  const badgeClass =
    item.status === "active"
      ? "badge-success"
      : item.status === "paused"
      ? "badge-muted"
      : item.status === "tested"
      ? "badge-dry-run"
      : item.status === "error"
      ? "badge-error"
      : "badge-muted";
  const badgeLabel =
    item.status === "active"
      ? mode === "task"
        ? "Ran"
        : "Live"
      : item.status === "paused"
      ? "Paused"
      : item.status === "tested"
      ? "Previewed"
      : item.status === "error"
      ? "Needs fix"
      : "Draft";

  return (
    <div className="auto-card">
      <div className="auto-card-top">
        <span className="auto-card-title">{item.title}</span>
        <div style={{ display: "inline-flex", gap: "0.3rem", flexShrink: 0 }}>
          <span className={`badge ${mode === "automation" ? "badge-automation" : "badge-task"}`}>
            {mode === "automation" ? "Auto" : "Task"}
          </span>
          <span className={`badge ${badgeClass}`}>{badgeLabel}</span>
        </div>
      </div>
      <p className="auto-card-desc">{item.description}</p>
      {scheduleText && (
        <div
          style={{
            fontSize: "0.75rem",
            color: "var(--text-muted)",
            marginBottom: "0.35rem",
          }}
        >
          {scheduleText}
          {item.status === "paused"
            ? " · Paused"
            : nextRunText
            ? ` · Next: ${nextRunText}`
            : ""}
        </div>
      )}
      <div className="auto-card-meta">
        {connectors.map((c) => (
          <span key={c} className={`flow-connector connector-${c}`}>
            {formatConnectorLabel(c)}
          </span>
        ))}
        <span>· {formatRelativeTime(item.lastRunAt)}</span>
        {item.runCount > 0 && <span>· {item.runCount} run{item.runCount === 1 ? "" : "s"}</span>}
      </div>
      <div className="auto-card-actions">
        <button className="btn btn-primary btn-sm" onClick={onQuickRun}>
          {mode === "automation" ? "Test" : "Run"}
        </button>
        {canTogglePause && (
          <button className="btn btn-outline btn-sm" onClick={onTogglePause}>
            {item.status === "paused" ? "Resume" : "Pause"}
          </button>
        )}
        <button className="btn btn-outline btn-sm" onClick={onOpen}>
          Open
        </button>
        <button className="btn btn-danger btn-sm" onClick={onDelete}>
          Delete
        </button>
      </div>
    </div>
  );
}

// ─── Clarification Phase ──────────────────────────────────────

function ClarificationPhase({
  state,
  onAnswer,
  onBack,
}: {
  state: Extract<AppState, { phase: "clarification" }>;
  onAnswer: (answer: string) => void;
  onBack: () => void;
}) {
  const [answer, setAnswer] = useState("");

  return (
    <div className="clarification">
      <p>{state.question}</p>
      {state.options && (
        <div style={{ display: "flex", gap: "0.5rem", marginBottom: "0.75rem", flexWrap: "wrap" }}>
          {state.options.map((opt) => (
            <button
              key={opt}
              className="btn btn-outline btn-sm"
              onClick={() => onAnswer(opt)}
            >
              {opt}
            </button>
          ))}
        </div>
      )}
      <div className="clarification-input">
        <input
          type="text"
          placeholder="Or type your answer..."
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && answer.trim()) onAnswer(answer);
          }}
        />
        <button
          className="btn btn-primary"
          disabled={!answer.trim()}
          onClick={() => onAnswer(answer)}
        >
          Answer
        </button>
      </div>
      <div style={{ marginTop: "0.75rem" }}>
        <button className="btn btn-outline btn-sm" onClick={onBack}>
          ← Start over
        </button>
      </div>
    </div>
  );
}

// ─── Approval Phase ───────────────────────────────────────────

function PreviewPhase({
  automation,
  userEmail,
  params,
  onParamChange,
  onRefine,
  onApprove,
  onDryRun,
  onBack,
}: {
  automation: AutomationPayload;
  userEmail?: string | null;
  params: Record<string, string>;
  onParamChange: (key: string, value: string) => void;
  onRefine: (refinement: string) => void;
  onApprove: () => void;
  onDryRun: () => void;
  onBack: () => void;
}) {
  const [showMore, setShowMore] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [refinement, setRefinement] = useState("");

  const mode = getItemMode(automation);
  const allPlaceholders = filterUserPlaceholders(automation.blueprint, automation.code);
  const usesAutoEmail = allPlaceholders.includes("user_email") && Boolean(userEmail);
  const editablePlaceholders = allPlaceholders.filter(
    (key) => !(key === "user_email" && userEmail)
  );
  const actions: Array<{ connector: string; operation: string }> =
    Array.isArray(automation.blueprint?.actions) ? automation.blueprint.actions : [];
  const hasSideEffects = actions.some((a) => SIDE_EFFECT_OPS.has(a.operation));
  const isCron = mode === "automation" && automation.blueprint?.trigger?.type === "cron";

  return (
    <div className="card">
      <div className="card-header">
        <span className="card-title">{automation.title}</span>
        <span className={`badge ${mode === "automation" ? "badge-automation" : "badge-task"}`}>
          {mode === "automation" ? "Automation" : "One-time Task"}
        </span>
      </div>

      <p className="card-description">{automation.description}</p>

      {isCron && automation.blueprint?.trigger?.type === "cron" && (
        <p style={{ fontSize: "0.82rem", color: "var(--text-muted)", marginBottom: "0.85rem" }}>
          <strong style={{ color: "var(--text)" }}>Schedule: </strong>
          {automation.blueprint.trigger.humanReadable}
          {formatNextRun(automation.nextRunAt) ? ` · next ${formatNextRun(automation.nextRunAt)}` : ""}
        </p>
      )}

      <strong style={{ fontSize: "0.78rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.04em" }}>
        Ready to run ({actions.length} {actions.length === 1 ? "step" : "steps"})
      </strong>
      <div className="flow-list" style={{ marginTop: "0.45rem" }}>
        {actions.map((action, i) => (
          <div key={i} className="flow-step">
            <span className="flow-index">{i + 1}</span>
            <span className={`flow-connector connector-${action.connector}`}>
              {formatConnectorLabel(action.connector)}
            </span>
            <span>{formatOperationLabel(action.operation)}</span>
          </div>
        ))}
      </div>

      {usesAutoEmail && (
        <p className="auto-param-note">
          Using <strong>{userEmail}</strong> automatically for your email.
        </p>
      )}

      {editablePlaceholders.length > 0 && (
        <div style={{ marginTop: "1rem" }}>
          <strong
            style={{
              display: "block",
              fontSize: "0.85rem",
              color: "var(--text)",
              marginBottom: "0.35rem",
            }}
          >
            Quick details needed
          </strong>
          <div style={{ display: "grid", gap: "0.7rem" }}>
            {editablePlaceholders.map((key) => {
              const info = describeParameter(key, automation.blueprint);
              return (
                <div key={key}>
                  <label
                    className="param-label"
                    htmlFor={`param-${key}`}
                    style={{ fontWeight: 600, color: "var(--text)", fontSize: "0.82rem" }}
                  >
                    {info.label}
                  </label>
                  {info.description && (
                    <p
                      style={{
                        fontSize: "0.75rem",
                        color: "var(--text-muted)",
                        margin: "0.1rem 0 0.3rem",
                      }}
                    >
                      {info.description}
                    </p>
                  )}
                  <div className="clarification-input">
                    <input
                      id={`param-${key}`}
                      type="text"
                      placeholder={info.example}
                      value={params[key] ?? ""}
                      onChange={(e) => onParamChange(key, e.target.value)}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {hasSideEffects && (
        <div className="safety-note" style={{ marginTop: "0.9rem" }}>
          {isCron
            ? "Runs once right now and saves the schedule. Nothing changes in your connected account until you approve."
            : "Nothing changes in your connected account until you click Approve & run."}
        </div>
      )}

      <div className="submit-row" style={{ marginTop: "1.1rem", alignItems: "center", flexWrap: "wrap", gap: "0.5rem" }}>
        <button className="btn btn-outline" onClick={onBack}>
          ← Back
        </button>
        <div style={{ display: "inline-flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={onDryRun}
            title="Test with sample data without touching your real account"
          >
            Sample run
          </button>
          <button className="btn btn-primary" onClick={onApprove}>
            {isCron ? "Approve & activate" : "Approve & run"}
          </button>
        </div>
      </div>

      <div style={{ marginTop: "0.95rem", borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: "0.7rem" }}>
        <button
          type="button"
          className="code-toggle"
          onClick={() => setShowMore((v) => !v)}
        >
          {showMore ? "▾" : "▸"} Tweak plan or view code
        </button>

        {showMore && (
          <div style={{ marginTop: "0.75rem", display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            <div className="refine-row" style={{ marginTop: 0 }}>
              <input
                type="text"
                placeholder={
                  mode === "task"
                    ? 'e.g. "limit to 3 emails" or "make this daily at 8am"'
                    : 'e.g. "run once right now" or "skip newsletters"'
                }
                value={refinement}
                onChange={(e) => setRefinement(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && refinement.trim()) {
                    onRefine(refinement);
                    setRefinement("");
                  }
                }}
              />
              <button
                className="btn btn-outline"
                disabled={!refinement.trim()}
                onClick={() => {
                  onRefine(refinement);
                  setRefinement("");
                }}
              >
                Update
              </button>
            </div>

            <div>
              <button
                type="button"
                className="code-toggle"
                onClick={() => setShowCode((v) => !v)}
              >
                {showCode ? "▾" : "▸"} View generated code (JavaScript)
              </button>
              {showCode && (
                <pre className="code-block" style={{ marginTop: "0.5rem" }}>
                  <code>{automation.code}</code>
                </pre>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
