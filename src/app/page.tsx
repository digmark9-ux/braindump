"use client";

/**
 * BrainDump — Main Page (V0)
 * ──────────────────────────
 * One page. One flow.
 * Type a sentence → see a preview → approve → run.
 */
import { useState } from "react";
import { useSession, signIn, signOut, SessionProvider } from "next-auth/react";

export default function Home() {
  return (
    <SessionProvider>
      <App />
    </SessionProvider>
  );
}

function App() {
  const { data: session, status } = useSession();

  if (status === "loading") {
    return (
      <div className="container">
        <div className="loading">
          <div className="spinner" />
          <span>Loading...</span>
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="container">
        <div className="signin-page">
          <h1>🧠 BrainDump</h1>
          <p>Describe any task in plain English. We'll automate it.</p>
          <button className="btn-google" onClick={() => signIn("google")}>
            <svg width="20" height="20" viewBox="0 0 24 24">
              <path
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                fill="#4285F4"
              />
              <path
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                fill="#34A853"
              />
              <path
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                fill="#FBBC05"
              />
              <path
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                fill="#EA4335"
              />
            </svg>
            Sign in with Google
          </button>
          <p style={{ marginTop: "1.5rem", fontSize: "0.8rem" }}>
            We need access to Gmail, Sheets, and Calendar to run your automations.
          </p>
        </div>
      </div>
    );
  }

  return <MainApp session={session} />;
}

// ─── Types ────────────────────────────────────────────────────

interface AutomationPayload {
  id: string;
  token?: string;
  persisted?: boolean;
  title: string;
  description: string;
  blueprint: any;
  code: string;
}

type AppState =
  | { phase: "input" }
  | { phase: "loading" }
  | {
      phase: "clarification";
      question: string;
      options?: string[];
      originalInput: string;
    }
  | {
      phase: "preview";
      automation: AutomationPayload;
    }
  | {
      phase: "running";
      automation: AutomationPayload;
    }
  | {
      phase: "result";
      automation: AutomationPayload;
      runResult: any;
    };

const STARTER_TEMPLATES = [
  "Every morning, email me a concise AI summary of my unread emails",
  "Create threaded draft replies for my latest 3 unread emails",
  "List my calendar events for today and email me a morning brief",
  "Search my recent 5 emails for invoices and extract amounts as JSON",
];

const SIDE_EFFECT_OPS = new Set([
  "send_email",
  "archive_email",
  "label_email",
  "delete_event",
  "update_event",
  "create_event",
  "append_row",
  "update_cell",
  "create_sheet",
  "create_draft",
]);

function extractPlaceholders(blueprint: any): string[] {
  const found = new Set<string>();
  const text = JSON.stringify(blueprint ?? {});
  const matches = text.matchAll(/\{\{([a-zA-Z0-9_]+)\}\}/g);
  for (const match of matches) {
    found.add(match[1]);
  }
  return Array.from(found);
}

