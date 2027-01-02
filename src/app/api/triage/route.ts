/**
 * POST /api/triage
 * ────────────────
 * Interactive Inbox scanner:
 * Fetches recent or unread emails (full bodies), runs a single batched Gemini
 * call to categorize each email, distill 2-3 key bullet points, ask a short
 * conversational question ("what do you want to do?"), and propose tailored
 * one-click actions (archive, draft reply, add to calendar, log to sheet, etc.).
 */

import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { createGmailHelpers, type EmailDetail } from "@/lib/connectors/gmail";
import { createOutlookMailHelpers } from "@/lib/connectors/microsoft-mail";
import { resolveConnections } from "@/lib/connections";
import { generateJSON } from "@/lib/gemini";
import { buildPreferenceInstruction, sanitizePreferences } from "@/lib/preferences";
import { formatFeedbackGuidanceBlock, getRecentFeedbackGuidance } from "@/lib/learning";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export type TriageCategory =
  | "newsletter"
  | "invoice"
  | "meeting"
  | "urgent"
  | "client"
  | "receipt"
  | "outreach"
  | "update"
  | "other";

export type TriageActionType =
  | "archive"
  | "unarchive"
  | "trash"
  | "untrash"
  | "mark_read"
  | "mark_unread"
  | "star"
  | "unstar"
  | "label"
  | "forward"
  | "extract_tasks"
  | "translate"
  | "draft_reply"
  | "create_event"
  | "log_sheet"
  | "deep_summary"
  | "skip";

export interface TriageSuggestedAction {
  id: string;
  label: string;
  type: TriageActionType;
  instruction?: string;
}

export interface TriageItem {
  id: string;
  threadId: string;
  provider?: "google" | "microsoft";
  from: string;
  subject: string;
  date: string;
  messageIdHeader?: string;
  snippet: string;
  body: string;
  category: TriageCategory;
  priority: "high" | "medium" | "low";
  summary: string[];
  question: string;
  suggestedActions: TriageSuggestedAction[];
}

interface GeminiTriageResult {
  items: Array<{
    id: string;
    category?: TriageCategory;
    priority?: "high" | "medium" | "low";
    summary?: string[];
    question?: string;
    suggestedActions?: TriageSuggestedAction[];
  }>;
}

const VALID_CATEGORIES = new Set<string>([
  "newsletter",
  "invoice",
  "meeting",
  "urgent",
  "client",
  "receipt",
  "outreach",
  "update",
  "other",
]);

const VALID_ACTIONS = new Set<string>([
  "archive",
  "trash",
  "mark_read",
  "star",
  "label",
  "extract_tasks",
  "draft_reply",
  "create_event",
  "log_sheet",
  "deep_summary",
  "skip",
]);

