"use client";

import { useEffect, useState } from "react";
import type { TraceStep } from "@/lib/connectors/trace";

const CONNECTOR_LABELS: Record<string, string> = {
  gmail: "Gmail",
  google_sheets: "Sheets",
  google_calendar: "Calendar",
  ai: "AI",
};

interface ResultViewProps {
  title: string;
  mode?: "task" | "automation";
  runResult: {
    success: boolean;
    message: string;
    data?: unknown;
    dryRun?: boolean;
    durationMs?: number;
    trace?: TraceStep[];
  };
  onApprove: () => void;
  onFixWithAI: () => void;
  onPromoteToAutomation?: () => void;
  onFeedback?: (rating: "up" | "down", note?: string) => void;
  onEdit: () => void;
  onReset: () => void;
}

function humanizeKey(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPrimitive(value: unknown): value is string | number | boolean | null {
  return (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  );
}

function formatPrimitive(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}

function formatShortTime(value?: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function isEventLike(item: unknown): item is Record<string, unknown> {
  return isPlainObject(item) && "summary" in item && "start" in item;
}

function isDraftLike(item: unknown): item is Record<string, unknown> {
  return isPlainObject(item) && "to" in item && "subject" in item && !("from" in item);
}

function isEmailLike(item: unknown): item is Record<string, unknown> {
  return (
    isPlainObject(item) &&
    ("subject" in item || "snippet" in item) &&
    !("start" in item && "summary" in item)
  );
}

function ProseBlock({ text, label }: { text: string; label?: string }) {
  return (
    <div className="rich-prose">
      {label && <div className="rich-section-label">{label}</div>}
      {text.split("\n").map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} style={{ height: "0.45rem" }} />;
        if (/^#{1,3}\s+/.test(trimmed)) {
          return (
            <div key={i} style={{ fontWeight: 700, marginTop: i > 0 ? "0.45rem" : 0 }}>
              {trimmed.replace(/^#{1,3}\s+/, "").replace(/\*\*/g, "")}
            </div>
          );
        }
        return <p key={i}>{trimmed.replace(/\*\*/g, "")}</p>;
      })}
    </div>
  );
}

function GenericObjectCard({ item, index }: { item: Record<string, unknown>; index?: number }) {
  const entries = Object.entries(item).filter(([, v]) => v !== undefined && v !== "");
  const titleKey = ["title", "name", "subject", "summary", "vendor", "company", "task", "item"].find(
    (k) => typeof item[k] === "string" && String(item[k]).trim().length > 0
  );
  const subtitleKey = ["from", "sender", "to", "recipient", "role", "email", "category"].find(
    (k) => k !== titleKey && typeof item[k] === "string" && String(item[k]).trim().length > 0
  );
  const bodyKey = ["body", "snippet", "description", "preview", "message", "notes", "summary"].find(
    (k) => k !== titleKey && k !== subtitleKey && typeof item[k] === "string" && String(item[k]).trim().length > 0
  );

  const visibleEntries = entries.filter(
    ([k]) =>
      k !== titleKey &&
      k !== subtitleKey &&
      k !== bodyKey &&
      !(k === "id" && entries.length > 2) &&
      k !== "threadId" &&
      k !== "messageIdHeader"
  );

  return (
    <div className="rich-item">
      <div className="rich-item-head">
        <strong>
          {titleKey
            ? String(item[titleKey])
            : index !== undefined
            ? `Item ${index + 1}`
            : "Details"}
        </strong>
        {typeof item.date === "string" && (
          <span className="rich-meta">{formatShortTime(item.date)}</span>
        )}
      </div>
      {subtitleKey && (
        <div className="rich-sub">
          {humanizeKey(subtitleKey)}: {String(item[subtitleKey])}
        </div>
      )}
      {bodyKey && (
        <p className="rich-body">{String(item[bodyKey]).slice(0, 320)}</p>
      )}
      {visibleEntries.filter(([k]) => k !== "date").length > 0 && (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "0.4rem 0.9rem",
            marginTop: bodyKey || titleKey ? "0.45rem" : 0,
            fontSize: "0.78rem",
            color: "var(--text-muted)",
          }}
        >
          {visibleEntries
            .filter(([k]) => k !== "date")
            .map(([k, v]) => (
              <span key={k}>
                <strong style={{ color: "#cbd5e1", fontWeight: 600 }}>
                  {humanizeKey(k)}:
                </strong>{" "}
                {isPrimitive(v) ? formatPrimitive(v) : JSON.stringify(v)}
              </span>
            ))}
        </div>
      )}
    </div>
  );
}