function formatOperationLabel(op: string): string {
  return op
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function formatConnectorLabel(connector: string): string {
  const labels: Record<string, string> = {
    gmail: "Gmail",
    google_sheets: "Sheets",
    google_calendar: "Calendar",
    ai: "AI",
  };
  return labels[connector] ?? connector;
}

// ─── Main App Component ───────────────────────────────────────

function MainApp({ session }: { session: any }) {
  const [state, setState] = useState<AppState>({ phase: "input" });
  const [input, setInput] = useState("");
  const [loadingMessage, setLoadingMessage] = useState("Building your automation...");
  const [errorMessage, setErrorMessage] = useState<{
    title: string;
    details?: string;
  } | null>(null);
  const [params, setParams] = useState<Record<string, string>>({});

  const handleSubmit = async (userInput: string, clarificationAnswer?: string) => {
    const promptInput = clarificationAnswer ? userInput : input;
    setErrorMessage(null);
    setLoadingMessage("Building your automation...");
    setState({ phase: "loading" });

    try {
      const res = await fetch("/api/automate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          input: promptInput,
          clarificationAnswer,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setErrorMessage({
          title: data.error || `Request failed (${res.status})`,
          details: data.details,
        });
        setState({ phase: "input" });
        return;
      }

      if (data.kind === "clarification") {
        setState({
          phase: "clarification",
          question: data.question,
          options: data.options,
          originalInput: promptInput,
        });
        return;
      }

      setParams({});
      setState({ phase: "preview", automation: data.automation });
    } catch (error) {
      setErrorMessage({
        title: "Network error. Please try again.",
        details: error instanceof Error ? error.message : String(error),
      });
      setState({ phase: "input" });
    }
  };

  const handleRefine = async (refinement: string) => {
    if (state.phase !== "preview" || !refinement.trim()) return;
    const previous = state.automation;
    setErrorMessage(null);
    setLoadingMessage("Updating your automation...");
    setState({ phase: "loading" });

    try {
      const res = await fetch("/api/automate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          previousBlueprint: previous.blueprint,
          refinement: refinement.trim(),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMessage({
          title: data.error || `Update failed (${res.status})`,
          details: data.details,
        });
        setState({ phase: "preview", automation: previous });
        return;
      }

      if (data.kind === "clarification") {
        setState({
          phase: "clarification",
          question: data.question,
          options: data.options,
          originalInput: `${previous.title} — ${refinement.trim()}`,
        });
        return;
      }

      setState({ phase: "preview", automation: data.automation });
    } catch (error) {
      setErrorMessage({
        title: "Network error updating automation.",
        details: error instanceof Error ? error.message : String(error),
      });
      setState({ phase: "preview", automation: previous });
    }
  };

  const handleDryRun = async () => {
    if (state.phase !== "preview") return;
    setErrorMessage(null);
    setState({ phase: "running", automation: state.automation });

    try {
      const res = await fetch("/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          automationId: state.automation.id,
          automationToken: state.automation.token,
          dryRun: true,
          params,
        }),
      });

      const result = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMessage({
          title: result.error || `Dry run failed (${res.status})`,
          details: result.details,
        });
        setState({ phase: "preview", automation: state.automation });
        return;
      }

      setState({
        phase: "result",
        automation: state.automation,
        runResult: { ...result, dryRun: true },
      });
    } catch (error) {
      setErrorMessage({
        title: "Run failed. Please try again.",
        details: error instanceof Error ? error.message : String(error),
      });
      setState({ phase: "preview", automation: state.automation });
    }
  };

  const handleApprove = async () => {
    if (state.phase !== "result") return;
    setErrorMessage(null);
    setState({ phase: "running", automation: state.automation });

    try {
      const res = await fetch("/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          automationId: state.automation.id,
          automationToken: state.automation.token,
          dryRun: false,
          params,
        }),
      });

      const result = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMessage({
          title: result.error || `Live run failed (${res.status})`,
          details: result.details,
        });
        setState({
          phase: "result",
          automation: state.automation,
          runResult: state.runResult,
        });
        return;
      }

      setState({
        phase: "result",
        automation: state.automation,
        runResult: { ...result, dryRun: false },
      });
    } catch (error) {
      setErrorMessage({
        title: "Run failed. Please try again.",
        details: error instanceof Error ? error.message : String(error),
      });
      setState({
        phase: "result",
        automation: state.automation,
        runResult: state.runResult,
      });
    }
  };

  const handleFixWithAI = async () => {
    if (state.phase !== "result") return;
    const { automation, runResult } = state;
    setErrorMessage(null);
    setLoadingMessage("Fixing automation with AI...");
    setState({ phase: "loading" });

    try {
      const res = await fetch("/api/fix", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          automationId: automation.id,
          blueprint: automation.blueprint,
          code: automation.code,
          errorMessage: runResult.message || "Execution failed",
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMessage({
          title: data.error || `Auto-fix failed (${res.status})`,
          details: data.details,
        });
        setState({ phase: "result", automation, runResult });
        return;
      }

      setState({
        phase: "preview",
        automation: {
          ...automation,
          code: data.code,
          token: data.token,
        },
      });
    } catch (error) {
      setErrorMessage({
        title: "Network error while fixing automation.",
        details: error instanceof Error ? error.message : String(error),
      });
      setState({ phase: "result", automation, runResult });
    }
  };

  const handleReset = () => {
    setInput("");
    setParams({});
    setErrorMessage(null);
    setState({ phase: "input" });
  };

  return (
    <div className="container">
      {/* Header */}
      <div className="header">
        <h1>🧠 BrainDump</h1>
        <p>Describe any task in plain English. We&apos;ll automate it.</p>
        {session.user?.email && (
          <p style={{ fontSize: "0.8rem", marginTop: "0.5rem" }}>
            Signed in as {session.user.email} ·{" "}
            <button
              onClick={() => signOut()}
              style={{
                background: "none",
                border: "none",
                color: "var(--text-muted)",
                cursor: "pointer",
                textDecoration: "underline",
              }}
            >
              sign out
            </button>
          </p>
        )}
      </div>

      {/* Session expired warning */}
      {session.error === "RefreshAccessTokenError" && (
        <div
          className="result result-error"
          style={{ marginBottom: "1rem", marginTop: 0 }}
        >
          <p className="result-message">
            Your Google session expired.{" "}
            <button
              onClick={() => signIn("google")}
              style={{
                background: "none",
                border: "none",
                color: "inherit",
                textDecoration: "underline",
                cursor: "pointer",
                fontWeight: 600,
              }}
            >
              Sign in again
            </button>{" "}
            to keep running automations.
          </p>
        </div>
      )}

      {/* Inline API error banner */}
      {errorMessage && (
        <div
          className="result result-error"
          style={{ marginBottom: "1rem", marginTop: 0 }}
        >
          <p className="result-message" style={{ fontWeight: 600 }}>
            {errorMessage.title}
          </p>
          {errorMessage.details && (
            <p
              style={{
                fontSize: "0.8rem",
                marginTop: "0.35rem",
                color: "var(--text-muted)",
                fontFamily: "var(--font-mono)",
                wordBreak: "break-word",
              }}
            >
              {errorMessage.details}
            </p>
          )}
        </div>
      )}

      {/* Phase: Input */}
      {state.phase === "input" && (
        <div className="input-section">
          <textarea
            className="input-box"
            placeholder='Try: "Every morning, email me a summary of my unread emails"'
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && input.trim()) {
                handleSubmit(input);
              }
            }}
          />
          <div className="submit-row">
            <button
              className="btn btn-primary"
              disabled={!input.trim()}
              onClick={() => handleSubmit(input)}
            >
              ✨ Build Automation
            </button>
          </div>
          <p className="hint-text">Try an example:</p>
          <div className="templates">
            {STARTER_TEMPLATES.map((tpl) => (
              <button
                key={tpl}
                className="template-chip"
                onClick={() => setInput(tpl)}
              >
                {tpl}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Phase: Loading */}
      {state.phase === "loading" && (
        <div className="loading">
          <div className="spinner" />
          <span>{loadingMessage}</span>
        </div>
      )}

      {/* Phase: Clarification */}
      {state.phase === "clarification" && (
        <ClarificationPhase
          state={state}
          onAnswer={(answer) => handleSubmit(state.originalInput, answer)}
          onBack={handleReset}
        />
      )}

      {/* Phase: Preview */}
      {state.phase === "preview" && (
        <PreviewPhase
          automation={state.automation}
          userEmail={session.user?.email}
          params={params}
          onParamChange={(key, value) =>
            setParams((prev) => ({ ...prev, [key]: value }))
          }
          onRefine={handleRefine}
          onDryRun={handleDryRun}
          onBack={handleReset}
        />
      )}

      {/* Phase: Running */}
      {state.phase === "running" && (
        <div className="loading">
          <div className="spinner" />
          <span>Running automation...</span>
        </div>
      )}

      {/* Phase: Result */}
      {state.phase === "result" && (
        <ResultPhase
          automation={state.automation}
          runResult={state.runResult}
          onApprove={handleApprove}
          onFixWithAI={handleFixWithAI}
          onEdit={() =>
            setState({ phase: "preview", automation: state.automation })
          }
          onReset={handleReset}
        />
      )}
    </div>
  );
}

