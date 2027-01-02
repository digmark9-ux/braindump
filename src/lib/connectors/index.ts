/**
 * Connector Registry (Google + Microsoft, Teams-ready)
 * ────────────────────────────────────────────────────
 * Creates the execution context object injected into generated scripts.
 * Supports Google-only, Microsoft-only, or BOTH providers simultaneously.
 */

import { createGmailHelpers, type GmailHelpers } from "./gmail";
import { createSheetsHelpers, type SheetsHelpers } from "./sheets";
import { createCalendarHelpers, type CalendarHelpers } from "./calendar";
import { createOutlookMailHelpers } from "./microsoft-mail";
import { createOutlookCalendarHelpers } from "./microsoft-calendar";
import { createExcelHelpers } from "./microsoft-excel";
import { createAIHelpers, type AIHelpers } from "./ai";
import { TraceCollector } from "./trace";
import type { UserPreferences } from "../preferences";
import type { ResolvedConnections } from "../connections";

export interface AutomationContext {
  accessToken: string;
  params: Record<string, string>;
  dryRun: boolean;
  primaryProvider: "google" | "microsoft";
  connectedProviders: {
    google: boolean;
    microsoft: boolean;
  };
  gmail: GmailHelpers;
  sheets: SheetsHelpers;
  calendar: CalendarHelpers;
  outlook: GmailHelpers;
  outlookCalendar: CalendarHelpers;
  excel: SheetsHelpers;
  email: GmailHelpers;
  ai: AIHelpers;
}

export interface AutomationResult {
  success: boolean;
  message: string;
  data?: unknown;
}

function createDisconnectedProxy<T extends object>(providerLabel: string): T {
  const errFn = async () => {
    throw new Error(
      `${providerLabel} account is not connected. Open Preferences → Connected Accounts to connect ${providerLabel}.`
    );
  };
  return new Proxy(
    {},
    {
      get: () => errFn,
    }
  ) as T;
}

/**
 * Build a multi-provider execution context supporting Google, Microsoft, or both.
 * For single-provider users, generic `gmail`/`sheets`/`calendar` transparently fall
 * back to Outlook/Excel/Outlook Calendar so existing templates work everywhere.
 */
export function buildMultiContext(
  connections: ResolvedConnections,
  params: Record<string, string>,
  dryRun: boolean = false,
  trace?: TraceCollector,
  preferences?: Partial<UserPreferences>
): AutomationContext {
  const googleToken = connections.google?.accessToken;
  const microsoftToken = connections.microsoft?.accessToken;

  const hasGoogle = Boolean(googleToken);
  const hasMicrosoft = Boolean(microsoftToken);

  const rawGmail: GmailHelpers = hasGoogle
    ? createGmailHelpers(googleToken!, dryRun)
    : dryRun
    ? createGmailHelpers("", true)
    : createDisconnectedProxy<GmailHelpers>("Google");

  const rawSheets: SheetsHelpers = hasGoogle
    ? createSheetsHelpers(googleToken!, dryRun)
    : dryRun
    ? createSheetsHelpers("", true)
    : createDisconnectedProxy<SheetsHelpers>("Google");

  const rawCalendar: CalendarHelpers = hasGoogle
    ? createCalendarHelpers(googleToken!, dryRun)
    : dryRun
    ? createCalendarHelpers("", true)
    : createDisconnectedProxy<CalendarHelpers>("Google");

  const rawOutlook: GmailHelpers = hasMicrosoft
    ? createOutlookMailHelpers(microsoftToken!, dryRun)
    : dryRun
    ? createOutlookMailHelpers("", true)
    : createDisconnectedProxy<GmailHelpers>("Microsoft");

  const rawOutlookCalendar: CalendarHelpers = hasMicrosoft
    ? createOutlookCalendarHelpers(microsoftToken!, dryRun)
    : dryRun
    ? createOutlookCalendarHelpers("", true)
    : createDisconnectedProxy<CalendarHelpers>("Microsoft");

  const rawExcel: SheetsHelpers = hasMicrosoft
    ? createExcelHelpers(microsoftToken!, dryRun)
    : dryRun
    ? createExcelHelpers("", true)
    : createDisconnectedProxy<SheetsHelpers>("Microsoft");

  const ai = createAIHelpers(dryRun, preferences);

  const gmail = trace ? trace.wrap("gmail", rawGmail) : rawGmail;
  const sheets = trace ? trace.wrap("google_sheets", rawSheets) : rawSheets;
  const calendar = trace ? trace.wrap("google_calendar", rawCalendar) : rawCalendar;

  const outlook = trace ? trace.wrap("outlook_mail", rawOutlook) : rawOutlook;
  const outlookCalendar = trace
    ? trace.wrap("outlook_calendar", rawOutlookCalendar)
    : rawOutlookCalendar;
  const excel = trace ? trace.wrap("excel", rawExcel) : rawExcel;
  const wrappedAi = trace ? trace.wrap("ai", ai) : ai;

  // Transparent fallback so Microsoft-only users can still run generic templates
  const effectiveGmail = hasGoogle || !hasMicrosoft ? gmail : outlook;
  const effectiveSheets = hasGoogle || !hasMicrosoft ? sheets : excel;
  const effectiveCalendar = hasGoogle || !hasMicrosoft ? calendar : outlookCalendar;

  const primaryProvider =
    connections.primaryProvider === "microsoft" && hasMicrosoft
      ? "microsoft"
      : hasGoogle
      ? "google"
      : hasMicrosoft
      ? "microsoft"
      : "google";

  return {
    accessToken:
      (primaryProvider === "microsoft" ? microsoftToken : googleToken) || "",
    params,
    dryRun,
    primaryProvider,
    connectedProviders: {
      google: hasGoogle,
      microsoft: hasMicrosoft,
    },
    gmail: effectiveGmail,
    sheets: effectiveSheets,
    calendar: effectiveCalendar,
    outlook,
    outlookCalendar,
    excel,
    email: primaryProvider === "microsoft" ? outlook : gmail,
    ai: wrappedAi,
  };
}

/**
 * Backwards-compatible Google-only context builder.
 */
export function buildContext(
  accessToken: string,
  params: Record<string, string>,
  dryRun: boolean = false,
  trace?: TraceCollector,
  preferences?: Partial<UserPreferences>
): AutomationContext {
  return buildMultiContext(
    {
      primaryProvider: "google",
      google: accessToken ? { provider: "google", accessToken } : undefined,
    },
    params,
    dryRun,
    trace,
    preferences
  );
}

// Re-export types
export type { GmailHelpers, EmailSummary, EmailDetail, DraftOptions } from "./gmail";
export type { SheetsHelpers } from "./sheets";
export type { CalendarHelpers, CalendarEvent } from "./calendar";
export type { AIHelpers } from "./ai";
export { TraceCollector } from "./trace";
export type { TraceStep } from "./trace";
