"use client";

import { useState } from "react";
import type { UsageMode } from "@/lib/preferences";

const WORK_PRESETS: Array<{ label: string; text: string }> = [
  {
    label: "Sales",
    text: "Sales — spot hot inbound leads, log prospects into Sheets, and draft follow-up replies with open Calendar times.",
  },
  {
    label: "Recruiting",
    text: "Recruiting — triage candidate replies, flag strong profiles, and schedule intro calls on Google Calendar.",
  },
  {
    label: "Agency / Client work",
    text: "Client & agency work — catch urgent client asks, track invoices in Sheets, and extract action items from long threads.",
  },
  {
    label: "Customer support",
    text: "Customer support — identify urgent issues, draft clear calm replies, and label messages by topic.",
  },
];

interface OnboardingModalProps {
  initialMode?: UsageMode;
  initialFocus?: string;
  onComplete: (result: { usageMode: UsageMode; workFocus: string }) => void;
  onSkip: () => void;
}

export default function OnboardingModal({
  initialMode = "personal",
  initialFocus = "",
  onComplete,
  onSkip,
}: OnboardingModalProps) {
  const [mode, setMode] = useState<UsageMode>(initialMode);
  const [focus, setFocus] = useState(initialFocus);

  const handleSubmit = () => {
    onComplete({
      usageMode: mode,
      workFocus: mode === "work" ? focus.trim() : "",
    });
  };

  return (
    <div className="prefs-backdrop" role="dialog" aria-modal="true" aria-labelledby="onboard-title">
      <div className="onboard-modal">
        <div className="onboard-head">
          <h2 id="onboard-title">How will you use BrainDump?</h2>
          <p>I&apos;ll tailor summaries, labels, replies, and suggestions to fit.</p>
        </div>

        <div className="onboard-options">
          <button
            type="button"
            className={`onboard-option ${mode === "personal" ? "active" : ""}`}
            onClick={() => setMode("personal")}
          >
            <span className="onboard-option-title">Personal</span>
            <span className="onboard-option-desc">
              Everyday email, calendar, reminders, and inbox cleanup.
            </span>
          </button>

          <button
            type="button"
            className={`onboard-option ${mode === "work" ? "active" : ""}`}
            onClick={() => setMode("work")}
          >
            <span className="onboard-option-title">Work</span>
            <span className="onboard-option-desc">
              Tell me what you do and I&apos;ll adapt around your workflow.
            </span>
          </button>
        </div>

        {mode === "work" && (
          <div className="onboard-focus">
            <label htmlFor="onboard-focus-input">What will you mainly use it for?</label>
            <textarea
              id="onboard-focus-input"
              autoFocus
              placeholder="e.g. Sales follow-ups, tracking leads in Sheets, and booking calls..."
              value={focus}
              onChange={(e) => setFocus(e.target.value)}
            />
            <div className="onboard-presets">
              {WORK_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  className="advisor-chip"
                  onClick={() => setFocus(preset.text)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="onboard-footer">
          <button type="button" className="link-btn" onClick={onSkip}>
            Skip for now
          </button>
          <button type="button" className="btn btn-primary" onClick={handleSubmit}>
            Continue
          </button>
        </div>
      </div>
    </div>
  );
}
