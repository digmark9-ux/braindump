"use client";

/**
 * /admin/feedback
 * ───────────────
 * Tester feedback & learning-loop dashboard:
 * - View sanitized 👍/👎 ratings and implicit fix_with_ai signals
 * - Promote great feedback into reusable few-shot PromptExamples
 * - Approve / pause / delete examples used by /api/automate
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { SessionProvider, useSession, signIn } from "next-auth/react";

interface FeedbackRow {
  id: string;
  kind: string;
  rating: "up" | "down" | null;
  mode: "task" | "automation" | null;
  title: string;
  prompt: string;
  note: string;
  blueprint: string | null;
  createdAt: string;
}

interface ExampleRow {
  id: string;
  prompt: string;
  mode: "task" | "automation";
  blueprint: string;
  tags: string;
  approved: boolean;
  usedCount: number;
  createdAt: string;
}

interface FeedbackStats {
  total: number;
  up: number;
  down: number;
  fixes: number;
  approvedExamples: number;
  pendingExamples: number;
}

export default function AdminFeedbackPage() {
  return (
    <SessionProvider>
      <FeedbackDashboard />
    </SessionProvider>
  );
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function FeedbackDashboard() {
  const { data: session, status } = useSession();
  const [loading, setLoading] = useState(true);
  const [dbConnected, setDbConnected] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [stats, setStats] = useState<FeedbackStats>({
    total: 0,
    up: 0,
    down: 0,
    fixes: 0,
    approvedExamples: 0,
    pendingExamples: 0,
  });
  const [feedback, setFeedback] = useState<FeedbackRow[]>([]);
  const [examples, setExamples] = useState<ExampleRow[]>([]);
  const [filter, setFilter] = useState<
    "all" | "user_feedback" | "down" | "up" | "fix_with_ai" | "capability_gap"
  >("all");
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/feedback");
      if (!res.ok) {
        setLoading(false);
        return;
      }
      const data = await res.json();
      setDbConnected(Boolean(data.dbConnected));
      setIsAdmin(Boolean(data.isGlobalAdmin));
      setStats(data.stats);
      setFeedback(Array.isArray(data.feedback) ? data.feedback : []);
      setExamples(Array.isArray(data.examples) ? data.examples : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (session) {
      loadData();
    } else if (status !== "loading") {
      setLoading(false);
    }
  }, [session, status, loadData]);

  const promoteFeedback = async (row: FeedbackRow) => {
    if (!row.prompt || !row.blueprint) return;
    const res = await fetch("/api/examples", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt: row.prompt,
        mode: row.mode ?? "task",
        blueprint: row.blueprint,
        approved: true,
      }),
    });
    if (res.ok) {
      setNotice("Promoted to approved few-shot example.");
      loadData();
    }
  };

  const toggleExample = async (ex: ExampleRow) => {
    const res = await fetch("/api/examples", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: ex.id, approved: !ex.approved }),
    });
    if (res.ok) {
      setNotice(ex.approved ? "Example paused." : "Example approved for live retrieval.");
      loadData();
    }
  };

  const deleteExample = async (id: string) => {
    const res = await fetch(`/api/examples?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setNotice("Example deleted.");
      loadData();
    }
  };

  const filteredFeedback = useMemo(() => {
    return feedback.filter((row) => {
      if (filter === "up") return row.rating === "up";
      if (filter === "down") return row.rating === "down";
      if (filter === "user_feedback") return row.kind === "user_feedback";
      if (filter === "fix_with_ai") return row.kind === "fix_with_ai";
      if (filter === "capability_gap") return row.kind === "capability_gap";
      return true;
    });
  }, [feedback, filter]);

  const positiveRate =
    stats.up + stats.down > 0
      ? `${Math.round((stats.up / (stats.up + stats.down)) * 100)}%`
      : "—";

  if (status === "loading" || loading) {
    return (
      <div className="container">
        <div className="loading" style={{ minHeight: "65vh" }}>
          <div className="spinner" />
          <span>Loading learning dashboard...</span>
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="container">
        <div className="signin-page">
          <h1>Feedback &amp; Learning Loop</h1>
          <p className="signin-sub">
            Sign in with Google or Microsoft to inspect tester feedback and approve few-shot examples.
          </p>
          <div className="signin-actions">
            <button className="btn-google" onClick={() => signIn("google")}>
              Continue with Google
            </button>
            <button className="btn-microsoft" onClick={() => signIn("azure-ad")}>
              Continue with Microsoft
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="container">
      <nav className="topbar">
        <Link href="/" className="brand" style={{ textDecoration: "none" }}>
          <span>🧠</span>
          <span>BrainDump</span>
        </Link>
        <div style={{ display: "inline-flex", gap: "0.5rem", alignItems: "center" }}>
          <span className={`badge ${dbConnected ? "badge-success" : "badge-dry-run"}`}>
            {dbConnected ? "Postgres Connected" : "Local Fallback"}
          </span>
          <span className="badge badge-muted">
            {isAdmin ? "Admin view" : "Your items"}
          </span>
          <Link href="/" className="btn btn-outline btn-sm" style={{ textDecoration: "none" }}>
            ← Back to App
          </Link>
        </div>
      </nav>

      <div className="section-head" style={{ marginBottom: "1.1rem" }}>
        <div>
          <h2>Tester Feedback &amp; Few-Shot Learning</h2>
          <p style={{ fontSize: "0.84rem", color: "var(--text-muted)", marginTop: "0.15rem" }}>
            Review sanitized ratings, spot auto-fix failures, and approve winning patterns injected into future prompts.
          </p>
        </div>
        <button className="btn btn-outline btn-sm" onClick={loadData}>
          ↻ Refresh
        </button>
      </div>

      {notice && (
        <div className="result result-success" style={{ marginBottom: "1rem" }}>
          <span style={{ fontSize: "0.85rem" }}>✓ {notice}</span>
        </div>
      )}

      {!dbConnected && (
        <div className="card" style={{ borderColor: "rgba(245, 158, 11, 0.4)" }}>
          <div className="card-header">
            <span className="card-title">Connect PostgreSQL to persist learning data</span>
            <span className="badge badge-dry-run">Setup</span>
          </div>
          <p className="card-description" style={{ marginBottom: "0.65rem" }}>
            BrainDump is running safely in fallback mode (using built-in few-shot examples and logging feedback to Vercel logs). Once you add a Neon, Supabase, or Vercel Postgres database:
          </p>
          <pre className="code-block">
            <code>{`# 1. Add DATABASE_URL (and optional ADMIN_EMAILS) in Vercel Environment Variables
# 2. Push the Prisma schema once from your terminal:
npx prisma db push`}</code>
          </pre>
        </div>
      )}

      {/* KPI Strip */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
          gap: "0.65rem",
          marginBottom: "1.6rem",
        }}
      >
        <div className="card" style={{ marginBottom: 0, padding: "0.9rem" }}>
          <div className="hint-text" style={{ marginTop: 0 }}>Feedback</div>
          <div style={{ fontSize: "1.45rem", fontWeight: 800 }}>{stats.total}</div>
        </div>
        <div className="card" style={{ marginBottom: 0, padding: "0.9rem" }}>
          <div className="hint-text" style={{ marginTop: 0 }}>Positive rate</div>
          <div style={{ fontSize: "1.45rem", fontWeight: 800, color: "#4ade80" }}>{positiveRate}</div>
        </div>
        <div className="card" style={{ marginBottom: 0, padding: "0.9rem" }}>
          <div className="hint-text" style={{ marginTop: 0 }}>Auto-fixes</div>
          <div style={{ fontSize: "1.45rem", fontWeight: 800, color: "#fbbf24" }}>{stats.fixes}</div>
        </div>
        <div className="card" style={{ marginBottom: 0, padding: "0.9rem" }}>
          <div className="hint-text" style={{ marginTop: 0 }}>Approved examples</div>
          <div style={{ fontSize: "1.45rem", fontWeight: 800, color: "#60a5fa" }}>{stats.approvedExamples}</div>
        </div>
      </div>

      {/* Approved / Pending Few-Shot Examples */}
      <div className="section-block">
        <div className="section-head">
          <h2>Few-Shot Examples ({examples.length})</h2>
        </div>
        {examples.length === 0 ? (
          <div className="empty-state" style={{ padding: "1.5rem" }}>
            <p style={{ margin: 0 }}>
              No DB examples yet. Built-in curated examples are active automatically. Thumbs-up a run with a blueprint to create your first candidate!
            </p>
          </div>
        ) : (
          <div className="triage-list">
            {examples.map((ex) => (
              <div key={ex.id} className="auto-card">
                <div className="auto-card-top">
                  <span className="auto-card-title">{ex.prompt}</span>
                  <div style={{ display: "inline-flex", gap: "0.3rem", flexShrink: 0 }}>
                    <span className={`badge ${ex.mode === "automation" ? "badge-automation" : "badge-task"}`}>
                      {ex.mode === "automation" ? "Auto" : "Task"}
                    </span>
                    <span className={`badge ${ex.approved ? "badge-success" : "badge-dry-run"}`}>
                      {ex.approved ? "Active" : "Pending"}
                    </span>
                  </div>
                </div>
                <div className="auto-card-meta">
                  <span>Used {ex.usedCount} time{ex.usedCount === 1 ? "" : "s"}</span>
                  {ex.tags && <span>· {ex.tags}</span>}
                </div>
                <div className="auto-card-actions">
                  <button className="btn btn-primary btn-sm" onClick={() => toggleExample(ex)}>
                    {ex.approved ? "Pause" : "Approve"}
                  </button>
                  <button className="btn btn-danger btn-sm" onClick={() => deleteExample(ex.id)}>
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Recent Feedback */}
      <div className="section-block">
        <div className="section-head">
          <h2>Recent Feedback ({filteredFeedback.length})</h2>
          <div className="filter-pills">
            {(["all", "user_feedback", "down", "up", "fix_with_ai", "capability_gap"] as const).map((f) => (
              <button
                key={f}
                className={`filter-pill ${filter === f ? "active" : ""}`}
                onClick={() => setFilter(f)}
              >
                {f === "all"
                  ? "All"
                  : f === "user_feedback"
                  ? "Feedback notes"
                  : f === "down"
                  ? "Issues"
                  : f === "up"
                  ? "Wins"
                  : f === "fix_with_ai"
                  ? "Auto-fixes"
                  : "Not yet asks"}
              </button>
            ))}
          </div>
        </div>
        {filteredFeedback.length === 0 ? (
          <div className="empty-state" style={{ padding: "1.5rem" }}>
            <p style={{ margin: 0 }}>No feedback recorded yet for this filter.</p>
          </div>
        ) : (
          <div className="triage-list">
            {filteredFeedback.map((row) => (
              <div key={row.id} className="auto-card">
                <div className="auto-card-top">
                  <span className="auto-card-title">
                    {row.rating === "up" ? "👍 " : row.rating === "down" ? "👎 " : ""}
                    {row.title || row.kind}
                  </span>
                  <div style={{ display: "inline-flex", gap: "0.3rem", flexShrink: 0 }}>
                    <span className="badge badge-muted">{row.kind}</span>
                    {row.mode && (
                      <span className={`badge ${row.mode === "automation" ? "badge-automation" : "badge-task"}`}>
                        {row.mode}
                      </span>
                    )}
                  </div>
                </div>
                {row.prompt && (
                  <p style={{ fontSize: "0.82rem", color: "#dbeafe" }}>
                    Prompt: &ldquo;{row.prompt}&rdquo;
                  </p>
                )}
                {row.note && (
                  <p className="auto-card-desc" style={{ WebkitLineClamp: 3 }}>
                    {row.note}
                  </p>
                )}
                <div className="auto-card-actions" style={{ justifyContent: "space-between", alignItems: "center" }}>
                  <span className="rich-meta">{formatDate(row.createdAt)}</span>
                  {row.prompt && row.blueprint && (
                    <button className="btn btn-outline btn-sm" onClick={() => promoteFeedback(row)}>
                      + Promote to Example
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
