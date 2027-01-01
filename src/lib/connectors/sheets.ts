/**
 * Google Sheets Connector Helpers
 */

import { google } from "googleapis";

export interface SheetsHelpers {
  readRows: (spreadsheetId: string, range: string) => Promise<string[][]>;
  appendRow: (spreadsheetId: string, sheetName: string, values: string[]) => Promise<void>;
  readCell: (spreadsheetId: string, range: string) => Promise<string>;
  updateCell: (spreadsheetId: string, range: string, value: string) => Promise<void>;
  createSheet: (title: string) => Promise<string>;
  listTabs: (spreadsheetId: string) => Promise<string[]>;
}

export function createSheetsHelpers(
  accessToken: string,
  dryRun: boolean = false
): SheetsHelpers {
  const auth = new google.auth.OAuth2();
  auth.setCredentials({ access_token: accessToken });
  const sheets = google.sheets({ version: "v4", auth });

  if (dryRun) {
    return {
      readRows: async (spreadsheetId, range) => {
        console.log(`[DRY RUN] Would read rows from ${spreadsheetId} range ${range}`);
        return [
          ["Name", "Status", "Due Date"],
          ["Task 1", "In Progress", "2025-01-15"],
          ["Task 2", "Done", "2025-01-10"],
          ["Task 3", "Pending", "2025-01-20"],
        ];
      },
      appendRow: async (spreadsheetId, sheetName, values) => {
        console.log(`[DRY RUN] Would append row to ${sheetName}:`, values);
      },
      readCell: async (spreadsheetId, range) => {
        console.log(`[DRY RUN] Would read cell ${range}`);
        return "sample-value";
      },
      updateCell: async (spreadsheetId, range, value) => {
        console.log(`[DRY RUN] Would update cell ${range} to "${value}"`);
      },
      createSheet: async (title) => {
        console.log(`[DRY RUN] Would create spreadsheet "${title}"`);
        return "dry-run-spreadsheet-id";
      },
      listTabs: async (spreadsheetId) => {
        console.log(`[DRY RUN] Would list tabs for spreadsheet ${spreadsheetId}`);
        return ["Sheet1", "Summary"];
      },
    };
  }

  return {
    readRows: async (spreadsheetId, range) => {
      const res = await sheets.spreadsheets.values.get({
        spreadsheetId,
        range,
      });
      return (res.data.values ?? []) as string[][];
    },

    appendRow: async (spreadsheetId, sheetName, values) => {
      await sheets.spreadsheets.values.append({
        spreadsheetId,
        range: `${sheetName}!A:Z`,
        valueInputOption: "USER_ENTERED",
        requestBody: { values: [values] },
      });
    },

    readCell: async (spreadsheetId, range) => {
      const res = await sheets.spreadsheets.values.get({
        spreadsheetId,
        range,
      });
      return res.data.values?.[0]?.[0] ?? "";
    },

    updateCell: async (spreadsheetId, range, value) => {
      await sheets.spreadsheets.values.update({
        spreadsheetId,
        range,
        valueInputOption: "USER_ENTERED",
        requestBody: { values: [[value]] },
      });
    },

    createSheet: async (title) => {
      const res = await sheets.spreadsheets.create({
        requestBody: {
          properties: { title },
        },
      });
      return res.data.spreadsheetId!;
    },

    listTabs: async (spreadsheetId) => {
      const res = await sheets.spreadsheets.get({
        spreadsheetId,
        fields: "sheets.properties.title",
      });
      return (res.data.sheets ?? [])
        .map((s) => s.properties?.title)
        .filter((t): t is string => Boolean(t));
    },
  };
}
