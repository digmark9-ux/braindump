/**
 * POST /api/triage/action
 * ───────────────────────
 * Executes a single user-chosen action (button click OR custom instruction)
 * on one email from the Interactive Inbox view.
 */

import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { createGmailHelpers } from "@/lib/connectors/gmail";
import { createCalendarHelpers } from "@/lib/connectors/calendar";
import { createSheetsHelpers } from "@/lib/connectors/sheets";
import { generate, generateJSON } from "@/lib/gemini";
import { buildPreferenceInstruction, sanitizePreferences, type UserPreferences } from "@/lib/preferences";
import type { TriageActionType } from "../route";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface ActionRequest {
  email: {
    id: string;
    threadId: string;
    from: string;
    subject: string;
    body: string;
    snippet?: string;
    messageIdHeader?: string;
  };
  actionType: TriageActionType | "custom";
  instruction?: string;
  preferences?: Partial<UserPreferences>;
}

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.userId || !session.accessToken) {
      return NextResponse.json(
        { error: "Not authenticated. Please sign in again." },
        { status: 401 }
      );
    }

    const { email, actionType, instruction = "", preferences } =
      (await req.json()) as ActionRequest;

    if (!email?.id) {
      return NextResponse.json({ error: "Missing email details." }, { status: 400 });
    }

    const prefs = sanitizePreferences(preferences);
    const prefBlock = buildPreferenceInstruction(prefs);

    const gmail = createGmailHelpers(session.accessToken, false);
    const calendar = createCalendarHelpers(session.accessToken, false);
    const sheets = createSheetsHelpers(session.accessToken, false);

    let resolvedType: TriageActionType =
      actionType === "custom" ? "deep_summary" : actionType;
    let resolvedInstruction = instruction.trim();

    // Let Gemini interpret free-text commands ("archive this", "reply saying yes to Wed", "add to calendar")
    if (actionType === "custom") {
      if (!resolvedInstruction) {
        return NextResponse.json(
          { error: "Please enter what you want me to do." },
          { status: 400 }
        );
      }

      const router = await generateJSON<{
        actionType: TriageActionType;
        instruction?: string;
      }>(
        [
          "Pick the single best action for this user command on an email.",
          'Allowed actionType values: "archive", "unarchive", "draft_reply", "create_event", "log_sheet", "deep_summary", "skip".',
          "",
          `Email subject: ${email.subject}`,
          `Email from: ${email.from}`,
          `User command: "${resolvedInstruction}"`,
          "",
          'Return JSON: { "actionType": "...", "instruction": "..." }',
        ].join("\n"),
        {
          systemInstruction:
            "Classify the user's requested inbox action accurately. Return valid JSON only.",
        }
      );

      if (
        [
          "archive",
          "unarchive",
          "draft_reply",
          "create_event",
          "log_sheet",
          "deep_summary",
          "skip",
        ].includes(router.actionType)
      ) {
        resolvedType = router.actionType;
      }
      if (router.instruction) {
        resolvedInstruction = `${resolvedInstruction} (${router.instruction})`;
      }
    }

    if (resolvedType === "skip") {
      return NextResponse.json({
        ok: true,
        actionType: "skip",
        headline: "Kept unread for later",
      });
    }

    if (resolvedType === "archive") {
      await gmail.archiveEmail(email.id);
      return NextResponse.json({
        ok: true,
        actionType: "archive",
        headline: "Archived in Gmail",
      });
    }

    if (resolvedType === "unarchive") {
      await gmail.unarchiveEmail(email.id);
      return NextResponse.json({
        ok: true,
        actionType: "unarchive",
        headline: "Restored to your Inbox",
      });
    }

    if (resolvedType === "deep_summary") {
      const text = await generate(
        [
          resolvedInstruction || "Give me the 3-5 best takeaways and any concrete actions, dates, or numbers from this email.",
          "",
          `From: ${email.from}`,
          `Subject: ${email.subject}`,
          "Body:",
          (email.body || email.snippet || "").slice(0, 6000),
        ].join("\n"),
        {
          systemInstruction: `You summarize emails clearly and concisely with crisp bullet points. No preamble.\n\n${prefBlock}`,
        }
      );
      return NextResponse.json({
        ok: true,
        actionType: "deep_summary",
        headline: "Here's the breakdown",
        detail: text.trim(),
      });
    }

    if (resolvedType === "draft_reply") {
      const subject = /^re:/i.test(email.subject)
        ? email.subject
        : `Re: ${email.subject}`;
      const replyBody = await generate(
        [
          "Write a natural email reply to this message.",
          ...(resolvedInstruction
            ? [`User direction: "${resolvedInstruction}"`]
            : []),
          "",
          `From: ${email.from}`,
          `Subject: ${email.subject}`,
          "Message:",
          (email.body || email.snippet || "").slice(0, 4500),
          "",
          "Return ONLY the reply body (no subject, headers, or extra commentary).",
        ].join("\n"),
        {
          systemInstruction: `You write natural, well-calibrated email replies. Return only the reply body.\n\n${prefBlock}`,
        }
      );

      const draft = await gmail.createDraft(email.from, subject, replyBody.trim(), {
        threadId: email.threadId,
        inReplyTo: email.messageIdHeader,
      });

      return NextResponse.json({
        ok: true,
        actionType: "draft_reply",
        headline: "Threaded draft saved in Gmail",
        detail: replyBody.trim(),
        meta: { draftId: draft.id, to: email.from, subject },
      });
    }

    if (resolvedType === "create_event") {
      const nowIso = new Date().toISOString();
      const userTz = prefs.timezone || "UTC";
      const eventPlan = await generateJSON<{
        summary: string;
        start: string;
        end: string;
        description?: string;
      }>(
        [
          `Current date/time (UTC): ${nowIso}`,
          `User's local timezone: ${userTz}`,
          "Extract or propose a Google Calendar event from this email and user instruction.",
          `Return valid ISO-8601 timestamps with the correct offset for ${userTz}.`,
          "Default duration to 30 minutes if not specified.",
          ...(resolvedInstruction ? [`User instruction: "${resolvedInstruction}"`] : []),
          "",
          `Subject: ${email.subject}`,
          `From: ${email.from}`,
          "Body:",
          (email.body || email.snippet || "").slice(0, 3500),
          "",
          'Return JSON: { "summary": "...", "start": "ISO", "end": "ISO", "description": "..." }',
        ].join("\n"),
        {
          systemInstruction:
            "Extract calendar event details accurately using the user's timezone. Return valid JSON only.",
        }
      );

      const created = await calendar.createEvent({
        summary: eventPlan.summary || email.subject,
        start: eventPlan.start,
        end: eventPlan.end,
        description: eventPlan.description || `From email: ${email.subject}`,
      });

      return NextResponse.json({
        ok: true,
        actionType: "create_event",
        headline: `Added to Calendar: ${eventPlan.summary || email.subject}`,
        detail: `${eventPlan.start} → ${eventPlan.end} (${userTz})`,
        meta: { eventId: created.id },
      });
    }

    if (resolvedType === "log_sheet") {
      const extracted = await generateJSON<{
        sheetTitle: string;
        headers: string[];
        row: string[];
      }>(
        [
          "Extract the key structured details from this email so they can be logged in a Google Sheet.",
          ...(resolvedInstruction ? [`Focus on: ${resolvedInstruction}`] : []),
          "",
          `From: ${email.from}`,
          `Subject: ${email.subject}`,
          "Body:",
          (email.body || email.snippet || "").slice(0, 4000),
          "",
          'Return JSON: { "sheetTitle": "Short title", "headers": ["Col1", "Col2", ...], "row": ["Val1", "Val2", ...] }',
        ].join("\n"),
        {
          systemInstruction:
            "Extract clean tabular fields from emails. Return valid JSON only.",
        }
      );

      const title = extracted.sheetTitle || `BrainDump — ${email.subject.slice(0, 40)}`;
      const spreadsheetId = await sheets.createSheet(title);
      const headers = Array.isArray(extracted.headers) && extracted.headers.length > 0
        ? extracted.headers.map(String)
        : ["Subject", "From", "Summary"];
      const row = Array.isArray(extracted.row) && extracted.row.length > 0
        ? extracted.row.map(String)
        : [email.subject, email.from, email.snippet || ""];

      await sheets.appendRow(spreadsheetId, "Sheet1", headers);
      await sheets.appendRow(spreadsheetId, "Sheet1", row);

      return NextResponse.json({
        ok: true,
        actionType: "log_sheet",
        headline: `Logged to new Sheet: "${title}"`,
        detail: headers.map((h, i) => `${h}: ${row[i] ?? "—"}`).join(" · "),
        meta: {
          spreadsheetId,
          url: `https://docs.google.com/spreadsheets/d/${spreadsheetId}`,
        },
      });
    }

    return NextResponse.json({ error: "Unsupported action type." }, { status: 400 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("Triage action error:", error);
    return NextResponse.json(
      { error: "Could not complete action.", details: message },
      { status: 500 }
    );
  }
}
