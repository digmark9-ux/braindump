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
import { createOutlookMailHelpers } from "@/lib/connectors/microsoft-mail";
import { createOutlookCalendarHelpers } from "@/lib/connectors/microsoft-calendar";
import { createExcelHelpers } from "@/lib/connectors/microsoft-excel";
import { resolveConnections } from "@/lib/connections";
import { generate, generateJSON } from "@/lib/gemini";
import { buildPreferenceInstruction, sanitizePreferences, type UserPreferences } from "@/lib/preferences";
import { formatFeedbackGuidanceBlock, getRecentFeedbackGuidance } from "@/lib/learning";
import type { TriageActionType } from "../route";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface ActionRequest {
  email: {
    id: string;
    threadId: string;
    provider?: "google" | "microsoft";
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
    if (!session?.userId) {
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

    const connections = await resolveConnections(session);
    if (!connections.google && !connections.microsoft) {
      return NextResponse.json(
        { error: "No Google or Microsoft account connected. Please sign in again." },
        { status: 401 }
      );
    }

    const prefs = sanitizePreferences(preferences);
    const prefBlock = buildPreferenceInstruction(prefs);

    const requestedProvider =
      email.provider === "microsoft" || email.provider === "google"
        ? email.provider
        : connections.primaryProvider;

    const mailProvider: "google" | "microsoft" =
      requestedProvider === "microsoft" && connections.microsoft
        ? "microsoft"
        : requestedProvider === "google" && connections.google
        ? "google"
        : connections.google
        ? "google"
        : "microsoft";

    const gmail =
      mailProvider === "microsoft"
        ? createOutlookMailHelpers(connections.microsoft!.accessToken, false)
        : createGmailHelpers(connections.google!.accessToken, false);

    const calendar =
      mailProvider === "microsoft" && connections.microsoft
        ? createOutlookCalendarHelpers(connections.microsoft.accessToken, false)
        : connections.google
        ? createCalendarHelpers(connections.google.accessToken, false)
        : createOutlookCalendarHelpers(connections.microsoft!.accessToken, false);

    const sheets =
      mailProvider === "microsoft" && connections.microsoft
        ? createExcelHelpers(connections.microsoft.accessToken, false)
        : connections.google
        ? createSheetsHelpers(connections.google.accessToken, false)
        : createExcelHelpers(connections.microsoft!.accessToken, false);

    let resolvedType: TriageActionType =
      actionType === "custom" ? "deep_summary" : actionType;
    let resolvedInstruction = instruction.trim();

    // Let Gemini interpret free-text commands ("delete this", "trash it", "star this", "translate to Hindi", etc.)
    let extractedTarget: string | undefined;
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
        target?: string;
      }>(
        [
          "Pick the single best action for this user command on an email.",
          'Allowed actionType values: "archive", "unarchive", "trash", "untrash", "mark_read", "mark_unread", "star", "unstar", "label", "forward", "extract_tasks", "translate", "draft_reply", "create_event", "log_sheet", "deep_summary", "skip".',
          'For "trash", map requests like "delete", "remove", "throw away", "trash", "bin".',
          'For "label", put the label name in "target" (e.g. "Finance").',
          'For "forward", put the recipient email address in "target" and any optional intro note in "instruction".',
          'For "translate", put the target language in "target" (e.g. "Hindi", "Spanish").',
          "",
          `Email subject: ${email.subject}`,
          `Email from: ${email.from}`,
          `User command: "${resolvedInstruction}"`,
          "",
          'Return JSON: { "actionType": "...", "target": "...", "instruction": "..." }',
        ].join("\n"),
        {
          systemInstruction:
            "Classify the user's requested inbox action accurately. Return valid JSON only.",
        }
      );

      const allowedTypes = [
        "archive",
        "unarchive",
        "trash",
        "untrash",
        "mark_read",
        "mark_unread",
        "star",
        "unstar",
        "label",
        "forward",
        "extract_tasks",
        "translate",
        "draft_reply",
        "create_event",
        "log_sheet",
        "deep_summary",
        "skip",
      ];
      if (allowedTypes.includes(router.actionType)) {
        resolvedType = router.actionType;
      }
      if (router.target && typeof router.target === "string") {
        extractedTarget = router.target.trim();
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

    if (resolvedType === "trash") {
      await gmail.trashEmail(email.id);
      return NextResponse.json({
        ok: true,
        actionType: "trash",
        headline: "Moved to Gmail Trash (recoverable for 30 days)",
      });
    }

    if (resolvedType === "untrash") {
      await gmail.untrashEmail(email.id);
      return NextResponse.json({
        ok: true,
        actionType: "untrash",
        headline: "Restored from Trash",
      });
    }

    if (resolvedType === "mark_read") {
      await gmail.markRead(email.id);
      return NextResponse.json({
        ok: true,
        actionType: "mark_read",
        headline: "Marked as read",
      });
    }

    if (resolvedType === "mark_unread") {
      await gmail.markUnread(email.id);
      return NextResponse.json({
        ok: true,
        actionType: "mark_unread",
        headline: "Marked as unread",
      });
    }

    if (resolvedType === "star") {
      await gmail.starEmail(email.id);
      return NextResponse.json({
        ok: true,
        actionType: "star",
        headline: "Starred in Gmail",
      });
    }

    if (resolvedType === "unstar") {
      await gmail.unstarEmail(email.id);
      return NextResponse.json({
        ok: true,
        actionType: "unstar",
        headline: "Star removed",
      });
    }

    if (resolvedType === "label") {
      let labelName = extractedTarget || instruction.trim();
      if (!labelName) {
        const picked = await generateJSON<{ label: string }>(
          [
            "Pick ONE concise Gmail label name (1-2 words, e.g. Finance, Newsletters, Travel, Recruiting, Meetings, Urgent, Client, Updates) for this email.",
            `From: ${email.from}`,
            `Subject: ${email.subject}`,
            `Body: ${(email.body || email.snippet || "").slice(0, 1500)}`,
            'Return JSON: { "label": "..." }',
          ].join("\n"),
          { systemInstruction: "Return valid JSON only." }
        );
        labelName = picked.label?.trim() || "BrainDump";
      }
      const label = await gmail.ensureLabel(labelName);
      await gmail.labelEmail(email.id, [label.id]);
      return NextResponse.json({
        ok: true,
        actionType: "label",
        headline: `Labeled "${label.name}" in Gmail`,
        meta: { label: label.name },
      });
    }

    if (resolvedType === "forward") {
      const emailMatch = `${extractedTarget ?? ""} ${instruction}`.match(
        /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/
      );
      const recipient = emailMatch?.[0];
      if (!recipient) {
        return NextResponse.json(
          { error: 'Please include a recipient email address (e.g. "forward to alex@company.com").' },
          { status: 400 }
        );
      }
      const note =
        actionType === "custom"
          ? resolvedInstruction.replace(recipient, "").replace(/forward\s*(this|email|it)?\s*(to)?/i, "").trim()
          : instruction.trim();
      await gmail.forwardEmail(email.id, recipient, note || undefined);
      return NextResponse.json({
        ok: true,
        actionType: "forward",
        headline: `Forwarded to ${recipient}`,
        detail: note ? `Note: ${note}` : undefined,
        meta: { to: recipient },
      });
    }

    if (resolvedType === "extract_tasks") {
      const parsed = await generateJSON<{
        items?: Array<{ task: string; owner?: string; due?: string; priority?: string }>;
      }>(
        [
          "Extract all concrete action items, requests, and follow-ups from this email.",
          "Include owner (if named), due date (if mentioned), and priority (high|medium|low).",
          `From: ${email.from}`,
          `Subject: ${email.subject}`,
          "Body:",
          (email.body || email.snippet || "").slice(0, 5000),
          'Return JSON: { "items": [{ "task": "...", "owner": "...", "due": "...", "priority": "medium" }] }',
        ].join("\n"),
        {
          systemInstruction:
            "Extract clear, actionable tasks accurately. Return valid JSON only.",
        }
      );
      const tasks = Array.isArray(parsed?.items)
        ? parsed.items.filter((t) => t && typeof t.task === "string" && t.task.trim())
        : [];
      return NextResponse.json({
        ok: true,
        actionType: "extract_tasks",
        headline:
          tasks.length > 0
            ? `Found ${tasks.length} action item${tasks.length === 1 ? "" : "s"}`
            : "No specific action items found",
        meta: { tasks },
      });
    }

    if (resolvedType === "translate") {
      const language = extractedTarget || "English";
      const translated = await generate(
        [
          `Translate this email into ${language}. Preserve paragraphs and tone.`,
          "",
          `Subject: ${email.subject}`,
          (email.body || email.snippet || "").slice(0, 5000),
        ].join("\n"),
        {
          systemInstruction:
            "You are an accurate, natural translator. Return only the translated email text.",
        }
      );
      return NextResponse.json({
        ok: true,
        actionType: "translate",
        headline: `Translated to ${language}`,
        detail: translated.trim(),
      });
    }

    const feedbackBlock = formatFeedbackGuidanceBlock(
      await getRecentFeedbackGuidance(session.userId, 5)
    );
    const enrichedPrefBlock = feedbackBlock ? `${prefBlock}\n\n${feedbackBlock}` : prefBlock;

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
          systemInstruction: `You summarize emails clearly and concisely with crisp bullet points. No preamble.\n\n${enrichedPrefBlock}`,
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
          systemInstruction: `You write natural, well-calibrated email replies. Return only the reply body.\n\n${enrichedPrefBlock}`,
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
