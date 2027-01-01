/**
 * Gmail Connector Helpers
 * ──────────────────────
 * These are the runtime helpers injected into generated scripts via context.gmail.
 * They wrap the Google Gmail API with clean, simple function signatures.
 */

import { google } from "googleapis";

export interface DraftOptions {
  threadId?: string;
  inReplyTo?: string;
}

export interface GmailHelpers {
  sendEmail: (
    to: string,
    subject: string,
    body: string,
    options?: DraftOptions
  ) => Promise<{ id: string }>;
  createDraft: (
    to: string,
    subject: string,
    body: string,
    options?: DraftOptions
  ) => Promise<{ id: string }>;
  getEmail: (messageId: string) => Promise<EmailDetail>;
  searchEmails: (query: string, maxResults?: number) => Promise<EmailSummary[]>;
  listRecent: (maxResults?: number) => Promise<EmailSummary[]>;
  archiveEmail: (messageId: string) => Promise<void>;
  unarchiveEmail: (messageId: string) => Promise<void>;
  trashEmail: (messageId: string) => Promise<void>;
  untrashEmail: (messageId: string) => Promise<void>;
  markRead: (messageId: string) => Promise<void>;
  markUnread: (messageId: string) => Promise<void>;
  starEmail: (messageId: string) => Promise<void>;
  unstarEmail: (messageId: string) => Promise<void>;
  labelEmail: (messageId: string, labelIds: string[]) => Promise<void>;
  listLabels: () => Promise<Array<{ id: string; name: string; type?: string }>>;
  ensureLabel: (name: string) => Promise<{ id: string; name: string }>;
  forwardEmail: (
    messageId: string,
    to: string,
    note?: string
  ) => Promise<{ id: string }>;
}

export interface EmailSummary {
  id: string;
  threadId: string;
  from: string;
  to: string;
  subject: string;
  snippet: string;
  date: string;
  messageIdHeader?: string;
}

export interface EmailDetail extends EmailSummary {
  body: string;
}

const MAX_EMAIL_BODY_CHARS = 8_000;

function stripHeaderLineBreaks(value: string): string {
  return String(value ?? "").replace(/[\r\n]+/g, " ").trim();
}

function encodeSubjectHeader(subject: string): string {
  const clean = stripHeaderLineBreaks(subject);
  if (/^[\x20-\x7E]*$/.test(clean)) {
    return clean;
  }
  return `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`;
}

