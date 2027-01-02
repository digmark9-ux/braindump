"use client";

import { useEffect, useState } from "react";

const FEEDBACK_AREAS = [
  "Replies & tone",
  "Inbox triage",
  "Workflow steps",
  "Advisor",
  "Bug / Idea",
] as const;

export interface FeedbackSubmitPayload {
  area: string;
  rating: "up" | "down";
  note: string;
  applyToMyAI: boolean;
}

interface FeedbackModalProps {
  onSubmit: (payload: FeedbackSubmitPayload) => Promise<{ persisted: boolean }>;
  onClose: () => void;
}

export default function FeedbackModal({ onSubmit, onClose }: FeedbackModalProps) {
  const [area, setArea] = useState<string>(FEEDBACK_AREAS[0]);
  const [rating, setRating] = useState<"up" | "down">("down");
  const [note, setNote] = useState("");
  const [applyToMyAI, setApplyToMyAI] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedState, setSavedState] = useState<{ persisted: boolean } | null>(null);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  const handleSend = async () => {
    const clean = note.trim();
    if (!clean) {
      setError("Write a short note so the AI knows what to improve.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await onSubmit({
        area,
        rating,
        note: clean,
        applyToMyAI,
      });
      setSavedState(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send feedback.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="prefs-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="feedback-modal-title"
      onClick={onClose}
    >
      <div className="prefs-modal" onClick={(e) => e.stopPropagation()}>
        <div className="card-header prefs-modal-head">
          <span id="feedback-modal-title" className="card-title">
            Send Feedback
          </span>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        {savedState ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.9rem" }}>
            <p style={{ fontSize: "0.9rem", color: "var(--text)" }}>
              Feedback saved. BrainDump will use this to improve future responses.
            </p>
            <p style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
              {savedState.persisted
                ? "Stored in the database and applied automatically on future AI calls."
                : applyToMyAI
                ? "Saved to your personal AI memory right now. (Connect Postgres to share learnings across all testers.)"
                : "Logged for review."}
            </p>
            <div className="submit-row" style={{ marginTop: "0.25rem" }}>
              <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
                Done
              </button>
            </div>
          </div>
        ) : (
          <>
            <p style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
              Tell BrainDump what worked or what it should do differently. Emails, URLs, and phone
              numbers are stripped before saving.
            </p>

            <div className="prefs-field">
              <label>Area</label>
              <div className="filter-pills">
                {FEEDBACK_AREAS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    className={`filter-pill ${area === item ? "active" : ""}`}
                    onClick={() => setArea(item)}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>

            <div className="prefs-field">
              <label>How did it do?</label>
              <div className="mode-switch" role="group" aria-label="Feedback rating">
                <button
                  type="button"
                  className={`mode-pill ${rating === "down" ? "active" : ""}`}
                  onClick={() => setRating("down")}
                >
                  Needs work
                </button>
                <button
                  type="button"
                  className={`mode-pill ${rating === "up" ? "active" : ""}`}
                  onClick={() => setRating("up")}
                >
                  Worked well
                </button>
              </div>
            </div>

            <div className="prefs-field">
              <label htmlFor="feedback-note">What should the AI improve or keep doing?</label>
              <textarea
                id="feedback-note"
                autoFocus
                placeholder='e.g. "Keep email drafts under 3 sentences and never say Hope this finds you well."'
                value={note}
                onChange={(e) => setNote(e.target.value)}
                style={{ minHeight: "88px" }}
              />
            </div>

            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.5rem",
                fontSize: "0.8rem",
                color: "#d4d4d8",
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={applyToMyAI}
                onChange={(e) => setApplyToMyAI(e.target.checked)}
              />
              <span>Apply this to my future AI responses immediately</span>
            </label>

            {error && (
              <p style={{ fontSize: "0.8rem", color: "#f87171" }}>{error}</p>
            )}

            <div className="submit-row" style={{ marginTop: "0.25rem" }}>
              <button type="button" className="btn btn-outline btn-sm" onClick={onClose}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={submitting || !note.trim()}
                onClick={handleSend}
              >
                {submitting ? "Saving..." : "Send Feedback"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
