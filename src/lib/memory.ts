/**
 * Behavioral Memory Engine
 * ────────────────────────
 * Learns a user's habits slowly and transparently from real actions — without
 * extra LLM calls and without ever storing raw email bodies.
 *
 * Stored per user in localStorage (synced into preferences.learnedNotes and
 * Postgres when DATABASE_URL is configured). Every learned habit is visible
 * and removable in Preferences.
 */

export interface MemoryCounters {
  /** e.g. "archive:newsletter" -> 2 */
  categoryActions: Record<string, number>;
  /** e.g. "archive:substack.com" or "prioritize:acme.com" -> 2 */
  domainActions: Record<string, number>;
  /** e.g. "Finance" -> 3 */
  labelsUsed: Record<string, number>;
  /** e.g. "task" / "automation" / "refine" -> count */
  workflowCounts: Record<string, number>;
  /** Habits explicitly dismissed/forgotten by the user so they aren't re-added. */
  dismissed: string[];
}

export const EMPTY_MEMORY: MemoryCounters = {
  categoryActions: {},
  domainActions: {},
  labelsUsed: {},
  workflowCounts: {},
  dismissed: [],
};

const GENERIC_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "yahoo.com",
  "icloud.com",
  "me.com",
  "proton.me",
  "protonmail.com",
  "aol.com",
]);

const MAX_KEYS = 40;
const HABIT_THRESHOLD = 2;

export function extractSenderDomain(from: string): string | null {
  const match = String(from ?? "").match(/@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
  if (!match) return null;
  const domain = match[1].toLowerCase().replace(/^www\./, "");
  if (GENERIC_DOMAINS.has(domain)) return null;
  return domain;
}

export function sanitizeMemory(raw: unknown): MemoryCounters {
  if (!raw || typeof raw !== "object") {
    return {
      categoryActions: {},
      domainActions: {},
      labelsUsed: {},
      workflowCounts: {},
      dismissed: [],
    };
  }
  const obj = raw as Record<string, unknown>;
  const cleanMap = (value: unknown): Record<string, number> => {
    if (!value || typeof value !== "object") return {};
    const out: Record<string, number> = {};
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => typeof v === "number" && Number.isFinite(v) && v > 0)
      .sort((a, b) => (b[1] as number) - (a[1] as number))
      .slice(0, MAX_KEYS);
    for (const [k, v] of entries) {
      out[k.slice(0, 80)] = Math.min(999, Math.floor(v as number));
    }
    return out;
  };

  return {
    categoryActions: cleanMap(obj.categoryActions),
    domainActions: cleanMap(obj.domainActions),
    labelsUsed: cleanMap(obj.labelsUsed),
    workflowCounts: cleanMap(obj.workflowCounts),
    dismissed: Array.isArray(obj.dismissed)
      ? obj.dismissed
          .filter((d): d is string => typeof d === "string" && d.trim().length > 0)
          .slice(0, 30)
      : [],
  };
}

function adjustCount(map: Record<string, number>, key: string, delta: number) {
  const next = (map[key] ?? 0) + delta;
  if (next <= 0) {
    delete map[key];
  } else {
    map[key] = Math.min(999, next);
  }
}

export interface InboxMemoryEvent {
  actionType: string;
  category: string;
  from: string;
  label?: string;
}

/**
 * Record an Inbox action (or undo it cleanly) and return:
 * - updated counters
 * - any newly unlocked habit note (so the UI can show a subtle "Learned: ..." line)
 */
export function recordInboxAction(
  current: MemoryCounters,
  event: InboxMemoryEvent
): { next: MemoryCounters; learned: string | null } {
  const next: MemoryCounters = {
    categoryActions: { ...current.categoryActions },
    domainActions: { ...current.domainActions },
    labelsUsed: { ...current.labelsUsed },
    workflowCounts: { ...current.workflowCounts },
    dismissed: [...current.dismissed],
  };

  const beforeNotes = new Set(deriveLearnedNotes(current));
  const domain = extractSenderDomain(event.from);
  const cat = String(event.category || "other").toLowerCase();

  switch (event.actionType) {
    case "archive":
      adjustCount(next.categoryActions, `archive:${cat}`, 1);
      if (domain) adjustCount(next.domainActions, `dismiss:${domain}`, 1);
      break;
    case "unarchive":
      adjustCount(next.categoryActions, `archive:${cat}`, -1);
      if (domain) adjustCount(next.domainActions, `dismiss:${domain}`, -1);
      break;
    case "trash":
      adjustCount(next.categoryActions, `trash:${cat}`, 1);
      if (domain) adjustCount(next.domainActions, `dismiss:${domain}`, 1);
      break;
    case "untrash":
      adjustCount(next.categoryActions, `trash:${cat}`, -1);
      if (domain) adjustCount(next.domainActions, `dismiss:${domain}`, -1);
      break;
    case "star":
      adjustCount(next.categoryActions, `star:${cat}`, 1);
      if (domain) adjustCount(next.domainActions, `prioritize:${domain}`, 1);
      break;
    case "unstar":
      adjustCount(next.categoryActions, `star:${cat}`, -1);
      if (domain) adjustCount(next.domainActions, `prioritize:${domain}`, -1);
      break;
    case "draft_reply":
      adjustCount(next.categoryActions, `reply:${cat}`, 1);
      if (domain) adjustCount(next.domainActions, `prioritize:${domain}`, 1);
      break;
    case "log_sheet":
      adjustCount(next.categoryActions, `sheet:${cat}`, 1);
      break;
    case "extract_tasks":
      adjustCount(next.categoryActions, `tasks:${cat}`, 1);
      break;
    case "label":
      if (event.label?.trim()) {
        adjustCount(next.labelsUsed, event.label.trim().slice(0, 32), 1);
      }
      break;
    default:
      break;
  }

  const afterNotes = deriveLearnedNotes(next);
  const learned = afterNotes.find((note) => !beforeNotes.has(note)) ?? null;
  return { next: sanitizeMemory(next), learned };
}

