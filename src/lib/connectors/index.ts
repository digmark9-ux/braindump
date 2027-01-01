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
  dryRun: boolean = false
): AutomationContext {
  return {
    accessToken,
    params,
    dryRun,
    gmail: createGmailHelpers(accessToken, dryRun),
    sheets: createSheetsHelpers(accessToken, dryRun),
    calendar: createCalendarHelpers(accessToken, dryRun),
    ai: createAIHelpers(dryRun),
  };
}

// Re-export types
export type { GmailHelpers, EmailSummary, EmailDetail, DraftOptions } from "./gmail";
export type { SheetsHelpers } from "./sheets";
export type { CalendarHelpers, CalendarEvent } from "./calendar";
export type { AIHelpers } from "./ai";