function RenderArray({
  items,
  label,
}: {
  items: unknown[];
  label?: string;
}) {
  if (items.length === 0) {
    return (
      <div className="rich-prose" style={{ color: "var(--text-muted)" }}>
        {label && <div className="rich-section-label">{label}</div>}
        <p>No items returned.</p>
      </div>
    );
  }

  const sectionLabel = label ? `${label} (${items.length})` : undefined;

  if (items.every(isPrimitive)) {
    return (
      <div className="rich-prose">
        {sectionLabel && <div className="rich-section-label">{sectionLabel}</div>}
        <ul style={{ paddingLeft: "1.2rem", display: "grid", gap: "0.25rem" }}>
          {items.map((val, i) => (
            <li key={i}>{formatPrimitive(val)}</li>
          ))}
        </ul>
      </div>
    );
  }

  if (items.every(isEventLike)) {
    return (
      <div className="rich-grid">
        {sectionLabel && <div className="rich-section-label">{sectionLabel}</div>}
        {items.map((ev, i) => (
          <div key={i} className="rich-item">
            <div className="rich-item-head">
              <strong>{String(ev.summary || "Untitled event")}</strong>
              <span className="rich-meta">{formatShortTime(ev.start)}</span>
            </div>
            {typeof ev.description === "string" && ev.description && (
              <p className="rich-body">{ev.description}</p>
            )}
          </div>
        ))}
      </div>
    );
  }

  if (items.every(isDraftLike)) {
    return (
      <div className="rich-grid">
        {sectionLabel && <div className="rich-section-label">{sectionLabel}</div>}
        {items.map((draft, i) => (
          <div key={i} className="rich-item draft-card">
            <div className="rich-item-head">
              <strong>{String(draft.subject || "(No subject)")}</strong>
              <span className="badge badge-blueprint">Draft</span>
            </div>
            <div className="rich-sub">To: {String(draft.to)}</div>
            {(typeof draft.body === "string" || typeof draft.preview === "string") && (
              <p className="rich-body">
                {String(draft.body || draft.preview)}
              </p>
            )}
          </div>
        ))}
      </div>
    );
  }

  if (items.every(isEmailLike)) {
    const isSentList = Boolean(label && /sent/i.test(label));
    return (
      <div className="rich-grid">
        {sectionLabel && <div className="rich-section-label">{sectionLabel}</div>}
        {items.map((email, i) => (
          <div key={i} className="rich-item">
            <div className="rich-item-head">
              <strong>{String(email.subject || "(No subject)")}</strong>
              {typeof email.date === "string" && email.date ? (
                <span className="rich-meta">{formatShortTime(email.date)}</span>
              ) : isSentList ? (
                <span className="badge badge-success">Sent</span>
              ) : null}
            </div>
            {typeof email.from === "string" && email.from && (
              <div className="rich-sub">From: {email.from}</div>
            )}
            {typeof email.to === "string" && email.to && !email.from && (
              <div className="rich-sub">To: {email.to}</div>
            )}
            {(typeof email.body === "string" && email.body) ||
            (typeof email.snippet === "string" && email.snippet) ? (
              <p className="rich-body">
                {String(email.body || email.snippet).slice(0, 260)}
              </p>
            ) : null}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="rich-grid">
      {sectionLabel && <div className="rich-section-label">{sectionLabel}</div>}
      {items.map((item, i) =>
        isPlainObject(item) ? (
          <GenericObjectCard key={i} item={item} index={i} />
        ) : (
          <div key={i} className="rich-item">
            <span>{formatPrimitive(item)}</span>
          </div>
        )
      )}
    </div>
  );
}

function SmartDataPreview({ data, depth = 0 }: { data: unknown; depth?: number }) {
  if (data === null || data === undefined) return null;

  if (typeof data === "string") {
    return <ProseBlock text={data} />;
  }

  if (isPrimitive(data)) {
    return (
      <div className="rich-prose">
        <p>{formatPrimitive(data)}</p>
      </div>
    );
  }

  if (Array.isArray(data)) {
    return <RenderArray items={data} />;
  }

  if (isPlainObject(data)) {
    const entries = Object.entries(data).filter(([, v]) => v !== undefined);
    const shortPrimitives = entries.filter(
      ([, v]) => isPrimitive(v) && (typeof v !== "string" || v.length <= 80)
    );
    const longStrings = entries.filter(
      ([, v]) => typeof v === "string" && v.length > 80
    );
    const arrays = entries.filter(([, v]) => Array.isArray(v)) as Array<[string, unknown[]]>;
    const objects = entries.filter(([, v]) => isPlainObject(v)) as Array<
      [string, Record<string, unknown>]
    >;

    if (depth > 2) {
      return <GenericObjectCard item={data} />;
    }

    return (
      <div className="rich-stack">
        {shortPrimitives.length > 0 && (
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "0.5rem",
            }}
          >
            {shortPrimitives.map(([k, v]) => (
              <div
                key={k}
                className="rich-item"
                style={{ padding: "0.5rem 0.8rem", display: "inline-flex", gap: "0.4rem", alignItems: "baseline" }}
              >
                <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                  {humanizeKey(k)}:
                </span>
                <strong style={{ fontSize: "0.86rem" }}>{formatPrimitive(v)}</strong>
              </div>
            ))}
          </div>
        )}

        {longStrings.map(([k, v]) => (
          <ProseBlock key={k} label={humanizeKey(k)} text={String(v)} />
        ))}

        {arrays.map(([k, arr]) => (
          <RenderArray key={k} label={humanizeKey(k)} items={arr} />
        ))}

        {objects.map(([k, obj]) => (
          <div key={k}>
            <div className="rich-section-label">{humanizeKey(k)}</div>
            <SmartDataPreview data={obj} depth={depth + 1} />
          </div>
        ))}
      </div>
    );
  }

  return null;
}

export default function ResultView({
  title,
  mode = "task",
  runResult,
  onApprove,
  onFixWithAI,
  onPromoteToAutomation,
  onFeedback,
  onEdit,
  onReset,
}: ResultViewProps) {
  const isSuccess = runResult.success;
  const trace = runResult.trace ?? [];
  const [visibleSteps, setVisibleSteps] = useState(0);
  const [showRawJson, setShowRawJson] = useState(false);
  const [rating, setRating] = useState<"up" | "down" | null>(null);
  const [feedbackNote, setFeedbackNote] = useState("");
  const [feedbackSent, setFeedbackSent] = useState(false);

  // Sequentially replay the genuine execution trace steps for visual clarity
  useEffect(() => {
    setRating(null);
    setFeedbackNote("");
    setFeedbackSent(false);
    if (trace.length === 0) {
      setVisibleSteps(0);
      return;
    }
    setVisibleSteps(1);
    let current = 1;
    const timer = window.setInterval(() => {
      current += 1;
      if (current >= trace.length) {
        setVisibleSteps(trace.length);
        window.clearInterval(timer);
      } else {
        setVisibleSteps(current);
      }
    }, 220);
    return () => window.clearInterval(timer);
  }, [trace.length, runResult]);

  const sendFeedback = (nextRating: "up" | "down", note?: string) => {
    setRating(nextRating);
    if (nextRating === "up" || note) {
      setFeedbackSent(true);
      onFeedback?.(nextRating, note);
    }
  };

  return (
    <>
      <div className="card">
        <div className="card-header">
          <span className="card-title">{title}</span>
          <div style={{ display: "inline-flex", gap: "0.35rem", alignItems: "center" }}>
            <span className={`badge ${mode === "automation" ? "badge-automation" : "badge-task"}`}>
              {mode === "automation" ? "Automation" : "Task"}
            </span>
            <span
              className={`badge ${
                runResult.dryRun
                  ? "badge-dry-run"
                  : isSuccess
                  ? "badge-success"
                  : "badge-error"
              }`}
            >
              {runResult.dryRun ? "Preview" : isSuccess ? "Completed" : "Error"}
            </span>
          </div>
        </div>

        <div className={`result ${isSuccess ? "result-success" : "result-error"}`}>
          <p className="result-message" style={{ fontWeight: 500 }}>
            {runResult.message}
          </p>
        </div>

        {/* Animated real execution trace */}
        {trace.length > 0 && (
          <div className="trace-section">
            <div className="trace-header">
              <span>Execution Trace ({Math.min(visibleSteps, trace.length)}/{trace.length})</span>
              {runResult.durationMs !== undefined && (
                <span>{runResult.durationMs}ms total</span>
              )}
            </div>
            <div className="trace-list">
              {trace.slice(0, visibleSteps).map((step) => (
                <div
                  key={step.id}
                  className={`trace-row ${step.status === "error" ? "trace-error" : ""}`}
                >
                  <span className="trace-status">
                    {step.status === "success" ? "✓" : "✕"}
                  </span>
                  <span className={`flow-connector connector-${step.connector}`}>
                    {CONNECTOR_LABELS[step.connector] ?? step.connector}
                  </span>
                  <div className="trace-content">
                    <span className="trace-label">{step.label}</span>
                    {step.detail && <span className="trace-detail">{step.detail}</span>}
                  </div>
                  <span className="trace-time">{step.durationMs}ms</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Smart rendered output — never dumps raw JSON unless toggled */}
        {runResult.data !== undefined && runResult.data !== null && (
          <div className="output-section">
            <div className="trace-header">
              <span>Summary</span>
              <button
                className="code-toggle"
                onClick={() => setShowRawJson((v) => !v)}
              >
                {showRawJson ? "Card view" : "Raw JSON"}
              </button>
            </div>
            {showRawJson ? (
              <pre className="code-block" style={{ maxHeight: "280px" }}>
                <code>{JSON.stringify(runResult.data, null, 2)}</code>
              </pre>
            ) : (
              <SmartDataPreview data={runResult.data} />
            )}
          </div>
        )}

        {trace.length === 0 && runResult.durationMs !== undefined && (
          <p className="hint-text">Completed in {runResult.durationMs}ms</p>
        )}

        {/* Tester feedback bar */}
        {onFeedback && (
          <div className="feedback-bar">
            {feedbackSent ? (
              <span className="hint-text" style={{ marginTop: 0, color: "#86efac" }}>
                ✓ Thanks — feedback recorded so BrainDump can improve.
              </span>
            ) : (
              <>
                <span className="hint-text" style={{ marginTop: 0 }}>
                  How did this turn out?
                </span>
                <div style={{ display: "inline-flex", gap: "0.35rem" }}>
                  <button
                    type="button"
                    className={`thumb-btn ${rating === "up" ? "active-up" : ""}`}
                    onClick={() => sendFeedback("up")}
                    aria-label="Thumbs up"
                  >
                    👍
                  </button>
                  <button
                    type="button"
                    className={`thumb-btn ${rating === "down" ? "active-down" : ""}`}
                    onClick={() => setRating("down")}
                    aria-label="Thumbs down"
                  >
                    👎
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {rating === "down" && !feedbackSent && onFeedback && (
          <div className="refine-row" style={{ marginTop: "0.55rem" }}>
            <input
              type="text"
              placeholder="What went wrong or could be better?"
              value={feedbackNote}
              onChange={(e) => setFeedbackNote(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && feedbackNote.trim()) {
                  sendFeedback("down", feedbackNote.trim());
                }
              }}
            />
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => sendFeedback("down", feedbackNote.trim() || "Needs improvement")}
            >
              Send
            </button>
          </div>
        )}
      </div>

      <div className="submit-row">
        <button className="btn btn-outline" onClick={onReset}>
          ← Home
        </button>
        <button className="btn btn-outline" onClick={onEdit}>
          Edit
        </button>
        {!isSuccess && (
          <button className="btn btn-primary" onClick={onFixWithAI}>
            ✨ Fix with AI
          </button>
        )}
        {mode === "task" && isSuccess && !runResult.dryRun && onPromoteToAutomation && (
          <button className="btn btn-outline" onClick={onPromoteToAutomation}>
            🔁 Turn into Automation
          </button>
        )}
        {runResult.dryRun && isSuccess && (
          <button className="btn btn-success" onClick={onApprove}>
            {mode === "automation" ? "✅ Approve & Run Live" : "✅ Run Task Now"}
          </button>
        )}
      </div>
    </>
  );
}
