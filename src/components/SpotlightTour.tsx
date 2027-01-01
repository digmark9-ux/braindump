"use client";

import { useEffect, useState, useCallback, useLayoutEffect, useRef } from "react";

export interface TourStep {
  /** Optional CSS selector for the element to highlight (omit for a centered step). */
  selector?: string;
  /** Emoji or short icon label rendered beside the title. */
  icon?: string;
  title: string;
  body: string;
  /** Optional extra padding around the highlighted element in px. */
  padding?: number;
  /** Optional preferred tooltip placement relative to target. */
  placement?: "top" | "bottom" | "auto";
  /** Optional primary action button shown on this step (e.g. final CTA). */
  ctaLabel?: string;
  onCta?: () => void;
}

interface SpotlightTourProps {
  open: boolean;
  steps: TourStep[];
  onClose: () => void;
}

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

const VIEWPORT_MARGIN = 14;
const TOOLTIP_GAP = 14;
const TOOLTIP_WIDTH_MAX = 356;

export default function SpotlightTour({ open, steps, onClose }: SpotlightTourProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<Rect | null>(null);
  const [tooltipSize, setTooltipSize] = useState<{ width: number; height: number }>({
    width: TOOLTIP_WIDTH_MAX,
    height: 190,
  });
  const cardRef = useRef<HTMLDivElement | null>(null);
  const lastScrolledStepRef = useRef<number | null>(null);

  // Reset to step 0 each time the tour opens
  useEffect(() => {
    if (open) {
      setStepIndex(0);
      lastScrolledStepRef.current = null;
    }
  }, [open]);

  const step = steps[stepIndex];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === steps.length - 1;

  const measure = useCallback(
    (allowScroll: boolean) => {
      if (!open || !step?.selector) {
        setTargetRect(null);
        return;
      }

      const el = document.querySelector(step.selector) as HTMLElement | null;
      if (!el) {
        setTargetRect(null);
        return;
      }

      let raw = el.getBoundingClientRect();
      // Element exists but is hidden (display: none or zero-size)
      if (raw.width === 0 && raw.height === 0) {
        setTargetRect(null);
        return;
      }

      // Scroll element comfortably into view once per step change
      if (allowScroll) {
        const marginTop = 90;
        const marginBottom = 220;
        if (raw.top < marginTop || raw.bottom > window.innerHeight - marginBottom) {
          el.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
          // Re-measure after smooth scroll settles
          window.setTimeout(() => {
            const settled = el.getBoundingClientRect();
            const pad = step.padding ?? 8;
            setTargetRect({
              top: Math.max(4, settled.top - pad),
              left: Math.max(4, settled.left - pad),
              width: Math.min(window.innerWidth - 8, settled.width + pad * 2),
              height: settled.height + pad * 2,
            });
          }, 320);
        }
      }

      const pad = step.padding ?? 8;
      raw = el.getBoundingClientRect();
      setTargetRect({
        top: Math.max(4, raw.top - pad),
        left: Math.max(4, raw.left - pad),
        width: Math.min(window.innerWidth - 8, raw.width + pad * 2),
        height: raw.height + pad * 2,
      });
    },
    [open, step]
  );

  // Measure whenever the step changes
  useEffect(() => {
    if (!open) return;
    const shouldScroll = lastScrolledStepRef.current !== stepIndex;
    lastScrolledStepRef.current = stepIndex;

    const raf = window.requestAnimationFrame(() => measure(shouldScroll));
    const onResizeOrScroll = () => measure(false);
    window.addEventListener("resize", onResizeOrScroll);
    window.addEventListener("scroll", onResizeOrScroll, true);

    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResizeOrScroll);
      window.removeEventListener("scroll", onResizeOrScroll, true);
    };
  }, [open, stepIndex, measure]);

  // Measure rendered tooltip card height for accurate clamping
  useLayoutEffect(() => {
    if (!open || !cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      setTooltipSize({ width: rect.width, height: rect.height });
    }
  }, [open, stepIndex, targetRect]);

  const handleNext = useCallback(() => {
    if (isLast) {
      onClose();
    } else {
      setStepIndex((i) => Math.min(steps.length - 1, i + 1));
    }
  }, [isLast, onClose, steps.length]);

  const handlePrev = useCallback(() => {
    setStepIndex((i) => Math.max(0, i - 1));
  }, []);

  // Keyboard navigation: Escape closes, Left/Right navigates
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        handleNext();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        handlePrev();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose, handleNext, handlePrev]);

  if (!open || !step) return null;

  // Compute tooltip position clamped inside the viewport
  let cardStyle: React.CSSProperties;
  if (typeof window === "undefined" || !targetRect) {
    cardStyle = {
      top: "50%",
      left: "50%",
      transform: "translate(-50%, -50%)",
    };
  } else {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cardW = Math.min(TOOLTIP_WIDTH_MAX, vw - VIEWPORT_MARGIN * 2);
    const cardH = tooltipSize.height;

    const spaceBelow = vh - (targetRect.top + targetRect.height) - VIEWPORT_MARGIN;
    const spaceAbove = targetRect.top - VIEWPORT_MARGIN;

    let placeTop: boolean;
    if (step.placement === "top") {
      placeTop = spaceAbove >= cardH + TOOLTIP_GAP || spaceAbove > spaceBelow;
    } else if (step.placement === "bottom") {
      placeTop = !(spaceBelow >= cardH + TOOLTIP_GAP || spaceBelow >= spaceAbove);
    } else {
      placeTop = spaceBelow < cardH + TOOLTIP_GAP && spaceAbove > spaceBelow;
    }

    let top = placeTop
      ? targetRect.top - cardH - TOOLTIP_GAP
      : targetRect.top + targetRect.height + TOOLTIP_GAP;
    top = Math.max(VIEWPORT_MARGIN, Math.min(top, vh - cardH - VIEWPORT_MARGIN));

    const targetCenterX = targetRect.left + targetRect.width / 2;
    let left = targetCenterX - cardW / 2;
    left = Math.max(VIEWPORT_MARGIN, Math.min(left, vw - cardW - VIEWPORT_MARGIN));

    cardStyle = {
      top: `${Math.round(top)}px`,
      left: `${Math.round(left)}px`,
      width: `${Math.round(cardW)}px`,
    };
  }

  return (
    <div
      className="tour-layer"
      role="dialog"
      aria-modal="true"
      aria-label={`Tutorial step ${stepIndex + 1} of ${steps.length}: ${step.title}`}
    >
      {/* Click-blocker backdrop (fallback dims full screen when no target rect) */}
      <div
        className={`tour-blocker ${targetRect ? "" : "tour-blocker-dim"}`}
        onClick={onClose}
      />

      {/* Spotlight cutout frame */}
      {targetRect && (
        <div
          className="tour-spotlight"
          style={{
            top: `${Math.round(targetRect.top)}px`,
            left: `${Math.round(targetRect.left)}px`,
            width: `${Math.round(targetRect.width)}px`,
            height: `${Math.round(targetRect.height)}px`,
          }}
        />
      )}

      {/* Tooltip Card */}
      <div ref={cardRef} className="tour-card" style={cardStyle}>
        <div className="tour-card-head">
          <span className="tour-step-count">
            Step {stepIndex + 1} of {steps.length}
          </span>
          <button
            type="button"
            className="tour-skip-btn"
            onClick={onClose}
            aria-label="Skip tutorial"
          >
            Skip
          </button>
        </div>

        <h3 className="tour-title">
          {step.icon && <span className="tour-icon">{step.icon}</span>}
          <span>{step.title}</span>
        </h3>
        <p className="tour-body">{step.body}</p>

        {step.ctaLabel && step.onCta && (
          <button
            type="button"
            className="btn btn-outline btn-sm tour-cta"
            onClick={() => {
              step.onCta?.();
            }}
          >
            {step.ctaLabel}
          </button>
        )}

        <div className="tour-footer">
          <div className="tour-dots" aria-hidden="true">
            {steps.map((_, idx) => (
              <button
                key={idx}
                type="button"
                tabIndex={-1}
                className={`tour-dot ${idx === stepIndex ? "active" : ""}`}
                onClick={() => setStepIndex(idx)}
              />
            ))}
          </div>

          <div className="tour-nav">
            {!isFirst && (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={handlePrev}
              >
                Back
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handleNext}
            >
              {isLast ? "Done" : "Next →"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
