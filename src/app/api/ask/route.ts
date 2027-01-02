/**
 * POST /api/ask
 * ─────────────
 * Capability Advisor endpoint: answers "What can you do?" and "Can you do X?"
 * grounded strictly in CONNECTOR_ACTIONS so BrainDump never promises features
 * it does not support yet. Logs anonymized "capability_gap" signals to Feedback
 * when Postgres is configured so testers reveal what to build next.
 */

import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { generateJSON } from "@/lib/gemini";
import { CONNECTOR_ACTIONS } from "@/lib/prompts/blueprint";
import { prisma } from "@/lib/db";
import {
  formatFeedbackGuidanceBlock,
  getRecentFeedbackGuidance,
  sanitizePromptText,
} from "@/lib/learning";
import { buildPreferenceInstruction } from "@/lib/preferences";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export interface AdvisorSuggestion {
  label: string;
  prompt: string;
  mode: "task" | "automation";
}

export interface AdvisorResponse {
  support: "yes" | "partial" | "no";
  headline: string;
  explanation: string;
  capabilities?: string[];
  suggestions: AdvisorSuggestion[];
}

const CAPABILITY_SUMMARY = Object.entries(CONNECTOR_ACTIONS)
  .map(([connector, info]) => `- ${connector}: ${info.description} (${info.operations.join(", ")})`)
  .join("\n");

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.userId) {
      return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const rawQuestion = typeof body.question === "string" ? body.question.trim() : "";
    if (!rawQuestion) {
      return NextResponse.json(
        { error: "Ask a question about what BrainDump can do." },
        { status: 400 }
      );
    }

    const question = rawQuestion.slice(0, 400);
    const prefBlock = buildPreferenceInstruction(body.preferences);
    const feedbackBlock = formatFeedbackGuidanceBlock(
      await getRecentFeedbackGuidance(session.userId, 5)
    );

    const systemInstruction = [
      "You are the BrainDump capability advisor.",
      "Answer strictly based on what BrainDump actually supports RIGHT NOW — never invent integrations.",
      "",
      "User context (tailor suggestions to this):",
      prefBlock,
      ...(feedbackBlock ? ["", feedbackBlock] : []),
      "",
      "Supported connectors & capabilities:",
      CAPABILITY_SUMMARY,
      "- Multi-provider accounts: users can connect Google (Gmail, Google Calendar, Google Sheets), Microsoft (Outlook Mail, Outlook Calendar, Excel on OneDrive), OR BOTH at the same time — Interactive Inbox merges Gmail and Outlook into one unified view.",
      "- Scheduling: recurring cron automations (daily/weekly/interval) with Pause/Resume and timezone awareness (when Postgres & cron are enabled).",
      "- Interactive Inbox tab: AI summarizes unread/recent emails from Gmail and/or Outlook, asks what to do, and executes one-click archive, trash (recoverable delete with Undo), star/flag, mark read, label/category, forward, translate, extract action items, draft threaded reply, create calendar event, or log to Sheet/Excel.",
      "- Safety: Dry Run previews every step with sample data before touching the user's real Google or Microsoft account.",
      "",
      "Planned / coming soon (be honest and return support: \"no\" or \"partial\"):",
      "- Microsoft Teams messages (planned on the same Microsoft account connection — will link Teams chats with Gmail and Outlook later).",
      "",
      "NOT supported yet (be honest and return support: \"no\" or \"partial\"):",
      "- Permanent email wipeout (only safe Trash / Deleted Items), Google Drive / OneDrive PDF parsing, Slack, Discord, WhatsApp, SMS, Notion, GitHub, Jira, Trello, X/Twitter, Instagram, payments, or browsing arbitrary websites.",
      "",
      "Style rules:",
      "- Plain, calm, direct English. No emojis. No marketing hype.",
      "- Short answers: headline (<= 8 words), explanation (1-2 short sentences).",
      "- Always return 1 to 3 concrete, ready-to-run suggestions when support is 'yes' or 'partial' (or the closest supported alternative when 'no').",
      "- Do NOT include technical operation names like gmail.ensure_label or JSON snippets.",
    ].join("\n");

    const prompt = [
      `User question: "${question}"`,
      "",
      "Return valid JSON in this exact shape:",
      "{",
      '  "support": "yes" | "partial" | "no",',
      '  "headline": "Short direct verdict (e.g. Yes, I can do that)",',
      '  "explanation": "1-2 short plain-English sentences answering their question directly.",',
      '  "capabilities": ["Optional 3-5 short plain bullet lines if the user asked broadly what you can do"],',
      '  "suggestions": [',
      '    { "label": "Short 2-4 word button label", "prompt": "Ready-to-run plain-English command", "mode": "task" | "automation" }',
      "  ]",
      "}",
    ].join("\n");

    const parsed = await generateJSON<Partial<AdvisorResponse>>(prompt, {
      systemInstruction,
    });

    const support: AdvisorResponse["support"] =
      parsed.support === "partial" || parsed.support === "no" ? parsed.support : "yes";

    const suggestions: AdvisorSuggestion[] = Array.isArray(parsed.suggestions)
      ? parsed.suggestions
          .filter(
            (s): s is AdvisorSuggestion =>
              Boolean(s && typeof s.label === "string" && typeof s.prompt === "string")
          )
          .slice(0, 3)
          .map((s) => ({
            label: s.label.trim().slice(0, 42),
            prompt: s.prompt.trim().slice(0, 280),
            mode: s.mode === "automation" ? "automation" : "task",
          }))
      : [];

    const capabilities = Array.isArray(parsed.capabilities)
      ? parsed.capabilities
          .map((c) => String(c || "").trim())
          .filter(Boolean)
          .slice(0, 5)
      : undefined;

    const result: AdvisorResponse = {
      support,
      headline:
        typeof parsed.headline === "string" && parsed.headline.trim()
          ? parsed.headline.trim()
          : support === "no"
          ? "Not supported yet"
          : support === "partial"
          ? "Partially supported"
          : "Yes, I can do that",
      explanation:
        typeof parsed.explanation === "string" && parsed.explanation.trim()
          ? parsed.explanation.trim()
          : "Tell me what you'd like to do with Gmail, Calendar, or Sheets and I'll preview the steps first.",
      capabilities: capabilities && capabilities.length > 0 ? capabilities : undefined,
      suggestions,
    };

    // Log unsupported / partial asks as roadmap signals when Postgres is configured
    if ((support === "no" || support === "partial") && process.env.DATABASE_URL) {
      try {
        await prisma.feedback.create({
          data: {
            userId: session.userId,
            kind: "capability_gap",
            rating: null,
            mode: null,
            title: `${support.toUpperCase()}: ${result.headline}`.slice(0, 120),
            prompt: sanitizePromptText(question),
            note: result.explanation.slice(0, 300),
          },
        });
      } catch (dbErr) {
        console.warn("[ask] Failed to log capability gap:", dbErr);
      }
    }

    return NextResponse.json(result);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("Advisor error:", error);
    return NextResponse.json(
      { error: "Could not check capabilities right now.", details: message },
      { status: 500 }
    );
  }
}
