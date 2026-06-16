import { z } from "zod";

/**
 * Canonical Excel column order. Both import and export speak this exact
 * format. Changing it is a code change (intentional).
 */
export const EXCEL_COLUMNS = [
  { header: "BRAND", field: "brand" },
  { header: "CATEGORY", field: "category" },
  { header: "SEASON", field: "season" },
  { header: "PRODUCT NAME", field: "productName" },
  { header: "GL COLOR", field: "glColor" },
  { header: "SAVANNA COLOR", field: "savannaColor" },
  { header: "PRICE", field: "price" },
  { header: "SIZES", field: "size" },
  { header: "VENDOR CODE", field: "vendorCode" },
  { header: "GL BARCODE", field: "glBarcode" },
  { header: "GL BARCODE 2", field: "glBarcode2" },
  { header: "SAVANNA BARCODE", field: "savannaBarcode" },
  { header: "STOCKS IN HOUSE", field: "stockMainshop" },
  { header: "WEBSITE STOCKS", field: "stockWebsite" },
  { header: "STOCKS IN GL", field: "stockRetailer" },
  { header: "SOLD", field: "sold" },
  { header: "NOTES", field: "notes" },
] as const;

export type ExcelField = (typeof EXCEL_COLUMNS)[number]["field"];

export const SHEET_NAME = "Inventory";

/** Canonical fields whose absence is a hard error during import. */
export const REQUIRED_FIELDS: readonly ExcelField[] = [
  "category",
  "productName",
  "size",
  "savannaBarcode",
] as const;

/**
 * Sheet-name normalization. Uppercase + whitespace-collapse — used only
 * for matching the worksheet by name.
 */
export function normalizeHeader(s: string): string {
  return s.trim().toUpperCase().replace(/\s+/g, " ");
}

/**
 * Header-matching normalization. Lowercase, underscores → spaces, whitespace
 * collapsed. Strictly internal to the import path — export still emits exact
 * canonical headers.
 */
export function normalizeForMatch(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/\s+/g, " ");
}

/**
 * Aliases per canonical field. The list MUST include the canonical name
 * (normalized) somewhere; everything else is a tolerated variant we've seen
 * in the wild — pluralizations, names from the brand's source-of-truth
 * spreadsheets, common shortenings.
 *
 * NOTE: a bare `'barcode'` maps to `savannaBarcode` since that's the matching
 * key. A file with just one BARCODE column will be treated as Savanna's.
 */
const HEADER_ALIASES: Record<ExcelField, readonly string[]> = {
  brand: ["brand"],
  category: ["category", "cat"],
  season: ["season"],
  productName: ["product name", "product", "name", "productname"],
  glColor: ["gl color", "glcolor", "color gl"],
  savannaColor: ["savanna color", "savannacolor", "color", "color savanna"],
  price: ["price", "unit price", "cost"],
  size: ["size", "sizes"],
  vendorCode: ["vendor code", "vendorcode", "vendor"],
  glBarcode: ["gl barcode", "glbarcode", "barcode gl"],
  glBarcode2: [
    "gl barcode 2",
    "glbarcode2",
    "gl barcode2",
    "barcode 2",
    // Pre-rename header — files exported before the rename still call this
    // column "INTERNAL BARCODE". Kept so legacy uploads still resolve.
    "internal barcode",
    "internalbarcode",
    "barcode internal",
  ],
  savannaBarcode: [
    "savanna barcode",
    "savannabarcode",
    "barcode",
    "barcode savanna",
  ],
  stockMainshop: [
    "stocks mainshop",
    "stock mainshop",
    "stocks in house",
    "mainshop stock",
    "mainshop",
    "in house",
    "stocks in house qty",
  ],
  stockWebsite: [
    "website stocks",
    "stock website",
    "web stocks",
    "website",
    "web",
    "website stock",
    "stocks website",
  ],
  stockRetailer: [
    "stocks retailer",
    "stock retailer",
    "stocks in gl",
    "retailer stock",
    "gl stock",
    "retailer",
    "in gl",
    "stocks in gl qty",
  ],
  sold: ["sold", "qty sold"],
  notes: ["notes", "note", "remarks", "remark", "comments", "comment"],
};

// Reverse lookup, first-write wins.
const NORMALIZED_TO_FIELD: Map<string, ExcelField> = (() => {
  const m = new Map<string, ExcelField>();
  for (const field of Object.keys(HEADER_ALIASES) as ExcelField[]) {
    for (const alias of HEADER_ALIASES[field]) {
      const key = normalizeForMatch(alias);
      if (!m.has(key)) m.set(key, field);
    }
  }
  return m;
})();

// Canonical-form-only lookup so "exact canonical" matches are distinguishable
// from alias matches in the preview UI.
const CANONICAL_NORMALIZED: Map<ExcelField, string> = new Map(
  EXCEL_COLUMNS.map((c) => [c.field, normalizeForMatch(c.header)]),
);