// ─── Clarification Phase ──────────────────────────────────────

function ClarificationPhase({
  state,
  onAnswer,
  onBack,
}: {
  state: Extract<AppState, { phase: "clarification" }>;
  onAnswer: (answer: string) => void;
  onBack: () => void;
}) {
  const [answer, setAnswer] = useState("");

  return (
    <div className="clarification">
      <p>🤔 {state.question}</p>
      {state.options && (
        <div style={{ display: "flex", gap: "0.5rem", marginBottom: "0.75rem", flexWrap: "wrap" }}>
          {state.options.map((opt) => (
            <button
              key={opt}
              className="btn btn-outline"
              onClick={() => onAnswer(opt)}
              style={{ fontSize: "0.85rem" }}
            >
              {opt}
            </button>
          ))}
        </div>
      )}
      <div className="clarification-input">
        <input
          type="text"
          placeholder="Or type your answer..."
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && answer.trim()) onAnswer(answer);
          }}
        />
        <button
          className="btn btn-primary"
          disabled={!answer.trim()}
          onClick={() => onAnswer(answer)}
        >
          Answer
        </button>
      </div>
      <div style={{ marginTop: "0.75rem" }}>
        <button className="btn btn-outline" onClick={onBack} style={{ fontSize: "0.8rem" }}>
          ← Start over
        </button>
      </div>
    </div>
  );
}

