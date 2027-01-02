/**
 * Microsoft Excel (OneDrive) Connector Helpers
 * ────────────────────────────────────────────
 * Implements the exact same SheetsHelpers interface over Microsoft Graph
 * OneDrive Workbook API v1.0.
 *
 * Includes a minimal zero-dependency pure-JS `.xlsx` (OOXML ZIP) generator so
 * `createSheet(title)` creates a real, immediately-editable Excel workbook in
 * the user's OneDrive root without needing extra npm packages.
 */

import type { SheetsHelpers } from "./sheets";
import { GRAPH_BASE, graphFetch } from "./microsoft-graph";

// ─── Minimal valid .xlsx builder (uncompressed ZIP store method) ───

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZipStore(entries: Array<{ name: string; data: Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const checksum = crc32(entry.data);
    const size = entry.data.length;

    const localHeader = Buffer.alloc(30 + nameBuf.length);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0, 6); // flags
    localHeader.writeUInt16LE(0, 8); // store (no compression)
    localHeader.writeUInt16LE(0, 10); // mod time
    localHeader.writeUInt16LE(0x5421, 12); // mod date
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(size, 18);
    localHeader.writeUInt32LE(size, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);
    nameBuf.copy(localHeader, 30);

    localParts.push(localHeader, entry.data);

    const centralHeader = Buffer.alloc(46 + nameBuf.length);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x5421, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(size, 20);
    centralHeader.writeUInt32LE(size, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    nameBuf.copy(centralHeader, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + size;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

export function buildMinimalXlsxBuffer(sheetName: string = "Sheet1"): Buffer {
  const safeSheet = sheetName.replace(/[<>&'"]/g, "").slice(0, 31) || "Sheet1";

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="${safeSheet}" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`;

  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`;

  const sheet1 = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData/>
</worksheet>`;

  return buildZipStore([
    { name: "[Content_Types].xml", data: Buffer.from(contentTypes, "utf8") },
    { name: "_rels/.rels", data: Buffer.from(rootRels, "utf8") },
    { name: "xl/workbook.xml", data: Buffer.from(workbook, "utf8") },
    { name: "xl/_rels/workbook.xml.rels", data: Buffer.from(workbookRels, "utf8") },
    { name: "xl/worksheets/sheet1.xml", data: Buffer.from(sheet1, "utf8") },
  ]);
}

// ─── Range & column helpers ───

function columnIndexToLetters(index: number): string {
  let n = Math.max(1, index);
  let letters = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function parseA1Range(range: string): { sheetName: string; address: string } {
  const trimmed = String(range ?? "").trim();
  const bang = trimmed.indexOf("!");
  if (bang === -1) {
    return { sheetName: "Sheet1", address: trimmed || "A1:Z50" };
  }
  const sheetName = trimmed.slice(0, bang).replace(/^'+|'+$/g, "") || "Sheet1";
  const address = trimmed.slice(bang + 1).trim() || "A1:Z50";
  return { sheetName, address };
}

function odataQuote(value: string): string {
  return encodeURIComponent(value.replace(/'/g, "''"));
}

function sanitizeFileName(title: string): string {
  const clean = String(title ?? "BrainDump Sheet")
    .replace(/[\\/:*?"<>|#%]+/g, " ")
    .trim()
    .slice(0, 80);
  const base = clean || "BrainDump Sheet";
  return base.toLowerCase().endsWith(".xlsx") ? base : `${base}.xlsx`;
}

export function createExcelHelpers(
  accessToken: string,
  dryRun: boolean = false
): SheetsHelpers {
  if (dryRun) {
    return {
      readRows: async (workbookId, range) => {
        console.log(`[DRY RUN][Excel] Would read ${workbookId} range ${range}`);
        return [
          ["Name", "Status", "Due Date"],
          ["Task 1", "In Progress", "2027-01-15"],
          ["Task 2", "Done", "2027-01-10"],
        ];
      },
      appendRow: async (workbookId, sheetName, values) => {
        console.log(`[DRY RUN][Excel] Would append row to ${workbookId}/${sheetName}:`, values);
      },
      readCell: async (_workbookId, range) => {
        console.log(`[DRY RUN][Excel] Would read cell ${range}`);
        return "sample-value";
      },
      updateCell: async (_workbookId, range, value) => {
        console.log(`[DRY RUN][Excel] Would update ${range} = "${value}"`);
      },
      createSheet: async (title) => {
        console.log(`[DRY RUN][Excel] Would create workbook "${title}.xlsx" in OneDrive`);
        return "dry-run-excel-item-id";
      },
      listTabs: async () => ["Sheet1", "Summary"],
    };
  }

  async function resolveWorkbookId(idOrTitle: string): Promise<string> {
    const clean = String(idOrTitle ?? "").trim();
    if (!clean) throw new Error("Missing Excel workbook ID or title.");

    // Direct lookup first if it looks like a OneDrive item ID
    if (!clean.includes(" ") && !clean.toLowerCase().endsWith(".xlsx") && clean.length >= 12) {
      return clean;
    }

    const searchName = clean.replace(/\.xlsx$/i, "");
    const res = await graphFetch<{ value?: Array<{ id: string; name?: string }> }>(
      accessToken,
      `/me/drive/root/search(q='${odataQuote(searchName)}')?$select=id,name&$top=5`
    );
    const exact = (res?.value || []).find(
      (f) => f.name?.toLowerCase() === sanitizeFileName(searchName).toLowerCase()
    );
    if (exact?.id) return exact.id;
    const first = (res?.value || []).find((f) =>
      f.name?.toLowerCase().endsWith(".xlsx")
    );
    if (first?.id) return first.id;
    return clean;
  }

  return {
    readRows: async (workbookId, range) => {
      const itemId = await resolveWorkbookId(workbookId);
      const { sheetName, address } = parseA1Range(range);
      const res = await graphFetch<{ values?: unknown[][] }>(
        accessToken,
        `/me/drive/items/${encodeURIComponent(
          itemId
        )}/workbook/worksheets('${odataQuote(sheetName)}')/range(address='${odataQuote(
          address
        )}')?$select=values`
      );
      return (res?.values || []).map((row) => row.map((v) => String(v ?? "")));
    },

    appendRow: async (workbookId, sheetName, values) => {
      const itemId = await resolveWorkbookId(workbookId);
      const targetSheet = sheetName || "Sheet1";

      // Check existing used range to compute the next empty row without requiring Excel Tables
      let nextRow = 1;
      try {
        const used = await graphFetch<{
          rowIndex?: number;
          rowCount?: number;
          values?: unknown[][];
        }>(
          accessToken,
          `/me/drive/items/${encodeURIComponent(
            itemId
          )}/workbook/worksheets('${odataQuote(
            targetSheet
          )}')/usedRange(valuesOnly=true)?$select=rowIndex,rowCount,values`
        );
        const hasAnyValue =
          Array.isArray(used?.values) &&
          used.values.some((r) => r.some((c) => c !== "" && c !== null && c !== undefined));
        if (hasAnyValue) {
          nextRow = (used.rowIndex ?? 0) + (used.rowCount ?? 0) + 1;
        }
      } catch {
        // Empty worksheet returns error on usedRange in some tenants — write row 1
        nextRow = 1;
      }

      const endCol = columnIndexToLetters(Math.max(1, values.length));
      const address = `A${nextRow}:${endCol}${nextRow}`;

      await graphFetch(
        accessToken,
        `/me/drive/items/${encodeURIComponent(
          itemId
        )}/workbook/worksheets('${odataQuote(targetSheet)}')/range(address='${odataQuote(
          address
        )}')`,
        {
          method: "PATCH",
          body: JSON.stringify({ values: [values] }),
        }
      );
    },

    readCell: async (workbookId, range) => {
      const itemId = await resolveWorkbookId(workbookId);
      const { sheetName, address } = parseA1Range(range);
      const res = await graphFetch<{ values?: unknown[][] }>(
        accessToken,
        `/me/drive/items/${encodeURIComponent(
          itemId
        )}/workbook/worksheets('${odataQuote(sheetName)}')/range(address='${odataQuote(
          address
        )}')?$select=values`
      );
      return String(res?.values?.[0]?.[0] ?? "");
    },

    updateCell: async (workbookId, range, value) => {
      const itemId = await resolveWorkbookId(workbookId);
      const { sheetName, address } = parseA1Range(range);
      await graphFetch(
        accessToken,
        `/me/drive/items/${encodeURIComponent(
          itemId
        )}/workbook/worksheets('${odataQuote(sheetName)}')/range(address='${odataQuote(
          address
        )}')`,
        {
          method: "PATCH",
          body: JSON.stringify({ values: [[value]] }),
        }
      );
    },

    createSheet: async (title) => {
      const fileName = sanitizeFileName(title);
      const xlsxBytes = buildMinimalXlsxBuffer("Sheet1");
      const res = await fetch(
        `${GRAPH_BASE}/me/drive/root:/${encodeURIComponent(fileName)}:/content`,
        {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type":
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          },
          body: new Uint8Array(xlsxBytes),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.id) {
        throw new Error(
          `Microsoft Graph error (${res.status}): ${
            data?.error?.message || "Failed to create Excel workbook."
          }`
        );
      }
      return String(data.id);
    },

    listTabs: async (workbookId) => {
      const itemId = await resolveWorkbookId(workbookId);
      const res = await graphFetch<{ value?: Array<{ name?: string }> }>(
        accessToken,
        `/me/drive/items/${encodeURIComponent(
          itemId
        )}/workbook/worksheets?$select=name`
      );
      return (res?.value || []).map((w) => String(w.name ?? "")).filter(Boolean);
    },
  };
}
