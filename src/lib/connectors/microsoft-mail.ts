/**
 * Microsoft Outlook Mail Connector Helpers
 * ────────────────────────────────────────
 * Implements the exact same GmailHelpers interface over Microsoft Graph v1.0
 * so workflows, Interactive Inbox, and AI helpers work seamlessly across Gmail
 * and Outlook.
 */

import type {
  DraftOptions,
  EmailDetail,
  EmailSummary,
  GmailHelpers,
} from "./gmail";
import { graphFetch, stripHtmlToText } from "./microsoft-graph";

const MAX_EMAIL_BODY_CHARS = 8_000;
const SUMMARY_SELECT =
  "id,conversationId,from,toRecipients,subject,bodyPreview,receivedDateTime,internetMessageId,isRead,categories";
const DETAIL_SELECT =
  "id,conversationId,from,toRecipients,subject,bodyPreview,body,receivedDateTime,internetMessageId,isRead,categories";

function extractEmailAddress(value: string): string {
  const match = String(value ?? "").match(/<([^>]+)>/);
  return (match ? match[1] : String(value ?? "")).trim();
}

function formatRecipient(recipient: any): string {
  const addr = recipient?.emailAddress?.address || "";
  const name = recipient?.emailAddress?.name || "";
  if (name && addr && name.toLowerCase() !== addr.toLowerCase()) {
    return `${name} <${addr}>`;
  }
  return addr || name || "";
}

function toEmailSummary(msg: any): EmailSummary {
  return {
    id: String(msg.id ?? ""),
    threadId: String(msg.conversationId ?? msg.id ?? ""),
    from: formatRecipient(msg.from),
    to: Array.isArray(msg.toRecipients)
      ? msg.toRecipients.map(formatRecipient).filter(Boolean).join(", ")
      : "",
    subject: String(msg.subject ?? "(No subject)"),
    snippet: String(msg.bodyPreview ?? ""),
    date: String(msg.receivedDateTime ?? ""),
    messageIdHeader:
      typeof msg.internetMessageId === "string"
        ? msg.internetMessageId
        : undefined,
  };
}

/**
 * Translate common Gmail-style queries (e.g. "is:unread", "in:inbox", "-from:noreply")
 * into clean Microsoft Graph $filter / $search params so existing templates and
 * prompts work without errors on Outlook.
 */
