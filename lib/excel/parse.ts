import ExcelJS from "exceljs";
import {
  EXCEL_COLUMNS,
  REQUIRED_FIELDS,
  SHEET_NAME,
  aliasesFor,
  findFieldForHeader,
  normalizeHeader,
  parsedRowSchema,
  type ExcelField,
  type ParsedRow,
} from "./schema";

export interface ParseError {
  /** 1-based Excel row number (so it matches what the admin sees in Excel). */
  rowNumber: number;
  /** Short reason, suitable for the preview table. */
  reason: string;
  /** Sample data captured before the row was rejected. */
  sample: Record<string, string | null>;
}

export interface ParseWarning {
  rowNumber: number;
  reason: string;
}

export interface DetectedColumn {
  /**
   * The raw text in the Excel header row. Empty string when the column has
   * no header but was inferred positionally. For non-master cells inside a
   * merged-cell header, this is the synthesized name (e.g. "GL BARCODE 2")
   * — see `fromMerge`.
   */
  excelHeader: string;
  /** 1-based column index in the sheet. */
  columnIndex: number;
  /** The canonical field it maps to, or null when ignored. */
  field: ExcelField | null;
  /**
   * How the match was made:
   *  - exact:    header normalized == canonical name normalized
   *  - alias:    header matched via the alias table (or plural-strip)
   *  - inferred: header was empty/null but the surrounding columns uniquely
   *              determined this slot (e.g. column between GL BARCODE and
   *              SAVANNA BARCODE → gl_barcode_2)
   *  - ignored:  header had text but no canonical match
   */
  matchType: "exact" | "alias" | "inferred" | "ignored";
  /**
   * True when the column's header came from a merged-cell range — the actual
   * cell in row 1 had no value of its own; we synthesized "<MERGE VALUE> N"
   * (e.g. "GL BARCODE 2") from the master cell at the start of the merge.
   */
  fromMerge?: boolean;
}

export interface ParseResult {
  /** Rows that passed validation. */
  rows: Array<ParsedRow & { rowNumber: number }>;
  errors: ParseError[];
  warnings: ParseWarning[];
  /** Total non-blank data rows seen in the file. */
  rowCount: number;
  /**
   * 1-based row number that we picked as the header row. Useful for the
   * preview UI to disambiguate "your header was on row 3" cases.
   */
  headerRowNumber: number | null;
  /** Every cell in the chosen header row, with its match result. */
  detectedColumns: DetectedColumn[];
}

/**
 * How many candidate rows to scan when looking for the header row. Real-world
 * exports occasionally have a title row, a metadata row, etc. before the real
 * headers — we pick the row with the most canonical-field matches.
 */
const MAX_HEADER_SCAN_DEPTH = 5;

/**
 * Stream-parse a SAVANNA-canonical Excel file.
 *
 * Behaviour:
 *  - Picks the worksheet whose name matches SHEET_NAME (case-insensitive),
 *    or the first sheet otherwise.
 *  - Scans up to `MAX_HEADER_SCAN_DEPTH` rows starting from the first
 *    non-empty row, picks the one whose cells map to the most canonical
 *    fields under the alias-based matcher.
 *  - Runs Zod over each data row.
 *  - Dedupes valid rows by SAVANNA BARCODE within the file — duplicates mark
 *    every occurrence as an error.
 */