export type HeaderMatchType = "exact" | "alias" | "ignored";

export interface HeaderMatch {
  field: ExcelField;
  type: "exact" | "alias";
}

/**
 * Resolve a raw Excel header to a canonical field, or null when no match.
 * Tries (in order):
 *   1. exact match against the canonical header (normalized)
 *   2. exact match against any alias (normalized)
 *   3. trailing 's' strip + retry against (1) and (2)
 */
export function findFieldForHeader(headerText: string): HeaderMatch | null {
  const n = normalizeForMatch(headerText);
  if (!n) return null;

  // 1. Exact canonical match.
  for (const [field, canonical] of CANONICAL_NORMALIZED) {
    if (n === canonical) return { field, type: "exact" };
  }
  // 2. Alias match.
  const alias = NORMALIZED_TO_FIELD.get(n);
  if (alias) return { field: alias, type: "alias" };

  // 3. Plural fallback.
  if (n.endsWith("s") && n.length > 1) {
    const singular = n.slice(0, -1);
    for (const [field, canonical] of CANONICAL_NORMALIZED) {
      if (singular === canonical) return { field, type: "alias" };
    }
    const pluralAlias = NORMALIZED_TO_FIELD.get(singular);
    if (pluralAlias) return { field: pluralAlias, type: "alias" };
  }

  return null;
}

/** Returns the alias list for a canonical field — for error messages. */
export function aliasesFor(field: ExcelField): readonly string[] {
  return HEADER_ALIASES[field];
}

// ---------------------------------------------------------------------------
// Zod parsed-row schema. Applied to each raw {header → cell} record from the
// reader. Required fields fail validation here; optional ones coerce to null.
// ---------------------------------------------------------------------------

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v && v.length ? v : null))
    .nullable();

const requiredText = (max: number, label: string) =>
  z
    .string({ required_error: `Missing required field ${label}` })
    .trim()
    .min(1, `Missing required field ${label}`)
    .max(max, `${label} too long`);

const nonNegativeInt = z
  .number({ invalid_type_error: "Invalid number" })
  .int("Must be a whole number")
  .min(0, "Cannot be negative")
  .max(1_000_000);

/**
 * Like `nonNegativeInt` but accepts empty/missing cells as `null` (rather
 * than coercing to 0). This distinction matters when "preserve existing
 * stock values" is enabled: a null in the file means "leave existing
 * untouched"; an explicit 0 means "set to 0". Non-numeric strings still
 * fail validation.
 */
const nonNegativeIntNullable = z
  .number({ invalid_type_error: "Invalid number" })
  .int("Must be a whole number")
  .min(0, "Cannot be negative")
  .max(1_000_000)
  .nullish()
  .transform((v) => (v ?? null) as number | null);

const priceCoerced = z
  .union([z.number(), z.string(), z.null(), z.undefined()])
  .transform((v) => {
    if (v === null || v === undefined) return null;
    if (typeof v === "number") return Number.isFinite(v) ? v.toFixed(2) : null;
    const cleaned = v.trim().replace(/[,$AED\s]/g, "");
    if (cleaned === "") return null;
    const n = Number.parseFloat(cleaned);
    if (!Number.isFinite(n) || n < 0) return null;
    return n.toFixed(2);
  })
  .nullable();

const savannaBarcodeRequired = z
  .string({ required_error: "Missing Savanna barcode" })
  .trim()
  .min(1, "Missing Savanna barcode")
  .max(100, "Savanna barcode too long");

/**
 * Row shape after Zod parsing. Field names match `products` DB columns
 * (camelCase). Values are normalized (price as string, ints as numbers, nulls
 * for empty optional cells).
 */
export const parsedRowSchema = z.object({
  brand: optionalText(100).transform((v) => v ?? "SAVANNA"),
  category: requiredText(80, "CATEGORY"),
  season: optionalText(80),
  productName: requiredText(200, "PRODUCT NAME"),
  glColor: optionalText(80),
  savannaColor: optionalText(80),
  price: priceCoerced,
  size: requiredText(30, "SIZES"),
  vendorCode: optionalText(100),
  glBarcode: optionalText(100),
  glBarcode2: optionalText(100),
  savannaBarcode: savannaBarcodeRequired,
  // Stock + sold are nullable: empty cells become `null` (not 0). The
  // executor decides what to do with `null` based on the preserveStock flag.
  stockMainshop: nonNegativeIntNullable,
  stockWebsite: nonNegativeIntNullable,
  stockRetailer: nonNegativeIntNullable,
  sold: nonNegativeIntNullable,
  notes: optionalText(2000),
});

export type ParsedRow = z.infer<typeof parsedRowSchema>;