function buildMessageQueryParams(query: string, maxResults: number): string {
  const raw = String(query ?? "").trim();
  const top = Math.min(Math.max(maxResults || 10, 1), 25);

  if (!raw) {
    return `$top=${top}&$orderby=${encodeURIComponent(
      "receivedDateTime desc"
    )}&$select=${SUMMARY_SELECT}`;
  }

  let unreadOnly = false;
  let starredOnly = false;
  let hasAttachment = false;
  let remaining = raw;

  if (/\bis:unread\b/i.test(remaining)) {
    unreadOnly = true;
    remaining = remaining.replace(/\bis:unread\b/gi, " ");
  }
  if (/\bis:starred\b/i.test(remaining)) {
    starredOnly = true;
    remaining = remaining.replace(/\bis:starred\b/gi, " ");
  }
  if (/\bhas:attachment\b/i.test(remaining)) {
    hasAttachment = true;
    remaining = remaining.replace(/\bhas:attachment\b/gi, " ");
  }

  // Strip Gmail-only operators Graph does not understand
  remaining = remaining
    .replace(/\bin:(inbox|anywhere|all)\b/gi, " ")
    .replace(/\bnewer_than:\S+/gi, " ")
    .replace(/\bolder_than:\S+/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  const filters: string[] = [];
  if (unreadOnly) filters.push("isRead eq false");
  if (starredOnly) filters.push("flag/flagStatus eq 'flagged'");
  if (hasAttachment) filters.push("hasAttachments eq true");

  // If no free-text search terms remain (or only "-from:..." exclusions), use $filter + $orderby
  const positiveTokens = remaining
    .split(/\s+/)
    .filter((tok) => tok && !tok.startsWith("-"));

  if (positiveTokens.length === 0) {
    const parts = [`$top=${top}`, `$select=${SUMMARY_SELECT}`];
    if (filters.length > 0) {
      parts.push(`$filter=${encodeURIComponent(filters.join(" and "))}`);
    } else {
      parts.push(`$orderby=${encodeURIComponent("receivedDateTime desc")}`);
    }
    return parts.join("&");
  }

  // Free-text query: Graph $search cannot be combined with $orderby or $filter
  const searchStr = positiveTokens
    .map((t) => t.replace(/^from:/i, "from:").replace(/^subject:/i, "subject:"))
    .join(" ")
    .replace(/"/g, "");
  return `$top=${top}&$search=${encodeURIComponent(`"${searchStr}"`)}&$select=${SUMMARY_SELECT}`;
}

export function createOutlookMailHelpers(
  accessToken: string,
  dryRun: boolean = false
): GmailHelpers {
  if (dryRun) {
    return {
      sendEmail: async (to, subject) => {
        console.log(`[DRY RUN][Outlook] Would send email to ${to}: "${subject}"`);
        return { id: "dry-run-outlook-msg-id" };
      },
      createDraft: async (to, subject) => {
        console.log(`[DRY RUN][Outlook] Would create draft to ${to}: "${subject}"`);
        return { id: "dry-run-outlook-draft-id" };
      },
      getEmail: async (messageId) => ({
        id: messageId,
        threadId: "dry-run-outlook-conv",
        from: "alex@contoso.com",
        to: "me@outlook.com",
        subject: "Q1 Roadmap Sync",
        snippet: "Can we review the Q1 roadmap on Thursday afternoon?",
        body: "Hi! Can we review the Q1 roadmap on Thursday afternoon? Let me know what time works best.\n\nBest,\nAlex",
        date: new Date().toISOString(),
        messageIdHeader: "<dry-run@contoso.com>",
      }),
      searchEmails: async (query, maxResults = 5) => {
        console.log(`[DRY RUN][Outlook] Would search "${query}" (max ${maxResults})`);
        return [
          {
            id: "dry-run-ol-1",
            threadId: "dry-run-ol-conv-1",
            from: "alex@contoso.com",
            to: "me@outlook.com",
            subject: "Q1 Roadmap Sync",
            snippet: "Can we review the Q1 roadmap on Thursday afternoon?",
            date: new Date().toISOString(),
          },
          {
            id: "dry-run-ol-2",
            threadId: "dry-run-ol-conv-2",
            from: "billing@northwind.com",
            to: "me@outlook.com",
            subject: "Invoice #4821 Due",
            snippet: "Your invoice for $940 is due next Tuesday.",
            date: new Date(Date.now() - 3_600_000).toISOString(),
          },
        ];
      },
      listRecent: async (maxResults = 10) => {
        console.log(`[DRY RUN][Outlook] Would list ${maxResults} recent emails`);
        return [
          {
            id: "dry-run-ol-1",
            threadId: "dry-run-ol-conv-1",
            from: "alex@contoso.com",
            to: "me@outlook.com",
            subject: "Q1 Roadmap Sync",
            snippet: "Can we review the Q1 roadmap on Thursday afternoon?",
            date: new Date().toISOString(),
          },
        ];
      },
      archiveEmail: async (id) => {
        console.log(`[DRY RUN][Outlook] Would archive ${id}`);
      },
      unarchiveEmail: async (id) => {
        console.log(`[DRY RUN][Outlook] Would restore ${id} to Inbox`);
      },
      trashEmail: async (id) => {
        console.log(`[DRY RUN][Outlook] Would move ${id} to Deleted Items`);
      },
      untrashEmail: async (id) => {
        console.log(`[DRY RUN][Outlook] Would restore ${id} from Deleted Items`);
      },
      markRead: async (id) => {
        console.log(`[DRY RUN][Outlook] Would mark ${id} read`);
      },
      markUnread: async (id) => {
        console.log(`[DRY RUN][Outlook] Would mark ${id} unread`);
      },
      starEmail: async (id) => {
        console.log(`[DRY RUN][Outlook] Would flag ${id}`);
      },
      unstarEmail: async (id) => {
        console.log(`[DRY RUN][Outlook] Would clear flag on ${id}`);
      },
      labelEmail: async (id, labels) => {
        console.log(`[DRY RUN][Outlook] Would apply categories ${labels.join(", ")} to ${id}`);
      },
      listLabels: async () => [
        { id: "Work", name: "Work", type: "user" },
        { id: "Invoices", name: "Invoices", type: "user" },
      ],
      ensureLabel: async (name) => ({ id: name, name }),
      forwardEmail: async (id, to) => {
        console.log(`[DRY RUN][Outlook] Would forward ${id} to ${to}`);
        return { id: "dry-run-outlook-fwd-id" };
      },
    };
  }

  return {
    sendEmail: async (to, subject, body, _options?: DraftOptions) => {
      const address = extractEmailAddress(to);
      await graphFetch(accessToken, "/me/sendMail", {
        method: "POST",
        body: JSON.stringify({
          message: {
            subject,
            body: { contentType: "Text", content: body },
            toRecipients: [{ emailAddress: { address } }],
          },
          saveToSentItems: true,
        }),
      });
      return { id: `outlook-sent-${Date.now()}` };
    },

    createDraft: async (to, subject, body, options?: DraftOptions) => {
      const address = extractEmailAddress(to);

      // If we have an exact Outlook conversation/message reply target, try threaded reply draft
      if (options?.inReplyTo) {
        try {
          const found = await graphFetch<{ value?: Array<{ id: string }> }>(
            accessToken,
            `/me/messages?$filter=${encodeURIComponent(
              `internetMessageId eq '${options.inReplyTo.replace(/'/g, "''")}'`
            )}&$top=1&$select=id`
          );
          const originalId = found?.value?.[0]?.id;
          if (originalId) {
            const draft = await graphFetch<{ id: string }>(
              accessToken,
              `/me/messages/${encodeURIComponent(originalId)}/createReply`,
              { method: "POST", body: JSON.stringify({}) }
            );
            if (draft?.id) {
              await graphFetch(
                accessToken,
                `/me/messages/${encodeURIComponent(draft.id)}`,
                {
                  method: "PATCH",
                  body: JSON.stringify({
                    subject,
                    body: { contentType: "Text", content: body },
                    toRecipients: [{ emailAddress: { address } }],
                  }),
                }
              );
              return { id: draft.id };
            }
          }
        } catch (err) {
          console.warn("[outlook] Threaded createReply fallback to standalone draft:", err);
        }
      }

      const created = await graphFetch<{ id: string }>(
        accessToken,
        "/me/messages",
        {
          method: "POST",
          body: JSON.stringify({
            subject,
            body: { contentType: "Text", content: body },
            toRecipients: [{ emailAddress: { address } }],
          }),
        }
      );
      return { id: created.id || `outlook-draft-${Date.now()}` };
    },

    getEmail: async (messageId) => {
      const msg = await graphFetch<any>(
        accessToken,
        `/me/messages/${encodeURIComponent(messageId)}?$select=${DETAIL_SELECT}`
      );
      const rawContent = String(msg?.body?.content ?? "");
      const bodyText =
        msg?.body?.contentType?.toLowerCase() === "html"
          ? stripHtmlToText(rawContent)
          : rawContent.trim();

      return {
        ...toEmailSummary(msg),
        body: (bodyText || msg.bodyPreview || "").slice(0, MAX_EMAIL_BODY_CHARS),
      } satisfies EmailDetail;
    },

    searchEmails: async (query, maxResults = 10) => {
      const qs = buildMessageQueryParams(query, maxResults);
      const needsConsistency = qs.includes("$search=");
      const res = await graphFetch<{ value?: any[] }>(
        accessToken,
        `/me/messages?${qs}`,
        needsConsistency
          ? { headers: { ConsistencyLevel: "eventual" } }
          : undefined
      );
      let items = (res?.value || []).map(toEmailSummary);

      // Post-filter simple "-from:term" exclusions that Graph cannot run with $filter
      const exclusions = String(query ?? "")
        .match(/-from:(\S+)/gi)
        ?.map((s) => s.replace(/^-from:/i, "").toLowerCase()) || [];
      if (exclusions.length > 0) {
        items = items.filter(
          (m) => !exclusions.some((ex) => m.from.toLowerCase().includes(ex))
        );
      }

      return items;
    },

    listRecent: async (maxResults = 10) => {
      const top = Math.min(Math.max(maxResults || 10, 1), 25);
      const res = await graphFetch<{ value?: any[] }>(
        accessToken,
        `/me/mailFolders/inbox/messages?$top=${top}&$orderby=${encodeURIComponent(
          "receivedDateTime desc"
        )}&$select=${SUMMARY_SELECT}`
      );
      return (res?.value || []).map(toEmailSummary);
    },

    archiveEmail: async (messageId) => {
      await graphFetch(
        accessToken,
        `/me/messages/${encodeURIComponent(messageId)}/move`,
        {
          method: "POST",
          body: JSON.stringify({ destinationId: "archive" }),
        }
      );
    },

    unarchiveEmail: async (messageId) => {
      await graphFetch(
        accessToken,
        `/me/messages/${encodeURIComponent(messageId)}/move`,
        {
          method: "POST",
          body: JSON.stringify({ destinationId: "inbox" }),
        }
      );
    },

    trashEmail: async (messageId) => {
      await graphFetch(
        accessToken,
        `/me/messages/${encodeURIComponent(messageId)}/move`,
        {
          method: "POST",
          body: JSON.stringify({ destinationId: "deleteditems" }),
        }
      );
    },

    untrashEmail: async (messageId) => {
      await graphFetch(
        accessToken,
        `/me/messages/${encodeURIComponent(messageId)}/move`,
        {
          method: "POST",
          body: JSON.stringify({ destinationId: "inbox" }),
        }
      );
    },

    markRead: async (messageId) => {
      await graphFetch(
        accessToken,
        `/me/messages/${encodeURIComponent(messageId)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ isRead: true }),
        }
      );
    },

    markUnread: async (messageId) => {
      await graphFetch(
        accessToken,
        `/me/messages/${encodeURIComponent(messageId)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ isRead: false }),
        }
      );
    },

    starEmail: async (messageId) => {
      await graphFetch(
        accessToken,
        `/me/messages/${encodeURIComponent(messageId)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ flag: { flagStatus: "flagged" } }),
        }
      );
    },

    unstarEmail: async (messageId) => {
      await graphFetch(
        accessToken,
        `/me/messages/${encodeURIComponent(messageId)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ flag: { flagStatus: "notFlagged" } }),
        }
      );
    },

    listLabels: async () => {
      const res = await graphFetch<{
        value?: Array<{ id?: string; displayName?: string }>;
      }>(accessToken, "/me/outlook/masterCategories");
      return (res?.value || []).map((c) => ({
        id: String(c.displayName || c.id || ""),
        name: String(c.displayName || ""),
        type: "user",
      }));
    },

    ensureLabel: async (name) => {
      const clean = String(name ?? "").trim();
      if (!clean) throw new Error("Category name cannot be empty.");
      const existing = await graphFetch<{
        value?: Array<{ displayName?: string }>;
      }>(accessToken, "/me/outlook/masterCategories");
      const match = (existing?.value || []).find(
        (c) => (c.displayName || "").toLowerCase() === clean.toLowerCase()
      );
      if (match?.displayName) {
        return { id: match.displayName, name: match.displayName };
      }
      await graphFetch(accessToken, "/me/outlook/masterCategories", {
        method: "POST",
        body: JSON.stringify({ displayName: clean, color: "preset7" }),
      });
      return { id: clean, name: clean };
    },

    labelEmail: async (messageId, labelIds) => {
      const msg = await graphFetch<{ categories?: string[] }>(
        accessToken,
        `/me/messages/${encodeURIComponent(messageId)}?$select=categories`
      );
      const merged = Array.from(
        new Set([...(msg?.categories || []), ...labelIds.filter(Boolean)])
      );
      await graphFetch(
        accessToken,
        `/me/messages/${encodeURIComponent(messageId)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ categories: merged }),
        }
      );
    },

    forwardEmail: async (messageId, to, note) => {
      const address = extractEmailAddress(to);
      await graphFetch(
        accessToken,
        `/me/messages/${encodeURIComponent(messageId)}/forward`,
        {
          method: "POST",
          body: JSON.stringify({
            comment: note || "",
            toRecipients: [{ emailAddress: { address } }],
          }),
        }
      );
      return { id: `outlook-fwd-${Date.now()}` };
    },
  };
}