export async function parseExcel(buffer: Buffer): Promise<ParseResult> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(
    buffer.buffer.slice(
      buffer.byteOffset,
      buffer.byteOffset + buffer.byteLength,
    ) as ArrayBuffer,
  );

  const sheet =
    wb.worksheets.find(
      (s) => normalizeHeader(s.name) === normalizeHeader(SHEET_NAME),
    ) ?? wb.worksheets[0];

  const emptyResult = (
    msg: string,
    headerRowNumber: number | null = null,
    detectedColumns: DetectedColumn[] = [],
  ): ParseResult => ({
    rows: [],
    errors: [{ rowNumber: headerRowNumber ?? 0, reason: msg, sample: {} }],
    warnings: [],
    rowCount: 0,
    headerRowNumber,
    detectedColumns,
  });

  if (!sheet) return emptyResult("No worksheet found in the file.");

  // ---- Find candidate header rows ----
  // Start at the first non-empty row, scan up to MAX_HEADER_SCAN_DEPTH rows,
  // pick the one with the most canonical-field matches.
  let firstNonEmpty = -1;
  for (let r = 1; r <= sheet.rowCount && firstNonEmpty === -1; r++) {
    if (rowHasAnyValue(sheet.getRow(r))) firstNonEmpty = r;
  }
  if (firstNonEmpty === -1) return emptyResult("File is empty.");

  const lastScan = Math.min(
    firstNonEmpty + MAX_HEADER_SCAN_DEPTH - 1,
    sheet.rowCount,
  );

  interface Candidate {
    rowIdx: number;
    fieldToCol: Map<ExcelField, number>;
    detected: DetectedColumn[];
    matchCount: number;
  }

  let best: Candidate | null = null;
  for (let r = firstNonEmpty; r <= lastScan; r++) {
    const c = scanRowAsHeader(sheet, sheet.getRow(r), r);
    if (!best || c.matchCount > best.matchCount) best = c;
  }

  if (!best || best.matchCount === 0) {
    return emptyResult(
      `No canonical headers found in the first ${MAX_HEADER_SCAN_DEPTH} rows.`,
      firstNonEmpty,
    );
  }

  const headerRowIdx = best.rowIdx;
  const fieldToCol = best.fieldToCol;
  const detectedColumns = best.detected;

  // ---- Required-field check ----
  const missingRequired = REQUIRED_FIELDS.filter((f) => !fieldToCol.has(f));
  if (missingRequired.length > 0) {
    const messages = missingRequired.map((f) => {
      const aliases = aliasesFor(f);
      return `${canonicalLabel(f)} (tried aliases: ${aliases.join(", ")})`;
    });
    return {
      rows: [],
      errors: [
        {
          rowNumber: headerRowIdx,
          reason: `Missing required header: ${messages.join("; ")}`,
          sample: {},
        },
      ],
      warnings: warningsForIgnoredColumns(detectedColumns),
      rowCount: 0,
      headerRowNumber: headerRowIdx,
      detectedColumns,
    };
  }

  // ---- Data rows ----
  const errors: ParseError[] = [];
  const warnings: ParseWarning[] = warningsForIgnoredColumns(detectedColumns);
  const rows: Array<ParsedRow & { rowNumber: number }> = [];

  interface Pending {
    rowNumber: number;
    parsed: ParsedRow | null;
    sample: Record<string, string | null>;
  }
  const pending: Pending[] = [];
  let rowCount = 0;

  for (let r = headerRowIdx + 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const raw: Record<string, unknown> = {};
    const sample: Record<string, string | null> = {};
    let anyValue = false;

    for (const { field } of EXCEL_COLUMNS) {
      const colIdx = fieldToCol.get(field);
      if (!colIdx) continue;
      const cell = row.getCell(colIdx);
      const text = cellText(cell);
      const value = cellValue(cell, field);
      if (text !== null) anyValue = true;
      raw[field] = value;
      sample[field] = text;
    }

    if (!anyValue) continue; // Blank row.
    rowCount += 1;

    const parsed = parsedRowSchema.safeParse(raw);
    if (!parsed.success) {
      const reasons = parsed.error.issues.map((i) => i.message);
      const reason = uniqueReasons(reasons).join("; ");
      errors.push({ rowNumber: r, reason, sample });
      pending.push({ rowNumber: r, parsed: null, sample });
      continue;
    }
    pending.push({ rowNumber: r, parsed: parsed.data, sample });
  }

  // Dedupe by savanna_barcode across valid rows.
  const seen = new Map<string, number[]>();
  for (const p of pending) {
    if (!p.parsed) continue;
    const bc = p.parsed.savannaBarcode;
    const list = seen.get(bc) ?? [];
    list.push(p.rowNumber);
    seen.set(bc, list);
  }

  const dupBarcodes = new Set<string>();
  for (const [bc, list] of seen.entries()) {
    if (list.length > 1) {
      dupBarcodes.add(bc);
      for (const rn of list) {
        const other = list.filter((x) => x !== rn);
        errors.push({
          rowNumber: rn,
          reason: `Duplicate Savanna barcode in file: '${bc}' also appears on row${other.length > 1 ? "s" : ""} ${other.join(", ")}`,
          sample: pending.find((p) => p.rowNumber === rn)?.sample ?? {},
        });
      }
    }
  }

  for (const p of pending) {
    if (!p.parsed) continue;
    if (dupBarcodes.has(p.parsed.savannaBarcode)) continue;
    rows.push({ ...p.parsed, rowNumber: p.rowNumber });
  }

  errors.sort((a, b) => a.rowNumber - b.rowNumber);

  return {
    rows,
    errors,
    warnings,
    rowCount,
    headerRowNumber: headerRowIdx,
    detectedColumns,
  };
}

// ---------------------------------------------------------------------------
// Header-row scoring
// ---------------------------------------------------------------------------