export function recordWorkflowAction(
  current: MemoryCounters,
  kind: "task" | "automation" | "refine"
): { next: MemoryCounters; learned: string | null } {
  const beforeNotes = new Set(deriveLearnedNotes(current));
  const next: MemoryCounters = {
    categoryActions: { ...current.categoryActions },
    domainActions: { ...current.domainActions },
    labelsUsed: { ...current.labelsUsed },
    workflowCounts: { ...current.workflowCounts },
    dismissed: [...current.dismissed],
  };
  adjustCount(next.workflowCounts, kind, 1);
  const afterNotes = deriveLearnedNotes(next);
  const learned = afterNotes.find((note) => !beforeNotes.has(note)) ?? null;
  return { next: sanitizeMemory(next), learned };
}

export function dismissHabit(current: MemoryCounters, note: string): MemoryCounters {
  const dismissed = Array.from(new Set([note, ...current.dismissed])).slice(0, 30);
  return { ...current, dismissed };
}

/**
 * Derive up to 6 concise, high-signal habit notes from counters, excluding any
 * habit the user explicitly dismissed/forgot.
 */
export function deriveLearnedNotes(memory: MemoryCounters): string[] {
  const dismissed = new Set(memory.dismissed);
  const candidates: Array<{ score: number; note: string }> = [];

  const push = (score: number, note: string) => {
    if (score < HABIT_THRESHOLD || dismissed.has(note)) return;
    candidates.push({ score, note });
  };

  // Domain habits (highest signal — actually feels personal!)
  for (const [key, count] of Object.entries(memory.domainActions)) {
    const [verb, domain] = key.split(":");
    if (!domain) continue;
    if (verb === "prioritize") {
      push(count + 1, `Prioritizes emails from ${domain}`);
    } else if (verb === "dismiss") {
      push(count, `Usually clears emails from ${domain}`);
    }
  }

  // Category habits
  for (const [key, count] of Object.entries(memory.categoryActions)) {
    const [verb, cat] = key.split(":");
    if (!cat) continue;
    const plural =
      cat === "newsletter"
        ? "newsletters"
        : cat === "invoice"
        ? "invoices"
        : cat === "meeting"
        ? "meeting emails"
        : cat === "receipt"
        ? "receipts"
        : `${cat} emails`;
    if (verb === "archive") push(count, `Usually archives ${plural} after skimming`);
    if (verb === "trash") push(count, `Usually trashes ${plural}`);
    if (verb === "sheet") push(count + 0.5, `Prefers logging ${plural} to Google Sheets`);
    if (verb === "star") push(count, `Stars ${plural} for follow-up`);
    if (verb === "reply") push(count, `Frequently drafts replies to ${plural}`);
    if (verb === "tasks") push(count, `Extracts action items from ${plural}`);
  }

  // Label habits
  const frequentLabels = Object.entries(memory.labelsUsed)
    .filter(([, count]) => count >= HABIT_THRESHOLD)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name]) => name);
  if (frequentLabels.length > 0) {
    const total = frequentLabels.reduce((sum, l) => sum + (memory.labelsUsed[l] ?? 0), 0);
    push(total, `Uses Gmail labels like ${frequentLabels.join(", ")}`);
  }

  // Workflow preference
  const autoCount = memory.workflowCounts.automation ?? 0;
  const taskCount = memory.workflowCounts.task ?? 0;
  if (autoCount >= 3 && autoCount >= taskCount) {
    push(autoCount, "Often builds recurring scheduled automations");
  }

  return candidates
    .sort((a, b) => b.score - a.score)
    .map((c) => c.note)
    .slice(0, 6);
}
