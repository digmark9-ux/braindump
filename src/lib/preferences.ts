/**
 * User Preferences & Memory
 * ─────────────────────────
 * Lightweight per-user memory (reply tone, sign-off, newsletter habit,
 * custom instructions, and detected browser timezone). Stored in localStorage
 * for zero-DB deployments and passed to API routes on each request.
 */

export type ReplyTone = "concise" | "friendly" | "formal" | "casual";
export type NewsletterHabit = "ask" | "summarize" | "archive";

export interface UserPreferences {
  replyTone: ReplyTone;
  signOff: string;
  newsletterDefault: NewsletterHabit;
  customNotes: string;
  timezone: string;
  /** Lightweight learned signals from tester actions (e.g. newsletter archives). */
  learnedNotes: string[];
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  replyTone: "concise",
  signOff: "",
  newsletterDefault: "ask",
  customNotes: "",
  timezone: "UTC",
  learnedNotes: [],
};

export function sanitizePreferences(raw: unknown): UserPreferences {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_USER_PREFERENCES };
  }
  const obj = raw as Record<string, unknown>;
  const replyTone: ReplyTone =
    obj.replyTone === "friendly" ||
    obj.replyTone === "formal" ||
    obj.replyTone === "casual" ||
    obj.replyTone === "concise"
      ? obj.replyTone
      : "concise";

  const newsletterDefault: NewsletterHabit =
    obj.newsletterDefault === "summarize" ||
    obj.newsletterDefault === "archive" ||
    obj.newsletterDefault === "ask"
      ? obj.newsletterDefault
      : "ask";

  const signOff = typeof obj.signOff === "string" ? obj.signOff.trim().slice(0, 80) : "";
  const customNotes =
    typeof obj.customNotes === "string" ? obj.customNotes.trim().slice(0, 500) : "";
  const timezone =
    typeof obj.timezone === "string" && obj.timezone.trim()
      ? obj.timezone.trim().slice(0, 64)
      : "UTC";
  const learnedNotes = Array.isArray(obj.learnedNotes)
    ? obj.learnedNotes
        .filter((n): n is string => typeof n === "string" && n.trim().length > 0)
        .map((n) => n.trim().slice(0, 120))
        .slice(0, 6)
    : [];

  return {
    replyTone,
    signOff,
    newsletterDefault,
    customNotes,
    timezone,
    learnedNotes,
  };
}

export function buildPreferenceInstruction(raw?: Partial<UserPreferences> | null): string {
  const prefs = sanitizePreferences(raw);
  const lines: string[] = [
    `Preferred reply tone: ${prefs.replyTone}.`,
    `User timezone: ${prefs.timezone}.`,
  ];

  if (prefs.signOff) {
    lines.push(`Sign off email replies with: "${prefs.signOff}".`);
  }
  if (prefs.newsletterDefault === "archive") {
    lines.push("Default newsletter preference: lean toward archiving unless clearly important.");
  } else if (prefs.newsletterDefault === "summarize") {
    lines.push("Default newsletter preference: highlight key takeaways first before archiving.");
  }
  if (prefs.customNotes) {
    lines.push(`User instructions: ${prefs.customNotes}`);
  }
  if (prefs.learnedNotes.length > 0) {
    lines.push(`Observed user habits: ${prefs.learnedNotes.join("; ")}.`);
  }

  return lines.join("\n");
}
