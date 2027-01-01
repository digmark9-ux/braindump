/**
 * Gmail Connector Helpers
 * ──────────────────────
 * These are the runtime helpers injected into generated scripts via context.gmail.
 * They wrap the Google Gmail API with clean, simple function signatures.
 */

import { google } from "googleapis";

export interface GmailHelpers {
  sendEmail: (to: string, subject: string, body: string) => Promise<{ id: string }>;
  createDraft: (to: string, subject: string, body: string) => Promise<{ id: string }>;
  searchEmails: (query: string, maxResults?: number) => Promise<EmailSummary[]>;
  listRecent: (maxResults?: number) => Promise<EmailSummary[]>;
  archiveEmail: (messageId: string) => Promise<void>;
  labelEmail: (messageId: string, labelIds: string[]) => Promise<void>;
}

export interface EmailSummary {
  id: string;
  threadId: string;
  from: string;
  to: string;
  subject: string;
  snippet: string;
  date: string;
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

  const sampleEmails: EmailSummary[] = [
    {
      id: "sample-1",
      threadId: "thread-1",
      from: "newsletter@example.com",
      to: "user@gmail.com",
      subject: "Your weekly digest",
      snippet: "Here's what happened this week...",
      date: new Date().toISOString(),
    },
    {
      id: "sample-2",
      threadId: "thread-2",
      from: "team@company.com",
      to: "user@gmail.com",
      subject: "Meeting notes from today",
      snippet: "Thanks for attending the standup...",
      date: new Date().toISOString(),
    },
  ];

  if (dryRun) {
    return {
      sendEmail: async (to, subject, body) => {
        console.log(`[DRY RUN] Would send email to ${to}: "${subject}"`);
        return { id: "dry-run-msg-id" };
      },
      createDraft: async (to, subject, body) => {
        console.log(`[DRY RUN] Would create draft to ${to}: "${subject}"`);
        return { id: "dry-run-draft-id" };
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
      labelEmail: async (messageId, labelIds) => {
        console.log(`[DRY RUN] Would label email ${messageId} with ${labelIds}`);
      },
    };
  }

  const encodeRawEmail = (to: string, subject: string, body: string) =>
    Buffer.from(
      `To: ${to}\r\nSubject: ${subject}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${body}`
    )
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");

  return {
    sendEmail: async (to, subject, body) => {
      const res = await gmail.users.messages.send({
        userId: "me",
        requestBody: { raw: encodeRawEmail(to, subject, body) },
      });
      return { id: res.data.id! };
    },

    createDraft: async (to, subject, body) => {
      const res = await gmail.users.drafts.create({
        userId: "me",
        requestBody: {
          message: { raw: encodeRawEmail(to, subject, body) },
        },
      });
      return { id: res.data.id! };
    },

    searchEmails: async (query, maxResults = 10) => {
      const res = await gmail.users.messages.list({
        userId: "me",
        q: query,
        maxResults,
      });
      const messages = res.data.messages ?? [];
      return Promise.all(
        messages.map(async (msg) => {
          const detail = await gmail.users.messages.get({
            userId: "me",
            id: msg.id!,
            format: "metadata",
            metadataHeaders: ["From", "To", "Subject", "Date"],
          });
          const headers = detail.data.payload?.headers ?? [];
          return {
            id: msg.id!,
            threadId: msg.threadId!,
            from: headers.find((h) => h.name === "From")?.value ?? "",
            to: headers.find((h) => h.name === "To")?.value ?? "",
            subject: headers.find((h) => h.name === "Subject")?.value ?? "",
            snippet: detail.data.snippet ?? "",
            date: headers.find((h) => h.name === "Date")?.value ?? "",
          };
        })
      );
    },

    listRecent: async (maxResults = 10) => {
      const res = await gmail.users.messages.list({
        userId: "me",
        maxResults,
      });
      const messages = res.data.messages ?? [];
      return Promise.all(
        messages.map(async (msg) => {
          const detail = await gmail.users.messages.get({
            userId: "me",
            id: msg.id!,
            format: "metadata",
            metadataHeaders: ["From", "To", "Subject", "Date"],
          });
          const headers = detail.data.payload?.headers ?? [];
          return {
            id: msg.id!,
            threadId: msg.threadId!,
            from: headers.find((h) => h.name === "From")?.value ?? "",
            to: headers.find((h) => h.name === "To")?.value ?? "",
            subject: headers.find((h) => h.name === "Subject")?.value ?? "",
            snippet: detail.data.snippet ?? "",
            date: headers.find((h) => h.name === "Date")?.value ?? "",
          };
        })
      );
    },

    archiveEmail: async (messageId) => {
      await gmail.users.messages.modify({
        userId: "me",
        id: messageId,
        requestBody: { removeLabelIds: ["INBOX"] },
      });
    },

    labelEmail: async (messageId, labelIds) => {
      await gmail.users.messages.modify({
        userId: "me",
        id: messageId,
        requestBody: { addLabelIds: labelIds },
      });
    },
  };
}