// ─── Preview Phase ────────────────────────────────────────────

function PreviewPhase({
  automation,
  userEmail,
  params,
  onParamChange,
  onRefine,
  onDryRun,
  onBack,
}: {
  automation: AutomationPayload;
  userEmail?: string | null;
  params: Record<string, string>;
  onParamChange: (key: string, value: string) => void;
  onRefine: (refinement: string) => void;
  onDryRun: () => void;
  onBack: () => void;
}) {
  const [showCode, setShowCode] = useState(false);
  const [refinement, setRefinement] = useState("");

  const allPlaceholders = extractPlaceholders(automation.blueprint);
  const usesAutoEmail = allPlaceholders.includes("user_email") && Boolean(userEmail);
  const editablePlaceholders = allPlaceholders.filter(
    (key) => !(key === "user_email" && userEmail)
  );
  const actions: Array<{ connector: string; operation: string; params?: Record<string, string> }> =
    Array.isArray(automation.blueprint?.actions) ? automation.blueprint.actions : [];
  const hasSideEffects = actions.some((a) => SIDE_EFFECT_OPS.has(a.operation));

  return (
    <>
      <div className="card">
        <div className="card-header">
          <span className="card-title">{automation.title}</span>
          <span className="badge badge-blueprint">Blueprint</span>
        </div>
        <p className="card-description">{automation.description}</p>

        <div style={{ marginBottom: "0.9rem" }}>
          <strong style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
            Trigger:{" "}
          </strong>
          <span style={{ fontSize: "0.85rem" }}>
            {automation.blueprint.trigger.type === "manual"
              ? "Manual (run on demand)"
              : automation.blueprint.trigger.type === "cron"
              ? `Scheduled: ${automation.blueprint.trigger.humanReadable} (manual run enabled in V0)`
              : `Webhook: ${automation.blueprint.trigger.event} (manual run enabled in V0)`}
          </span>
        </div>

        <strong style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
          Steps ({actions.length}):
        </strong>
        <div className="flow-list">
          {actions.map((action, i) => (
            <div key={i} className="flow-step">
              <span className="flow-index">{i + 1}</span>
              <span className={`flow-connector connector-${action.connector}`}>
                {formatConnectorLabel(action.connector)}
              </span>
              <span>{formatOperationLabel(action.operation)}</span>
            </div>
          ))}
        </div>

        {usesAutoEmail && (
          <p className="auto-param-note">
            ✓ Using <strong>{userEmail}</strong> automatically for your email.
          </p>
        )}

        {editablePlaceholders.length > 0 && (
          <div style={{ marginTop: "1rem" }}>
            <strong
              style={{
                display: "block",
                fontSize: "0.82rem",
                color: "var(--text-muted)",
                marginBottom: "0.5rem",
              }}
            >
              Parameters (for live run):
            </strong>
            <div style={{ display: "grid", gap: "0.6rem" }}>
              {editablePlaceholders.map((key) => (
                <div key={key}>
                  <label className="param-label" htmlFor={`param-${key}`}>
                    {formatOperationLabel(key)}
                  </label>
                  <div className="clarification-input">
                    <input
                      id={`param-${key}`}
                      type="text"
                      placeholder={`Enter ${key}`}
                      value={params[key] ?? ""}
                      onChange={(e) => onParamChange(key, e.target.value)}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {hasSideEffects && (
          <div className="safety-note">
            Dry run uses sample data only — nothing is sent, created, or changed in your Google account until you click Approve &amp; Run for Real.
          </div>
        )}
      </div>

      {/* Natural-language tweak box */}
      <div className="card">
        <span style={{ fontSize: "0.85rem", fontWeight: 600 }}>
          Want to tweak anything?
        </span>
        <div className="refine-row">
          <input
            type="text"
            placeholder='e.g. "limit to 3 emails" or "also add a calendar reminder"'
            value={refinement}
            onChange={(e) => setRefinement(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && refinement.trim()) {
                onRefine(refinement);
                setRefinement("");
              }
            }}
          />
          <button
            className="btn btn-outline"
            disabled={!refinement.trim()}
            onClick={() => {
              onRefine(refinement);
              setRefinement("");
            }}
          >
            Update
          </button>
        </div>
      </div>

      {/* Collapsible code preview */}
      <div className="card">
        <div className="card-header" style={{ marginBottom: showCode ? "0.75rem" : 0 }}>
          <button className="code-toggle" onClick={() => setShowCode((v) => !v)}>
            {showCode ? "▾" : "▸"} View generated code
          </button>
          <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
            JavaScript
          </span>
        </div>
        {showCode && (
          <pre className="code-block">
            <code>{automation.code}</code>
          </pre>
        )}
      </div>

      <div className="submit-row">
        <button className="btn btn-outline" onClick={onBack}>
          ← Start over
        </button>
        <button className="btn btn-primary" onClick={onDryRun}>
          ▶ Test with Sample Data
        </button>
      </div>
    </>
  );
}

// ─── Result Phase ─────────────────────────────────────────────

function ResultPhase({
  automation,
  runResult,
  onApprove,
  onFixWithAI,
  onEdit,
  onReset,
}: {
  automation: AutomationPayload;
  runResult: any;
  onApprove: () => void;
  onFixWithAI: () => void;
  onEdit: () => void;
  onReset: () => void;
}) {
  const isSuccess = runResult.success;

  return (
    <>
      <div className="card">
        <div className="card-header">
          <span className="card-title">{automation.title}</span>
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

        <div
          className={`result ${isSuccess ? "result-success" : "result-error"}`}
        >
          <p className="result-message">{runResult.message}</p>
          {runResult.data && (
            <pre
              className="code-block"
              style={{ marginTop: "0.75rem", maxHeight: "260px" }}
            >
              <code>{JSON.stringify(runResult.data, null, 2)}</code>
            </pre>
          )}
        </div>

        {runResult.durationMs !== undefined && (
          <p
            style={{
              fontSize: "0.75rem",
              color: "var(--text-muted)",
              marginTop: "0.5rem",
            }}
          >
            Completed in {runResult.durationMs}ms
          </p>
        )}
      </div>

      <div className="submit-row">
        <button className="btn btn-outline" onClick={onReset}>
          ← New Automation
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