function scanRowAsHeader(
  sheet: ExcelJS.Worksheet,
  row: ExcelJS.Row,
  rowIdx: number,
): {
  rowIdx: number;
  fieldToCol: Map<ExcelField, number>;
  detected: DetectedColumn[];
  matchCount: number;
} {
  // Find the rightmost cell that has a value — that's our last meaningful
  // column. Anything to the right is trailing emptiness and ignored entirely
  // (no "ignored column" notice for the noise columns P..V).
  let lastCol = 0;
  row.eachCell({ includeEmpty: false }, (_, c) => {
    if (c > lastCol) lastCol = c;
  });

  // Extend lastCol across any merged-cell range that crosses this row.
  // Some .xlsx files don't include non-master merged cells in the row's cell
  // map, so `eachCell` would stop at the master column — but we still need to
  // visit the columns under the merge to read them as numbered variants
  // ("GL BARCODE 2", etc.).
  for (const right of mergedColumnsOnRow(sheet, rowIdx)) {
    if (right > lastCol) lastCol = right;
  }

  if (lastCol === 0) {
    return { rowIdx, fieldToCol: new Map(), detected: [], matchCount: 0 };
  }

  // Phase 1: walk every column up to lastCol (including empty cells).
  //
  // For each column we ask `effectiveHeaderForCell` for the cell's *effective*
  // header text — which expands merged-cell ranges into numbered variants.
  // E.g. if J1:K1 is a single merged cell "GL BARCODE", col J reads as
  // "GL BARCODE" and col K reads as "GL BARCODE 2". The canonical column
  // list already includes "GL BARCODE 2", so the matcher resolves both
  // exactly without any special case.
  interface CellInfo {
    colIdx: number;
    text: string | null;
    match: ReturnType<typeof findFieldForHeader>;
    inferred: boolean;
    fromMerge: boolean;
  }
  const cells: CellInfo[] = [];
  for (let c = 1; c <= lastCol; c++) {
    const cell = row.getCell(c);
    const { text, fromMerge } = effectiveHeaderForCell(cell);
    const match = text ? findFieldForHeader(text) : null;
    cells.push({ colIdx: c, text, match, inferred: false, fromMerge });
  }

  // Phase 2: positional inference for gl_barcode_2.
  // SAFETY NET only — for files that have a truly empty column K (no merge,
  // no text). Merged-cell expansion in Phase 1 already gives K the synthesized
  // "GL BARCODE 2" text, which matches exactly — so for the user's real file
  // this inference is a no-op (skipped because `cell.text` is now set).
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    if (cell.match || cell.text) continue;
    const left = cells[i - 1];
    const right = cells[i + 1];
    if (
      left?.match?.field === "glBarcode" &&
      right?.match?.field === "savannaBarcode"
    ) {
      cell.match = { field: "glBarcode2", type: "alias" };
      cell.inferred = true;
    }
  }

  // Phase 3: build outputs. Empty-with-no-inference cells produce nothing
  // (not even an "ignored" notice — they're true blanks).
  const fieldToCol = new Map<ExcelField, number>();
  const detected: DetectedColumn[] = [];
  for (const cell of cells) {
    if (cell.match) {
      // First column to claim a field wins on conflict.
      if (!fieldToCol.has(cell.match.field)) {
        fieldToCol.set(cell.match.field, cell.colIdx);
      }
      detected.push({
        excelHeader: cell.text ?? "",
        columnIndex: cell.colIdx,
        field: cell.match.field,
        matchType: cell.inferred ? "inferred" : cell.match.type,
        ...(cell.fromMerge ? { fromMerge: true } : {}),
      });
    } else if (cell.text) {
      detected.push({
        excelHeader: cell.text,
        columnIndex: cell.colIdx,
        field: null,
        matchType: "ignored",
        ...(cell.fromMerge ? { fromMerge: true } : {}),
      });
    }
    // else: empty cell, no inference → not added to detected.
  }

  detected.sort((a, b) => a.columnIndex - b.columnIndex);
  return { rowIdx, fieldToCol, detected, matchCount: fieldToCol.size };
}

function rowHasAnyValue(row: ExcelJS.Row): boolean {
  const vals = row.values;
  if (!vals) return false;
  return (vals as unknown[]).some(
    (v) => v !== undefined && v !== null && String(v).trim() !== "",
  );
}

function warningsForIgnoredColumns(
  detected: DetectedColumn[],
): ParseWarning[] {
  return detected
    .filter((d) => d.matchType === "ignored")
    .map((d) => ({
      rowNumber: 0,
      reason: `Ignored column "${d.excelHeader}" (no canonical match)`,
    }));
}

function canonicalLabel(field: ExcelField): string {
  const c = EXCEL_COLUMNS.find((c) => c.field === field);
  return c ? c.header : field;
}

function uniqueReasons(arr: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const r of arr) {
    if (seen.has(r)) continue;
    seen.add(r);
    out.push(r);
  }
  return out;
}

