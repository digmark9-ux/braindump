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
  onEdit: () => void;
  onReset: () => void;
}

function isEmailLike(item: unknown): item is { from?: string; subject?: string; snippet?: string; body?: string; date?: string; to?: string } {
  return (
    typeof item === "object" &&
    item !== null &&
    ("subject" in item || "from" in item) &&
    ("snippet" in item || "body" in item || "to" in item)
  );
}

function isEventLike(item: unknown): item is { summary?: string; start?: string; end?: string; description?: string } {
  return (
    typeof item === "object" &&
    item !== null &&
    "summary" in item &&
    "start" in item
  );
}

function isDraftLike(item: unknown): item is { to?: string; subject?: string; body?: string; preview?: string; id?: string } {
  return (
    typeof item === "object" &&
    item !== null &&
    "to" in item &&
    "subject" in item
  );
}

function formatShortTime(value?: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function SmartDataPreview({ data }: { data: unknown }) {
  if (data === null || data === undefined) return null;

  if (typeof data === "string") {
    return (
      <div className="rich-prose">
        {data.split("\n").map((line, i) => (
          <p key={i}>{line || "\u00A0"}</p>
        ))}
      </div>
    );
  }

  if (Array.isArray(data) && data.length > 0) {
    if (data.every(isEventLike)) {
      return (
        <div className="rich-grid">
          {data.map((ev, i) => (
            <div key={i} className="rich-item">
              <div className="rich-item-head">
                <strong>{ev.summary || "Untitled event"}</strong>
                <span className="rich-meta">{formatShortTime(ev.start)}</span>
              </div>
              {ev.description && <p className="rich-body">{ev.description}</p>}
            </div>
          ))}
        </div>
      );
    }
    if (data.every(isEmailLike)) {
      return (
        <div className="rich-grid">
          {data.map((email, i) => (
            <div key={i} className="rich-item">
              <div className="rich-item-head">
                <strong>{email.subject || "(No subject)"}</strong>
                {email.date && <span className="rich-meta">{formatShortTime(email.date)}</span>}
              </div>
              {email.from && <div className="rich-sub">From: {email.from}</div>}
              {email.to && !email.from && <div className="rich-sub">To: {email.to}</div>}
              {(email.body || email.snippet) && (
                <p className="rich-body">{(email.body || email.snippet || "").slice(0, 220)}</p>
              )}
            </div>
          ))}
        </div>
      );
    }
  }

  if (typeof data === "object" && !Array.isArray(data)) {
    const obj = data as Record<string, unknown>;
    const blocks: React.ReactNode[] = [];

    if (typeof obj.summary === "string" || typeof obj.brief === "string") {
      const text = (obj.summary ?? obj.brief) as string;
      blocks.push(
        <div key="summary" className="rich-prose">
          <div className="rich-section-label">AI Summary</div>
          {text.split("\n").map((line, i) => (
            <p key={i}>{line || "\u00A0"}</p>
          ))}
        </div>
      );
    }

    if (Array.isArray(obj.drafts) && obj.drafts.length > 0 && obj.drafts.every(isDraftLike)) {
      blocks.push(
        <div key="drafts" className="rich-grid">
          <div className="rich-section-label">Drafts ({obj.drafts.length})</div>
          {obj.drafts.map((draft, i) => (
            <div key={i} className="rich-item draft-card">
              <div className="rich-item-head">
                <strong>{draft.subject || "(No subject)"}</strong>
                <span className="badge badge-blueprint">Draft</span>
              </div>
              <div className="rich-sub">To: {draft.to}</div>
              {(draft.body || draft.preview) && (
                <p className="rich-body">{draft.body || draft.preview}</p>
              )}
            </div>
          ))}
        </div>
      );
    }

    if (Array.isArray(obj.emails) && obj.emails.length > 0 && obj.emails.every(isEmailLike)) {
      blocks.push(
        <div key="emails" className="rich-grid">
          <div className="rich-section-label">Emails ({obj.emails.length})</div>
          {obj.emails.map((email, i) => (
            <div key={i} className="rich-item">
              <div className="rich-item-head">
                <strong>{email.subject || "(No subject)"}</strong>
                {email.date && <span className="rich-meta">{formatShortTime(email.date)}</span>}
              </div>
              {email.from && <div className="rich-sub">From: {email.from}</div>}
              {(email.snippet || email.body) && (
                <p className="rich-body">{(email.snippet || email.body || "").slice(0, 200)}</p>
              )}
            </div>
          ))}
        </div>
      );
    }

    if (Array.isArray(obj.events) && obj.events.length > 0 && obj.events.every(isEventLike)) {
      blocks.push(
        <div key="events" className="rich-grid">
          <div className="rich-section-label">Calendar Events ({obj.events.length})</div>
          {obj.events.map((ev, i) => (
            <div key={i} className="rich-item">
              <div className="rich-item-head">
                <strong>{ev.summary || "Untitled event"}</strong>
                <span className="rich-meta">{formatShortTime(ev.start)}</span>
              </div>
              {ev.description && <p className="rich-body">{ev.description}</p>}
            </div>
          ))}
        </div>
      );
    }

    if (blocks.length > 0) {
      return <div className="rich-stack">{blocks}</div>;
    }
  }

  return (
    <pre className="code-block" style={{ marginTop: "0.75rem", maxHeight: "280px" }}>
      <code>{JSON.stringify(data, null, 2)}</code>
    </pre>
  );
}

export default function ResultView({
  title,
  runResult,
  onApprove,
  onFixWithAI,
  onEdit,
  onReset,
}: ResultViewProps) {
  const isSuccess = runResult.success;
  const trace = runResult.trace ?? [];
  const [visibleSteps, setVisibleSteps] = useState(trace.length > 0 ? 0 : 0);
  const [showRawJson, setShowRawJson] = useState(false);

  // Sequentially replay the genuine execution trace steps for visual clarity
  useEffect(() => {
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
    }, 240);
    return () => window.clearInterval(timer);
  }, [trace.length, runResult]);

  return (
    <>
      <div className="card">
        <div className="card-header">
          <span className="card-title">{title}</span>
          <span
            className={`badge ${
              runResult.dryRun
                ? "badge-dry-run"
                : isSuccess
                ? "badge-success"
                : "badge-error"
            }`}
          >
            {runResult.dryRun ? "Dry Run" : isSuccess ? "Live Run" : "Error"}
          </span>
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

        {/* Smart rendered data */}
        {runResult.data !== undefined && runResult.data !== null && (
          <div className="output-section">
            <div className="trace-header">
              <span>Output</span>
              <button
                className="code-toggle"
                onClick={() => setShowRawJson((v) => !v)}
              >
                {showRawJson ? "Rich view" : "Raw JSON"}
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
        {runResult.dryRun && isSuccess && (
          <button className="btn btn-success" onClick={onApprove}>
            ✅ Approve &amp; Run for Real
          </button>
        )}
      </div>
    </>
  );
}
