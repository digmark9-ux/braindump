"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  TriageActionType,
  TriageCategory,
  TriageItem,
  TriageSuggestedAction,
} from "@/app/api/triage/route";
import type { UserPreferences } from "@/lib/preferences";

interface ActionOutcome {
  ok: boolean;
  actionType: TriageActionType;
  headline: string;
  detail?: string;
  meta?: {
    url?: string;
    draftId?: string;
    eventId?: string;
    to?: string;
    subject?: string;
    label?: string;
    tasks?: Array<{ task: string; owner?: string; due?: string; priority?: string }>;
  };
}

interface ItemUIState {
  busy?: boolean;
  outcome?: ActionOutcome;
  error?: string;
  customInput?: string;
  rated?: "up" | "down";
}

const CATEGORY_LABELS: Record<TriageCategory, string> = {
  newsletter: "Newsletter",
  invoice: "Invoice",
  meeting: "Meeting",
  urgent: "Urgent",
  client: "Client",
  receipt: "Receipt",
  outreach: "Outreach",
  update: "Update",
  other: "Email",
};

function formatDate(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

import { DEMO_INBOX_ITEMS, runDemoInboxAction } from "@/lib/demo-data";

interface InteractiveInboxProps {
  demoMode?: boolean;
  preferences?: UserPreferences;
  onObserveAction?: (event: {
    actionType: string;
    category: string;
    from: string;
    label?: string;
  }) => string | null;
  onFeedback?: (payload: {
    kind: string;
    rating: "up" | "down";
    title: string;
    note?: string;
  }) => void;
}

export default function InteractiveInbox({
  demoMode = false,
  preferences,
  onObserveAction,
  onFeedback,
}: InteractiveInboxProps) {
  const [scope, setScope] = useState<"unread" | "recent">("unread");
  const [items, setItems] = useState<TriageItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [scanned, setScanned] = useState(false);
  const [scanError, setScanError] = useState<{ title: string; details?: string } | null>(null);
  const [filter, setFilter] = useState<"all" | "pending" | TriageCategory>("all");
  const [uiMap, setUiMap] = useState<Record<string, ItemUIState>>({});
  const [learnedNotice, setLearnedNotice] = useState<string | null>(null);

  const scanInbox = useCallback(
    async (targetScope: "unread" | "recent") => {
      setLoading(true);
      setScanError(null);
      if (demoMode) {
        await new Promise((r) => setTimeout(r, 220));
        setItems(DEMO_INBOX_ITEMS);
        setUiMap({});
        setFilter("all");
        setScanned(true);
        setLoading(false);
        return;
      }
      try {
        const res = await fetch("/api/triage", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            scope: targetScope,
            maxResults: 6,
            preferences,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setScanError({
            title: data.error || `Scan failed (${res.status})`,
            details: data.details,
          });
          setLoading(false);
          return;
        }
        setItems(Array.isArray(data.items) ? data.items : []);
        setUiMap({});
        setFilter("all");
        setScanned(true);
      } catch (err) {
        setScanError({
          title: "Network error scanning inbox.",
          details: err instanceof Error ? err.message : String(err),
        });
      } finally {
        setLoading(false);
      }
    },
    [demoMode, preferences]
  );

  // Auto-scan unread emails the first time the user opens the Inbox tab
  useEffect(() => {
    if (!scanned && !loading) {
      scanInbox(scope);
    }
  }, [scanned, loading, scope, scanInbox]);

  const runAction = async (
    item: TriageItem,
    actionType: TriageActionType | "custom",
    instruction?: string
  ) => {
    setUiMap((prev) => ({
      ...prev,
      [item.id]: { ...prev[item.id], busy: true, error: undefined },
    }));

    try {
      let data: any;
      if (demoMode) {
        await new Promise((r) => setTimeout(r, 180));
        data = runDemoInboxAction(item, actionType, instruction, preferences);
      } else {
        const res = await fetch("/api/triage/action", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: {
              id: item.id,
              threadId: item.threadId,
              from: item.from,
              subject: item.subject,
              body: item.body,
              snippet: item.snippet,
              messageIdHeader: item.messageIdHeader,
            },
            actionType,
            instruction,
            preferences,
          }),
        });
        data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setUiMap((prev) => ({
            ...prev,
            [item.id]: {
              ...prev[item.id],
              busy: false,
              error: data.details || data.error || "Action failed.",
            },
          }));
          return;
        }
      }

      // Behavioral memory learning (works for archives, trash, stars, labels, replies, sheets, tasks, and undos)
      const newlyLearned = onObserveAction?.({
        actionType: data.actionType,
        category: item.category,
        from: item.from,
        label: data.meta?.label,
      });
      if (newlyLearned) {
        setLearnedNotice(newlyLearned);
      }

      const undoActions = new Set(["unarchive", "untrash", "mark_unread", "unstar"]);
      setUiMap((prev) => ({
        ...prev,
        [item.id]: {
          ...prev[item.id],
          busy: false,
          outcome: undoActions.has(data.actionType)
            ? undefined
            : (data as ActionOutcome),
          customInput: "",
        },
      }));
    } catch (err) {
      setUiMap((prev) => ({
        ...prev,
        [item.id]: {
          ...prev[item.id],
          busy: false,
          error: err instanceof Error ? err.message : "Network error.",
        },
      }));
    }
  };

  const pendingCount = useMemo(
    () => items.filter((item) => !uiMap[item.id]?.outcome).length,
    [items, uiMap]
  );

  const availableCategories = useMemo(() => {
    const set = new Set<TriageCategory>();
    for (const item of items) set.add(item.category);
    return Array.from(set);
  }, [items]);

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (filter === "pending") return !uiMap[item.id]?.outcome;
      if (filter !== "all") return item.category === filter;
      return true;
    });
  }, [items, filter, uiMap]);

  return (
    <div className="section-block">
      <div className="section-head">
        <div>
          <h2>Interactive Inbox</h2>
          <p style={{ fontSize: "0.84rem", color: "var(--text-muted)", marginTop: "0.15rem" }}>
            Read the best points of each email, then tell BrainDump exactly what to do.
          </p>
        </div>
        <div style={{ display: "inline-flex", gap: "0.45rem", alignItems: "center", flexWrap: "wrap" }}>
          <div className="mode-switch">
            <button
              type="button"
              className={`mode-pill ${scope === "unread" ? "active" : ""}`}
              onClick={() => {
                setScope("unread");
                scanInbox("unread");
              }}
            >
              Unread
            </button>
            <button
              type="button"
              className={`mode-pill ${scope === "recent" ? "active" : ""}`}
              onClick={() => {
                setScope("recent");
                scanInbox("recent");
              }}
            >
              Recent
            </button>
          </div>
          <button
            className="btn btn-outline btn-sm"
            disabled={loading}
            onClick={() => scanInbox(scope)}
          >
            {loading ? "Scanning..." : "↻ Refresh"}
          </button>
        </div>
      </div>

      {learnedNotice && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.75rem",
            padding: "0.55rem 0.85rem",
            marginBottom: "0.85rem",
            borderRadius: "9px",
            border: "1px solid var(--border-strong)",
            background: "var(--surface)",
            fontSize: "0.8rem",
            color: "#d4d4d8",
          }}
        >
          <span>
            <strong style={{ color: "var(--text)" }}>Learned:</strong> {learnedNotice}
          </span>
          <button
            type="button"
            className="link-btn"
            onClick={() => setLearnedNotice(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {scanError && (
        <div className="result result-error" style={{ marginBottom: "1rem" }}>
          <p className="result-message" style={{ fontWeight: 600 }}>
            {scanError.title}
          </p>
          {scanError.details && (
            <p
              style={{
                fontSize: "0.78rem",
                marginTop: "0.3rem",
                color: "var(--text-muted)",
                fontFamily: "var(--font-mono)",
              }}
            >
              {scanError.details}
            </p>
          )}
        </div>
      )}

      {loading ? (
        <div className="loading">
          <div className="spinner" />
          <span>Reading your {scope} emails and summarizing the best points...</span>
        </div>
      ) : items.length === 0 ? (
        <div className="empty-state">
          <div style={{ fontSize: "1.8rem" }}>🎉</div>
          <p>
            No {scope} emails found right now. Try switching to{" "}
            <strong>{scope === "unread" ? "Recent" : "Unread"}</strong> or seed demo emails from the Build tab.
          </p>
          <button
            className="btn btn-outline btn-sm"
            onClick={() => {
              const next = scope === "unread" ? "recent" : "unread";
              setScope(next);
              scanInbox(next);
            }}
          >
            Scan {scope === "unread" ? "Recent" : "Unread"}
          </button>
        </div>
      ) : (
        <>
          {/* Filter bar */}
          <div className="filter-pills" style={{ marginBottom: "0.95rem" }}>
            <button
              className={`filter-pill ${filter === "all" ? "active" : ""}`}
              onClick={() => setFilter("all")}
            >
              All ({items.length})
            </button>
            <button
              className={`filter-pill ${filter === "pending" ? "active" : ""}`}
              onClick={() => setFilter("pending")}
            >
              Needs action ({pendingCount})
            </button>
            {availableCategories.map((cat) => (
              <button
                key={cat}
                className={`filter-pill ${filter === cat ? "active" : ""}`}
                onClick={() => setFilter(cat)}
              >
                {CATEGORY_LABELS[cat]}
              </button>
            ))}
          </div>

          <div className="triage-list">
            {filteredItems.map((item) => {
              const ui = uiMap[item.id] ?? {};
              const isDone = Boolean(ui.outcome);

              return (
                <div
                  key={item.id}
                  className={`triage-card ${isDone ? "triage-done" : ""} priority-${item.priority}`}
                >
                  <div className="triage-head">
                    <div className="triage-meta-left">
                      <span className={`cat-pill cat-${item.category}`}>
                        {CATEGORY_LABELS[item.category]}
                      </span>
                      {item.priority === "high" && (
                        <span className="badge badge-error">Urgent</span>
                      )}
                      <span className="triage-sender">{item.from}</span>
                    </div>
                    <span className="rich-meta">{formatDate(item.date)}</span>
                  </div>

                  <div className="triage-subject">{item.subject || "(No subject)"}</div>

                  {/* Best points summary */}
                  <ul className="triage-bullets">
                    {item.summary.map((bullet, i) => (
                      <li key={i}>{bullet}</li>
                    ))}
                  </ul>

                  {/* Conversational AI question */}
                  <div className="triage-question">
                    <span>💬</span>
                    <span>{item.question}</span>
                  </div>

                  {/* Outcome banner when an action has been executed */}
                  {ui.outcome && (
                    <div className="triage-outcome">
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "0.5rem",
                          flexWrap: "wrap",
                        }}
                      >
                        <span style={{ fontWeight: 600 }}>✓ {ui.outcome.headline}</span>
                        <div style={{ display: "inline-flex", gap: "0.35rem", alignItems: "center" }}>
                          {(ui.outcome.actionType === "archive" ||
                            ui.outcome.actionType === "trash" ||
                            ui.outcome.actionType === "mark_read" ||
                            ui.outcome.actionType === "star") && (
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              disabled={ui.busy}
                              onClick={() => {
                                const undoMap: Record<string, TriageActionType> = {
                                  archive: "unarchive",
                                  trash: "untrash",
                                  mark_read: "mark_unread",
                                  star: "unstar",
                                };
                                const undoType = undoMap[ui.outcome!.actionType];
                                if (undoType) runAction(item, undoType);
                              }}
                            >
                              Undo
                            </button>
                          )}
                          {onFeedback && !ui.rated && (
                            <>
                              <button
                                type="button"
                                className="thumb-btn"
                                aria-label="Good result"
                                onClick={() => {
                                  setUiMap((prev) => ({
                                    ...prev,
                                    [item.id]: { ...prev[item.id], rated: "up" },
                                  }));
                                  onFeedback({
                                    kind: "triage_action",
                                    rating: "up",
                                    title: `${item.category}: ${ui.outcome?.actionType}`,
                                  });
                                }}
                              >
                                👍
                              </button>
                              <button
                                type="button"
                                className="thumb-btn"
                                aria-label="Needs improvement"
                                onClick={() => {
                                  setUiMap((prev) => ({
                                    ...prev,
                                    [item.id]: { ...prev[item.id], rated: "down" },
                                  }));
                                  onFeedback({
                                    kind: "triage_action",
                                    rating: "down",
                                    title: `${item.category}: ${ui.outcome?.actionType}`,
                                  });
                                }}
                              >
                                👎
                              </button>
                            </>
                          )}
                          {ui.rated && (
                            <span style={{ fontSize: "0.75rem", color: "#86efac" }}>
                              Saved {ui.rated === "up" ? "👍" : "👎"}
                            </span>
                          )}
                        </div>
                      </div>
                      {ui.outcome.detail && (
                        <p className="triage-outcome-detail">{ui.outcome.detail}</p>
                      )}
                      {Array.isArray(ui.outcome.meta?.tasks) && ui.outcome.meta.tasks.length > 0 && (
                        <ul className="triage-bullets" style={{ marginTop: "0.45rem" }}>
                          {ui.outcome.meta.tasks.map((t, ti) => (
                            <li key={ti}>
                              <strong>{t.task}</strong>
                              {(t.owner || t.due) && (
                                <span style={{ color: "var(--text-muted)", fontSize: "0.78rem" }}>
                                  {" "}
                                  — {[t.owner, t.due].filter(Boolean).join(" · ")}
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                      {ui.outcome.meta?.url && (
                        <a
                          href={ui.outcome.meta.url}
                          target="_blank"
                          rel="noreferrer"
                          className="triage-link"
                        >
                          Open Google Sheet ↗
                        </a>
                      )}
                    </div>
                  )}

                  {ui.error && (
                    <div
                      className="result result-error"
                      style={{ marginTop: "0.6rem", padding: "0.55rem 0.75rem" }}
                    >
                      <span style={{ fontSize: "0.8rem" }}>{ui.error}</span>
                    </div>
                  )}

                  {/* Quick action buttons */}
                  <div className="triage-actions">
                    {item.suggestedActions.map((act: TriageSuggestedAction, idx: number) => (
                      <button
                        key={act.id}
                        type="button"
                        disabled={ui.busy}
                        className={`btn btn-sm ${
                          act.type === "trash"
                            ? "btn-danger"
                            : idx === 0 && !isDone
                            ? "btn-primary"
                            : "btn-outline"
                        }`}
                        onClick={() => runAction(item, act.type, act.instruction)}
                      >
                        {act.type === "trash" ? `🗑 ${act.label}` : act.label}
                      </button>
                    ))}
                    {!item.suggestedActions.some((a) => a.type === "trash") && (
                      <button
                        type="button"
                        disabled={ui.busy}
                        className="btn btn-danger btn-sm"
                        style={{ marginLeft: "auto" }}
                        title="Move to Gmail Trash (recoverable for 30 days)"
                        onClick={() => runAction(item, "trash")}
                      >
                        🗑 Trash
                      </button>
                    )}
                    {ui.busy && (
                      <span
                        style={{
                          fontSize: "0.78rem",
                          color: "var(--text-muted)",
                          marginLeft: "0.25rem",
                        }}
                      >
                        Working...
                      </span>
                    )}
                  </div>

                  {/* Free-text custom command on this specific email */}
                  <div className="refine-row" style={{ marginTop: "0.65rem" }}>
                    <input
                      type="text"
                      placeholder='Tell me anything (e.g. "trash this", "label Finance", "extract tasks", "translate to Hindi", "forward to ...")'
                      value={ui.customInput ?? ""}
                      disabled={ui.busy}
                      onChange={(e) =>
                        setUiMap((prev) => ({
                          ...prev,
                          [item.id]: { ...prev[item.id], customInput: e.target.value },
                        }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && ui.customInput?.trim()) {
                          runAction(item, "custom", ui.customInput);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={ui.busy || !ui.customInput?.trim()}
                      onClick={() => runAction(item, "custom", ui.customInput)}
                    >
                      Go
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
