"use client";

import { useState } from "react";
import type { AdvisorResponse, AdvisorSuggestion } from "@/app/api/ask/route";
import { PROMPT_TEMPLATES, type PromptTemplate } from "@/lib/templates";
import type { ExecutionMode } from "@/lib/prompts/blueprint";
import type { UserPreferences } from "@/lib/preferences";

function getStarterQuestions(preferences?: UserPreferences): string[] {
  if (preferences?.usageMode === "work") {
    const f = preferences.workFocus.toLowerCase();
    if (/sales|lead|prospect|crm|outreach|pipeline|deal/.test(f)) {
      return [
        "What can you do for sales?",
        "Can you log leads to Sheets?",
        "Can you draft follow-ups with open times?",
        "Can you spot urgent buyer emails?",
      ];
    }
    if (/recruit|hiring|candidate|interview|hr|talent/.test(f)) {
      return [
        "What can you do for recruiting?",
        "Can you triage candidate emails?",
        "Can you find free interview slots?",
        "Can you track applicants in Sheets?",
      ];
    }
    if (/support|ticket|customer|helpdesk/.test(f)) {
      return [
        "What can you do for support?",
        "Can you flag urgent customer emails?",
        "Can you draft polite replies?",
        "Can you label emails by topic?",
      ];
    }
    if (/agency|client|freelanc|invoice|project/.test(f)) {
      return [
        "What can you do for client work?",
        "Can you log invoices to Sheets?",
        "Can you extract action items?",
        "Can you draft client updates?",
      ];
    }
    return [
      "What can you do for my work?",
      "Can you organize my inbox?",
      "Can you help with my calendar?",
      "Can you extract action items?",
    ];
  }

  return [
    "What can you do?",
    "Can you clean up my inbox?",
    "Can you help with my calendar?",
    "Can you track receipts in Sheets?",
  ];
}

import { runDemoAdvisor } from "@/lib/demo-data";

interface CapabilityAdvisorProps {
  demoMode?: boolean;
  preferences?: UserPreferences;
  onSelectPrompt: (prompt: string, mode: ExecutionMode, runImmediately?: boolean) => void;
  onOpenInbox: () => void;
}

export default function CapabilityAdvisor({
  demoMode = false,
  preferences,
  onSelectPrompt,
  onOpenInbox,
}: CapabilityAdvisorProps) {
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [answer, setAnswer] = useState<AdvisorResponse | null>(null);
  const [askedText, setAskedText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [showExamples, setShowExamples] = useState(false);

  const starterQuestions = getStarterQuestions(preferences);

  const ask = async (query: string) => {
    const clean = query.trim();
    if (!clean) return;
    setLoading(true);
    setError(null);
    setAskedText(clean);
    setQuestion(clean);

    try {
      if (demoMode) {
        await new Promise((r) => setTimeout(r, 180));
        setAnswer(runDemoAdvisor(clean, preferences));
        return;
      }
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: clean, preferences }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.details || data.error || "Could not answer that right now.");
        setAnswer(null);
      } else {
        setAnswer(data as AdvisorResponse);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
      setAnswer(null);
    } finally {
      setLoading(false);
    }
  };

  const featuredExamples: PromptTemplate[] = PROMPT_TEMPLATES.slice(0, 8);

  return (
    <section className="advisor-card" data-tour="advisor">
      <div className="advisor-head">
        <div>
          <h2>Ask what I can do</h2>
          <p>
            {preferences?.usageMode === "work" && preferences.workFocus
              ? "Tailored to your work setup. Check if a task is supported before building."
              : "Check if a task is supported before you build it."}
          </p>
        </div>
        <button type="button" className="link-btn" onClick={onOpenInbox}>
          Open Inbox
        </button>
      </div>

      <div className="advisor-input-row">
        <input
          type="text"
          placeholder={
            preferences?.usageMode === "work"
              ? 'e.g. "Can you track hot leads in a Sheet?"'
              : 'e.g. "Can you forward receipts to my accountant?"'
          }
          value={question}
          disabled={loading}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && question.trim()) {
              ask(question);
            }
          }}
        />
        <button
          type="button"
          className="btn btn-outline btn-sm"
          disabled={loading || !question.trim()}
          onClick={() => ask(question)}
        >
          {loading ? "Checking..." : "Ask"}
        </button>
      </div>

      <div className="advisor-chips">
        {starterQuestions.map((q) => (
          <button
            key={q}
            type="button"
            className="advisor-chip"
            disabled={loading}
            onClick={() => ask(q)}
          >
            {q}
          </button>
        ))}
      </div>

      {error && (
        <div className="advisor-answer advisor-answer-error">
          <p>{error}</p>
        </div>
      )}

      {answer && (
        <div className="advisor-answer">
          <div className="advisor-answer-head">
            <span className={`advisor-status status-${answer.support}`}>
              {answer.support === "yes"
                ? "Supported"
                : answer.support === "partial"
                ? "Partial"
                : "Not yet"}
            </span>
            <span className="advisor-asked">{askedText}</span>
            <button
              type="button"
              className="advisor-dismiss"
              onClick={() => {
                setAnswer(null);
                setQuestion("");
              }}
              aria-label="Clear answer"
            >
              Clear
            </button>
          </div>
          <h3>{answer.headline}</h3>
          <p>{answer.explanation}</p>

          {answer.capabilities && answer.capabilities.length > 0 && (
            <ul className="advisor-list">
              {answer.capabilities.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          )}

          {answer.suggestions.length > 0 && (
            <div className="advisor-suggestions">
              {answer.suggestions.map((s: AdvisorSuggestion, i: number) => (
                <div key={i} className="advisor-suggestion-row">
                  <div className="advisor-suggestion-text">
                    <span className="advisor-suggestion-label">{s.label}</span>
                    <span className="advisor-suggestion-prompt">{s.prompt}</span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => onSelectPrompt(s.prompt, s.mode, false)}
                  >
                    Use
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="advisor-footer">
        <button
          type="button"
          className="link-btn"
          onClick={() => setShowExamples((v) => !v)}
        >
          {showExamples ? "Hide examples" : "Browse quick examples"}
        </button>
      </div>

      {showExamples && (
        <div className="advisor-examples">
          {featuredExamples.map((tpl) => {
            const tplMode: ExecutionMode = tpl.trigger === "cron" ? "automation" : "task";
            return (
              <button
                key={tpl.id}
                type="button"
                className="advisor-example-item"
                onClick={() => onSelectPrompt(tpl.prompt, tplMode, false)}
              >
                <span className="advisor-example-title">{tpl.title}</span>
                <span className="advisor-example-mode">
                  {tplMode === "automation" ? "Automation" : "Task"}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