function fallbackForEmail(email: {
  id: string;
  subject: string;
  snippet: string;
  body: string;
}): {
  category: TriageCategory;
  priority: "high" | "medium" | "low";
  summary: string[];
  question: string;
  suggestedActions: TriageSuggestedAction[];
} {
  const text = `${email.subject} ${email.snippet} ${email.body}`.toLowerCase();
  if (/unsubscribe|newsletter|dispatch|digest/.test(text)) {
    return {
      category: "newsletter",
      priority: "low",
      summary: [email.snippet || "Newsletter / digest email."],
      question: "Interested in this issue, or should I archive or trash it?",
      suggestedActions: [
        { id: "deep", label: "Key takeaways", type: "deep_summary", instruction: "Give me the 3 best points from this newsletter." },
        { id: "arch", label: "Archive", type: "archive" },
        { id: "label", label: "Label Newsletters", type: "label", instruction: "Newsletters" },
      ],
    };
  }
  if (/invoice|amount due|wire|payment due/.test(text)) {
    return {
      category: "invoice",
      priority: "medium",
      summary: [email.snippet || "Invoice received."],
      question: "Want to log this invoice to a Sheet or label it Finance?",
      suggestedActions: [
        { id: "sheet", label: "Log to Sheet", type: "log_sheet", instruction: "Extract vendor, invoice number, amount, currency, and due date." },
        { id: "label", label: "Label Finance", type: "label", instruction: "Finance" },
        { id: "reply", label: "Acknowledge", type: "draft_reply", instruction: "Draft a brief confirmation that we received the invoice." },
      ],
    };
  }
  return {
    category: "other",
    priority: "medium",
    summary: [email.snippet || "Email ready for review."],
    question: "What would you like me to do with this email?",
    suggestedActions: [
      { id: "reply", label: "Draft reply", type: "draft_reply" },
      { id: "tasks", label: "Action items", type: "extract_tasks" },
      { id: "arch", label: "Archive", type: "archive" },
    ],
  };
}

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.userId) {
      return NextResponse.json(
        { error: "Not authenticated. Please sign in again." },
        { status: 401 }
      );
    }

    const connections = await resolveConnections(session);
    if (!connections.google && !connections.microsoft) {
      return NextResponse.json(
        { error: "No Google or Microsoft account connected. Please sign in again." },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const scope = body.scope === "recent" ? "recent" : "unread";
    const maxResults = Math.min(Math.max(Number(body.maxResults) || 6, 1), 8);
    const prefs = sanitizePreferences(body.preferences);
    const prefBlock = buildPreferenceInstruction(prefs);

    type ProviderEmail = EmailDetail & { provider: "google" | "microsoft" };
    const fetchers: Array<Promise<ProviderEmail[]>> = [];
    const bothConnected = Boolean(connections.google && connections.microsoft);
    const perProviderMax = bothConnected
      ? Math.max(3, Math.ceil(maxResults / 2))
      : maxResults;

    if (connections.google) {
      const gmail = createGmailHelpers(connections.google.accessToken, false);
      fetchers.push(
        (async () => {
          const summaries =
            scope === "recent"
              ? await gmail.listRecent(perProviderMax)
              : await gmail.searchEmails("is:unread", perProviderMax);
          const details = await Promise.all(
            summaries.map((s) => gmail.getEmail(s.id))
          );
          return details.map((d) => ({ ...d, provider: "google" as const }));
        })().catch((err) => {
          console.warn("[triage] Gmail fetch error:", err);
          return [] as ProviderEmail[];
        })
      );
    }

    if (connections.microsoft) {
      const outlook = createOutlookMailHelpers(
        connections.microsoft.accessToken,
        false
      );
      fetchers.push(
        (async () => {
          const summaries =
            scope === "recent"
              ? await outlook.listRecent(perProviderMax)
              : await outlook.searchEmails("is:unread", perProviderMax);
          const details = await Promise.all(
            summaries.map((s) => outlook.getEmail(s.id))
          );
          return details.map((d) => ({ ...d, provider: "microsoft" as const }));
        })().catch((err) => {
          console.warn("[triage] Outlook fetch error:", err);
          return [] as ProviderEmail[];
        })
      );
    }

    const batches = await Promise.all(fetchers);
    const emails: ProviderEmail[] = batches
      .flat()
      .sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime())
      .slice(0, maxResults);

    if (emails.length === 0) {
      return NextResponse.json({ items: [], scope });
    }

    const compactForPrompt = emails.map((e) => ({
      id: e.id,
      provider: e.provider === "microsoft" ? "outlook" : "gmail",
      from: e.from,
      subject: e.subject,
      date: e.date,
      body: (e.body || e.snippet || "").slice(0, 1200),
    }));

    const prompt = [
      "Analyze each email below for an interactive inbox assistant.",
      "For EVERY email, return:",
      '- "id": exact email id',
      '- "category": one of newsletter, invoice, meeting, urgent, client, receipt, outreach, update, other',
      '- "priority": "high" | "medium" | "low"',
      '- "summary": array of 2 to 3 crisp, informative bullet points highlighting the best/most important facts (amounts, dates, deadlines, topics, or asks — NOT generic filler)',
      '- "question": ONE short, friendly conversational sentence asking the user what they want to do (tailored to the email! For example, for a newsletter: "Interested in the agent updates here, or should I archive it?"; for an invoice: "Want me to log this $1,250 invoice to a Sheet or draft a reply?"; for a meeting: "Want to add Tue 2pm to your calendar or reply suggesting another time?")',
      '- "suggestedActions": 3 tailored quick actions, each with { id, label (2-3 words max), type ("archive" | "trash" | "mark_read" | "star" | "label" | "extract_tasks" | "draft_reply" | "create_event" | "log_sheet" | "deep_summary" | "skip"), instruction? }',
      "  * Note: the UI already shows a Trash button on every card, so only include 'trash' in suggestedActions when it's clearly spam/promo/unwanted outreach.",
      "  * For 'label', set instruction to a short Gmail label name (e.g. 'Finance', 'Newsletters', 'Travel', 'Recruiting').",
      "  * NEVER suggest draft_reply for newsletters or receipts!",
      "  * For newsletters, suggest deep_summary ('Key takeaways'), archive ('Archive'), mark_read ('Mark read').",
      "  * For invoices/receipts, suggest log_sheet ('Log to Sheet'), label ('Label Finance'), archive ('Archive').",
      "  * For meetings, suggest create_event ('Add to Calendar'), draft_reply ('Draft reply'), star ('Star').",
      "  * For urgent/client/updates, suggest draft_reply ('Draft reply'), extract_tasks ('Action items'), star ('Star').",
      "  * For outreach/recruiting, suggest draft_reply ('Draft reply'), deep_summary ('Details'), trash ('Trash').",
      "",
      'Output JSON format: { "items": [ ... ] }',
      "",
      "Emails:",
      JSON.stringify(compactForPrompt, null, 2),
    ].join("\n");

    const feedbackBlock = formatFeedbackGuidanceBlock(
      await getRecentFeedbackGuidance(session.userId, 5)
    );
    let analysisMap = new Map<string, GeminiTriageResult["items"][number]>();
    try {
      const parsed = await generateJSON<GeminiTriageResult>(prompt, {
        systemInstruction: [
          "You are BrainDump's interactive inbox assistant. Be sharp, concise, and genuinely helpful. Return valid JSON only.",
          prefBlock,
          ...(feedbackBlock ? [feedbackBlock] : []),
        ].join("\n\n"),
      });
      if (Array.isArray(parsed?.items)) {
        for (const row of parsed.items) {
          if (row?.id) analysisMap.set(row.id, row);
        }
      }
    } catch (aiErr) {
      console.warn("[triage] Gemini analysis fallback:", aiErr);
    }

    const items: TriageItem[] = emails.map((email) => {
      const ai = analysisMap.get(email.id);
      const fb = fallbackForEmail(email);

      const category: TriageCategory =
        ai?.category && VALID_CATEGORIES.has(ai.category) ? ai.category : fb.category;

      const priority: "high" | "medium" | "low" =
        ai?.priority === "high" || ai?.priority === "medium" || ai?.priority === "low"
          ? ai.priority
          : fb.priority;

      const summary =
        Array.isArray(ai?.summary) && ai.summary.length > 0
          ? ai.summary.slice(0, 3).map((s) => String(s))
          : fb.summary;

      const question =
        typeof ai?.question === "string" && ai.question.trim()
          ? ai.question.trim()
          : fb.question;

      const cleanedActions = Array.isArray(ai?.suggestedActions)
        ? ai.suggestedActions
            .filter((a) => a && typeof a.label === "string" && VALID_ACTIONS.has(a.type))
            .slice(0, 4)
            .map((a, idx) => ({
              id: a.id || `act-${idx}`,
              label: a.label.slice(0, 28),
              type: a.type,
              instruction: typeof a.instruction === "string" ? a.instruction : undefined,
            }))
        : [];

      return {
        id: email.id,
        threadId: email.threadId,
        provider: email.provider,
        from: email.from,
        subject: email.subject,
        date: email.date,
        messageIdHeader: email.messageIdHeader,
        snippet: email.snippet,
        body: email.body,
        category,
        priority,
        summary,
        question,
        suggestedActions: cleanedActions.length > 0 ? cleanedActions : fb.suggestedActions,
      };
    });

    return NextResponse.json({ items, scope });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("Triage error:", error);
    return NextResponse.json(
      { error: "Failed to scan inbox.", details: message },
      { status: 500 }
    );
  }
}