function extractBodyText(payload: any): string {
  if (!payload) return "";

  const decode = (data?: string | null) =>
    data ? Buffer.from(data, "base64url").toString("utf8") : "";

  if (payload.mimeType === "text/plain" && payload.body?.data) {
    return decode(payload.body.data);
  }

  if (Array.isArray(payload.parts)) {
    for (const part of payload.parts) {
      if (part.mimeType === "text/plain" && part.body?.data) {
        return decode(part.body.data);
      }
    }
    for (const part of payload.parts) {
      const nested = extractBodyText(part);
      if (nested) return nested;
    }
  }

  if (payload.mimeType === "text/html" && payload.body?.data) {
    return decode(payload.body.data)
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  return decode(payload.body?.data);
}

/**
 * Create Gmail helpers bound to a specific access token.
 * For dry-run mode, these return fake/sample data instead of hitting the API.
 */
export function createGmailHelpers(
  accessToken: string,
  dryRun: boolean = false
): GmailHelpers {
  const auth = new google.auth.OAuth2();
  auth.setCredentials({ access_token: accessToken });
  const gmail = google.gmail({ version: "v1", auth });

  const sampleEmails: EmailDetail[] = [
    {
      id: "sample-1",
      threadId: "thread-1",
      from: "Sarah Chen <sarah@company.com>",
      to: "user@gmail.com",
      subject: "Quick question about Friday's launch",
      snippet: "Hey, can you confirm the final copy is ready before Thursday noon?",
      body: "Hey,\n\nCan you confirm the final copy is ready before Thursday noon? Marketing wants to schedule the announcement post.\n\nThanks,\nSarah",
      date: new Date().toISOString(),
      messageIdHeader: "<sample-1@company.com>",
    },
    {
      id: "sample-2",
      threadId: "thread-2",
      from: "Alex Rivera <alex@client.io>",
      to: "user@gmail.com",
      subject: "Invoice #1042 follow-up",
      snippet: "Just checking in on the invoice we sent last week...",
      body: "Hi there,\n\nJust checking in on Invoice #1042 ($1,250) we sent last week. Let me know if you need the PDF resent.\n\nBest,\nAlex",
      date: new Date().toISOString(),
      messageIdHeader: "<sample-2@client.io>",
    },
  ];

  if (dryRun) {
    return {
      sendEmail: async (to, subject, _body, options) => {
        console.log(
          `[DRY RUN] Would send email to ${to}: "${subject}"` +
            (options?.threadId ? ` (thread ${options.threadId})` : "")
        );
        return { id: "dry-run-msg-id" };
      },
      createDraft: async (to, subject, _body, options) => {
        console.log(
          `[DRY RUN] Would create draft to ${to}: "${subject}"` +
            (options?.threadId ? ` (thread ${options.threadId})` : "")
        );
        return { id: "dry-run-draft-id" };
      },
      getEmail: async (messageId) => {
        console.log(`[DRY RUN] Would fetch email body for ${messageId}`);
        return (
          sampleEmails.find((e) => e.id === messageId) ?? {
            ...sampleEmails[0],
            id: messageId,
          }
        );
      },
      searchEmails: async (query, maxResults = 10) => {
        console.log(`[DRY RUN] Would search emails with query: "${query}"`);
        return sampleEmails.slice(0, maxResults);
      },
      listRecent: async (maxResults = 10) => {
        console.log(`[DRY RUN] Would list ${maxResults} recent emails`);
        return sampleEmails.slice(0, maxResults);
      },
      archiveEmail: async (messageId) => {
        console.log(`[DRY RUN] Would archive email ${messageId}`);
      },
      unarchiveEmail: async (messageId) => {
        console.log(`[DRY RUN] Would restore email ${messageId} to inbox`);
      },
      trashEmail: async (messageId) => {
        console.log(`[DRY RUN] Would move email ${messageId} to Trash`);
      },
      untrashEmail: async (messageId) => {
        console.log(`[DRY RUN] Would restore email ${messageId} from Trash`);
      },
      markRead: async (messageId) => {
        console.log(`[DRY RUN] Would mark email ${messageId} as read`);
      },
      markUnread: async (messageId) => {
        console.log(`[DRY RUN] Would mark email ${messageId} as unread`);
      },
      starEmail: async (messageId) => {
        console.log(`[DRY RUN] Would star email ${messageId}`);
      },
      unstarEmail: async (messageId) => {
        console.log(`[DRY RUN] Would remove star from email ${messageId}`);
      },
      labelEmail: async (messageId, labelIds) => {
        console.log(`[DRY RUN] Would label email ${messageId} with ${labelIds}`);
      },
      listLabels: async () => {
        console.log(`[DRY RUN] Would list Gmail labels`);
        return [
          { id: "INBOX", name: "INBOX", type: "system" },
          { id: "STARRED", name: "STARRED", type: "system" },
          { id: "Label_1", name: "Finance", type: "user" },
          { id: "Label_2", name: "Newsletters", type: "user" },
        ];
      },
      ensureLabel: async (name) => {
        const clean = String(name ?? "").trim() || "BrainDump";
        console.log(`[DRY RUN] Would find or create Gmail label "${clean}"`);
        return {
          id: `dry-run-label-${clean.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
          name: clean,
        };
      },
      forwardEmail: async (messageId, to, note) => {
        console.log(
          `[DRY RUN] Would forward email ${messageId} to ${to}` +
            (note ? ` with note: "${note.slice(0, 60)}"` : "")
        );
        return { id: "dry-run-fwd-id" };
      },
    };
  }

  const encodeRawEmail = (
    to: string,
    subject: string,
    body: string,
    options?: DraftOptions
  ) => {
    const headers = [
      `To: ${stripHeaderLineBreaks(to)}`,
      `Subject: ${encodeSubjectHeader(subject)}`,
    ];
    if (options?.inReplyTo) {
      const ref = stripHeaderLineBreaks(options.inReplyTo);
      headers.push(`In-Reply-To: ${ref}`);
      headers.push(`References: ${ref}`);
    }
    headers.push("Content-Type: text/plain; charset=utf-8");
    return Buffer.from(`${headers.join("\r\n")}\r\n\r\n${body}`)
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
  };

  const fetchSummaries = async (
    messages: Array<{ id?: string | null; threadId?: string | null }>
  ): Promise<EmailSummary[]> =>
    Promise.all(
      messages.map(async (msg) => {
        const detail = await gmail.users.messages.get({
          userId: "me",
          id: msg.id!,
          format: "metadata",
          metadataHeaders: ["From", "To", "Subject", "Date", "Message-ID"],
        });
        const headers = detail.data.payload?.headers ?? [];
        const getHeader = (name: string) =>
          headers.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value ?? "";
        return {
          id: msg.id!,
          threadId: msg.threadId!,
          from: getHeader("From"),
          to: getHeader("To"),
          subject: getHeader("Subject"),
          snippet: detail.data.snippet ?? "",
          date: getHeader("Date"),
          messageIdHeader: getHeader("Message-ID") || undefined,
        };
      })
    );

  return {
    sendEmail: async (to, subject, body, options) => {
      const res = await gmail.users.messages.send({
        userId: "me",
        requestBody: {
          raw: encodeRawEmail(to, subject, body, options),
          ...(options?.threadId ? { threadId: options.threadId } : {}),
        },
      });
      return { id: res.data.id! };
    },

    createDraft: async (to, subject, body, options) => {
      const res = await gmail.users.drafts.create({
        userId: "me",
        requestBody: {
          message: {
            raw: encodeRawEmail(to, subject, body, options),
            ...(options?.threadId ? { threadId: options.threadId } : {}),
          },
        },
      });
      return { id: res.data.id! };
    },

    getEmail: async (messageId) => {
      const detail = await gmail.users.messages.get({
        userId: "me",
        id: messageId,
        format: "full",
      });
      const headers = detail.data.payload?.headers ?? [];
      const getHeader = (name: string) =>
        headers.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value ?? "";
      const rawBody = extractBodyText(detail.data.payload).trim();
      return {
        id: detail.data.id!,
        threadId: detail.data.threadId!,
        from: getHeader("From"),
        to: getHeader("To"),
        subject: getHeader("Subject"),
        snippet: detail.data.snippet ?? "",
        body: (rawBody || detail.data.snippet || "").slice(0, MAX_EMAIL_BODY_CHARS),
        date: getHeader("Date"),
        messageIdHeader: getHeader("Message-ID") || undefined,
      };
    },

    searchEmails: async (query, maxResults = 10) => {
      const res = await gmail.users.messages.list({
        userId: "me",
        q: query,
        maxResults,
      });
      return fetchSummaries(res.data.messages ?? []);
    },

    listRecent: async (maxResults = 10) => {
      const res = await gmail.users.messages.list({
        userId: "me",
        maxResults,
      });
      return fetchSummaries(res.data.messages ?? []);
    },

    archiveEmail: async (messageId) => {
      await gmail.users.messages.modify({
        userId: "me",
        id: messageId,
        requestBody: { removeLabelIds: ["INBOX"] },
      });
    },

    unarchiveEmail: async (messageId) => {
      await gmail.users.messages.modify({
        userId: "me",
        id: messageId,
        requestBody: { addLabelIds: ["INBOX"] },
      });
    },

    trashEmail: async (messageId) => {
      await gmail.users.messages.trash({
        userId: "me",
        id: messageId,
      });
    },

    untrashEmail: async (messageId) => {
      await gmail.users.messages.untrash({
        userId: "me",
        id: messageId,
      });
    },

    markRead: async (messageId) => {
      await gmail.users.messages.modify({
        userId: "me",
        id: messageId,
        requestBody: { removeLabelIds: ["UNREAD"] },
      });
    },

    markUnread: async (messageId) => {
      await gmail.users.messages.modify({
        userId: "me",
        id: messageId,
        requestBody: { addLabelIds: ["UNREAD"] },
      });
    },

    starEmail: async (messageId) => {
      await gmail.users.messages.modify({
        userId: "me",
        id: messageId,
        requestBody: { addLabelIds: ["STARRED"] },
      });
    },

    unstarEmail: async (messageId) => {
      await gmail.users.messages.modify({
        userId: "me",
        id: messageId,
        requestBody: { removeLabelIds: ["STARRED"] },
      });
    },

    labelEmail: async (messageId, labelIds) => {
      await gmail.users.messages.modify({
        userId: "me",
        id: messageId,
        requestBody: { addLabelIds: labelIds },
      });
    },

    listLabels: async () => {
      const res = await gmail.users.labels.list({ userId: "me" });
      return (res.data.labels ?? [])
        .filter((l) => Boolean(l.id && l.name))
        .map((l) => ({
          id: l.id!,
          name: l.name!,
          type: l.type ?? undefined,
        }));
    },

    ensureLabel: async (name) => {
      const clean = stripHeaderLineBreaks(name) || "BrainDump";
      const existingRes = await gmail.users.labels.list({ userId: "me" });
      const match = (existingRes.data.labels ?? []).find(
        (l) => l.name?.toLowerCase() === clean.toLowerCase() && l.id
      );
      if (match?.id && match.name) {
        return { id: match.id, name: match.name };
      }
      const created = await gmail.users.labels.create({
        userId: "me",
        requestBody: {
          name: clean,
          labelListVisibility: "labelShow",
          messageListVisibility: "show",
        },
      });
      return { id: created.data.id!, name: created.data.name || clean };
    },

    forwardEmail: async (messageId, to, note) => {
      const detail = await gmail.users.messages.get({
        userId: "me",
        id: messageId,
        format: "full",
      });
      const headers = detail.data.payload?.headers ?? [];
      const getHeader = (name: string) =>
        headers.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value ?? "";
      const originalSubject = getHeader("Subject") || "(No subject)";
      const originalFrom = getHeader("From") || "Unknown sender";
      const originalDate = getHeader("Date") || "";
      const originalBody =
        extractBodyText(detail.data.payload).trim() || detail.data.snippet || "";

      const fwdSubject = /^fwd:/i.test(originalSubject)
        ? originalSubject
        : `Fwd: ${originalSubject}`;
      const bodyParts = [
        ...(note?.trim() ? [note.trim(), ""] : []),
        "---------- Forwarded message ---------",
        `From: ${originalFrom}`,
        ...(originalDate ? [`Date: ${originalDate}`] : []),
        `Subject: ${originalSubject}`,
        "",
        originalBody.slice(0, MAX_EMAIL_BODY_CHARS),
      ];
      const res = await gmail.users.messages.send({
        userId: "me",
        requestBody: {
          raw: encodeRawEmail(to, fwdSubject, bodyParts.join("\n")),
        },
      });
      return { id: res.data.id! };
    },
  };
}