/**
 * Returns the rightmost column index of every merged range that intersects
 * the given row. Used to make sure the scanner walks all columns under a
 * header merge even if exceljs's eachCell() skipped the non-master cells.
 *
 * Reads `worksheet.model.merges` (A1-style range strings like "J1:K1") which
 * is the public, stable accessor across exceljs versions.
 */
function mergedColumnsOnRow(
  sheet: ExcelJS.Worksheet,
  rowIdx: number,
): number[] {
  const merges = sheet.model?.merges ?? [];
  if (!merges.length) return [];
  const out: number[] = [];
  for (const ref of merges) {
    // "J1:K1" → groups [J, 1, K, 1]
    const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(ref);
    if (!m) continue;
    const startRow = Number.parseInt(m[2], 10);
    const endRow = Number.parseInt(m[4], 10);
    if (rowIdx < startRow || rowIdx > endRow) continue;
    out.push(columnLetterToNumber(m[3]));
  }
  return out;
}

function columnLetterToNumber(letters: string): number {
  let n = 0;
  for (const ch of letters) {
    n = n * 26 + (ch.charCodeAt(0) - 64); // 'A'.charCodeAt = 65
  }
  return n;
}

/**
 * Header text for a row-1 cell, expanded across merged ranges.
 *
 * In .xlsx, only the *master* (top-left) cell of a merged range carries the
 * value; sibling cells return null. For inventory files we want each column
 * under the merge to map to its own canonical column. So for a J1:K1 merge
 * holding "GL BARCODE":
 *   - J → "GL BARCODE"   (1st in range, master text as-is)
 *   - K → "GL BARCODE 2" (2nd in range, master text + occurrence suffix)
 *
 * The "GL BARCODE 2" output matches the canonical column of the same name
 * (added in the rename fix). Vertical merges are not expected on the header
 * row, so we only consider column offset within the merge.
 *
 * Returns `{ text: null, fromMerge: false }` for truly empty cells outside
 * any merge.
 */
function effectiveHeaderForCell(
  cell: ExcelJS.Cell,
): { text: string | null; fromMerge: boolean } {
  // Fast path: not merged → just the cell's own text.
  if (!cell.isMerged) {
    return { text: cellText(cell), fromMerge: false };
  }

  const master = cell.master;
  const masterText = cellText(master);
  if (!masterText) return { text: null, fromMerge: false };

  const masterCol = master.fullAddress?.col ?? cell.fullAddress.col;
  const myCol = cell.fullAddress.col;
  const occurrence = Math.max(1, myCol - masterCol + 1);

  if (occurrence === 1) {
    // This IS the master — return the value as-is. Not a synthesized header.
    return { text: masterText, fromMerge: false };
  }
  return { text: `${masterText} ${occurrence}`, fromMerge: true };
}

function cellText(cell: ExcelJS.Cell): string | null {
  const v = cell.value;
  if (v === null || v === undefined) return null;
  if (typeof v === "string") return v.trim() === "" ? null : v.trim();
  if (typeof v === "number") return String(v);
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object") {
    const obj = v as {
      text?: string;
      result?: unknown;
      richText?: { text: string }[];
    };
    if (typeof obj.text === "string") return obj.text.trim() || null;
    if (Array.isArray(obj.richText))
      return obj.richText.map((r) => r.text).join("").trim() || null;
    if (obj.result !== undefined) return String(obj.result).trim() || null;
  }
  return String(v).trim() || null;
}

function cellValue(cell: ExcelJS.Cell, field: string): unknown {
  const numericFields = new Set([
    "stockMainshop",
    "stockWebsite",
    "stockRetailer",
    "sold",
  ]);
  const priceField = field === "price";
  const barcodeFields = new Set([
    "savannaBarcode",
    "glBarcode",
    "glBarcode2",
    "vendorCode",
  ]);

  const v = cell.value;
  if (v === null || v === undefined) return undefined;

  if (numericFields.has(field)) {
    if (typeof v === "number") return v;
    if (typeof v === "string") {
      const cleaned = v.trim().replace(/,/g, "");
      const n = Number.parseInt(cleaned, 10);
      return Number.isFinite(n) && String(n) === cleaned ? n : NaN;
    }
    if (typeof v === "object" && v !== null && "result" in v) {
      const r = (v as { result: unknown }).result;
      if (typeof r === "number") return r;
    }
    return NaN;
  }

  if (priceField) {
    if (typeof v === "number") return v;
    if (typeof v === "object" && v !== null && "result" in v) {
      return (v as { result: unknown }).result;
    }
    return cellText(cell);
  }

  if (barcodeFields.has(field)) {
    return cellText(cell);
  }

  return cellText(cell);
}
