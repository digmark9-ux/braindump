/**
 * Connector Registry
 * ──────────────────
 * Creates the full context object injected into generated scripts.
 * Each connector provides helpers scoped to the user's access token.
 */

import { createGmailHelpers, GmailHelpers } from "./gmail";
import { createSheetsHelpers, SheetsHelpers } from "./sheets";
import { createCalendarHelpers, CalendarHelpers } from "./calendar";
import { createAIHelpers, AIHelpers } from "./ai";
import { TraceCollector } from "./trace";
import type { UserPreferences } from "../preferences";

export interface AutomationContext {
  accessToken: string;
  params: Record<string, string>;
  dryRun: boolean;
  gmail: GmailHelpers;
  sheets: SheetsHelpers;
  calendar: CalendarHelpers;
  ai: AIHelpers;
}

export interface AutomationResult {
  success: boolean;
  message: string;
  data?: unknown;
}

/**
 * Build the context object for a generated script.
 */
export function buildContext(
  accessToken: string,
  params: Record<string, string>,
  dryRun: boolean = false,
  trace?: TraceCollector,
  preferences?: Partial<UserPreferences>
): AutomationContext {
  const gmail = createGmailHelpers(accessToken, dryRun);
  const sheets = createSheetsHelpers(accessToken, dryRun);
  const calendar = createCalendarHelpers(accessToken, dryRun);
  const ai = createAIHelpers(dryRun, preferences);

  return {
    accessToken,
    params,
    dryRun,
    gmail: trace ? trace.wrap("gmail", gmail) : gmail,
    sheets: trace ? trace.wrap("google_sheets", sheets) : sheets,
    calendar: trace ? trace.wrap("google_calendar", calendar) : calendar,
    ai: trace ? trace.wrap("ai", ai) : ai,
  };
}

// Re-export types
export type { GmailHelpers, EmailSummary, EmailDetail, DraftOptions } from "./gmail";
export type { SheetsHelpers } from "./sheets";
export type { CalendarHelpers, CalendarEvent } from "./calendar";
export type { AIHelpers } from "./ai";
export { TraceCollector } from "./trace";
export type { TraceStep } from "./trace";
