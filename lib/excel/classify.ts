import { isNotNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { products, type Product } from "@/lib/db/schema";
import type { ParsedRow } from "./schema";

export interface NewProductPreview {
  rowNumber: number;
  savannaBarcode: string;
  productName: string;
  category: string;
  size: string;
}

export interface UpdatePreview {
  rowNumber: number;
  productId: string;
  savannaBarcode: string;
  productName: string;
  changedFieldCount: number;
}

export interface DeactivationPreview {
  productId: string;
  savannaBarcode: string;
  productName: string;
}

export interface StockWarning {
  /** Currently-active products with stock > 0 in either shop. */
  existingProductsWithStock: number;
  /**
   * File rows that match an existing product where the file's stock value
   * is null OR 0 AND the existing product currently has > 0 stock in either
   * shop. These are the rows that would have their stock zeroed if the
   * import is confirmed with preserveStock = false.
   */
  matchedRowsThatWouldZeroStock: number;
}

export interface Classification {
  newProducts: NewProductPreview[];
  updates: UpdatePreview[];
  deactivations: DeactivationPreview[];
  unchangedCount: number;
  stockWarning: StockWarning;
}

/**
 * Compare parsed rows against the current `products` state. The matching key
 * is `savanna_barcode`. The classifier returns short previews — the full
 * parsed rows live elsewhere (preview_summary.rows).
 *
 * Deactivation rule: any active product whose barcode is NOT in the file gets
 * deactivated. Products without a barcode are excluded from deactivation (we
 * can't match them anyway).
 */
export async function classifyParsedRows(
  rows: Array<ParsedRow & { rowNumber: number }>,
): Promise<Classification> {
  // Pull only the columns we need for diffing.
  const dbRows = await db
    .select({
      id: products.id,
      brand: products.brand,
      category: products.category,
      season: products.season,
      productName: products.productName,
      glColor: products.glColor,
      savannaColor: products.savannaColor,
      size: products.size,
      price: products.price,
      vendorCode: products.vendorCode,
      glBarcode: products.glBarcode,
      glBarcode2: products.glBarcode2,
      savannaBarcode: products.savannaBarcode,
      stockMainshop: products.stockMainshop,
      stockWebsite: products.stockWebsite,
      stockRetailer: products.stockRetailer,
      sold: products.sold,
      notes: products.notes,
      isActive: products.isActive,
    })
    .from(products)
    .where(isNotNull(products.savannaBarcode));

  const dbByBarcode = new Map<string, (typeof dbRows)[number]>();
  for (const r of dbRows) {
    if (r.savannaBarcode) dbByBarcode.set(r.savannaBarcode, r);
  }

  const fileBarcodes = new Set<string>();
  const newProducts: NewProductPreview[] = [];
  const updates: UpdatePreview[] = [];
  let unchanged = 0;
  let matchedRowsThatWouldZeroStock = 0;

  for (const row of rows) {
    fileBarcodes.add(row.savannaBarcode);
    const existing = dbByBarcode.get(row.savannaBarcode);

    if (!existing) {
      newProducts.push({
        rowNumber: row.rowNumber,
        savannaBarcode: row.savannaBarcode,
        productName: row.productName,
        category: row.category,
        size: row.size,
      });
      continue;
    }

    // Stock-zero warning math: a row "would zero stock" when ALL file stock
    // cells are null-or-0 AND the existing product has > 0 in any shop.
    const fileMainZero = row.stockMainshop === null || row.stockMainshop === 0;
    const fileWebZero = row.stockWebsite === null || row.stockWebsite === 0;
    const fileRetailZero = row.stockRetailer === null || row.stockRetailer === 0;
    const existingHadStock =
      existing.stockMainshop > 0 ||
      existing.stockWebsite > 0 ||
      existing.stockRetailer > 0;
    if (fileMainZero && fileWebZero && fileRetailZero && existingHadStock) {
      matchedRowsThatWouldZeroStock += 1;
    }

    const changedFieldCount = diffCount(existing, row);
    if (changedFieldCount === 0) {
      unchanged += 1;
      continue;
    }
    updates.push({
      rowNumber: row.rowNumber,
      productId: existing.id,
      savannaBarcode: row.savannaBarcode,
      productName: row.productName,
      changedFieldCount,
    });
  }

  // Tally existing products with non-zero stock (denominator for the warning).
  let existingProductsWithStock = 0;
  for (const r of dbRows) {
    if (!r.isActive) continue;
    if (r.stockMainshop > 0 || r.stockWebsite > 0 || r.stockRetailer > 0) {
      existingProductsWithStock++;
    }
  }

  // Active products whose barcodes are NOT in the file → deactivate.
  const deactivations: DeactivationPreview[] = [];
  for (const r of dbRows) {
    if (!r.savannaBarcode) continue;
    if (!r.isActive) continue;
    if (fileBarcodes.has(r.savannaBarcode)) continue;
    deactivations.push({
      productId: r.id,
      savannaBarcode: r.savannaBarcode,
      productName: r.productName,
    });
  }

  return {
    newProducts,
    updates,
    deactivations,
    unchangedCount: unchanged,
    stockWarning: {
      existingProductsWithStock,
      matchedRowsThatWouldZeroStock,
    },
  };
}

type DbProductForDiff = Pick<
  Product,
  | "brand"
  | "category"
  | "season"
  | "productName"
  | "glColor"
  | "savannaColor"
  | "size"
  | "price"
  | "vendorCode"
  | "glBarcode"
  | "glBarcode2"
  | "savannaBarcode"
  | "stockMainshop"
  | "stockWebsite"
  | "stockRetailer"
  | "sold"
  | "notes"
  | "isActive"
>;

function diffCount(existing: DbProductForDiff, row: ParsedRow): number {
  let n = 0;
  if (existing.brand !== row.brand) n++;
  if (existing.category !== row.category) n++;
  if ((existing.season ?? null) !== row.season) n++;
  if (existing.productName !== row.productName) n++;
  if ((existing.glColor ?? null) !== row.glColor) n++;
  if ((existing.savannaColor ?? null) !== row.savannaColor) n++;
  if (existing.size !== row.size) n++;
  // numeric price compare
  {
    const a = existing.price === null ? null : Number(existing.price);
    const b = row.price === null ? null : Number(row.price);
    if (a !== b) n++;
  }
  if ((existing.vendorCode ?? null) !== row.vendorCode) n++;
  if ((existing.glBarcode ?? null) !== row.glBarcode) n++;
  if ((existing.glBarcode2 ?? null) !== row.glBarcode2) n++;
  // savannaBarcode is the match key — never differs here.
  // Default semantic (preserveStock = OFF): null file cell ⇒ 0. The classifier
  // counts changes under that semantic so the preview reflects what happens
  // if the user doesn't tick the preserve checkbox.
  if (existing.stockMainshop !== (row.stockMainshop ?? 0)) n++;
  if (existing.stockWebsite !== (row.stockWebsite ?? 0)) n++;
  if (existing.stockRetailer !== (row.stockRetailer ?? 0)) n++;
  if (existing.sold !== (row.sold ?? 0)) n++;
  if ((existing.notes ?? null) !== row.notes) n++;
  // If the row was deactivated and is now in the file → reactivation counts.
  if (!existing.isActive) n++;
  return n;
}

/**
 * Resolve `productId` for an upsert row: returns null for new SKUs, the
 * existing product UUID otherwise. Used by the execute phase to know which
 * snapshot row corresponds to which file row.
 */
export async function lookupExistingByBarcode(
  barcodes: string[],
): Promise<Map<string, string>> {
  if (barcodes.length === 0) return new Map();
  const rows = await db
    .select({ id: products.id, savannaBarcode: products.savannaBarcode })
    .from(products)
    .where(isNotNull(products.savannaBarcode));
  const out = new Map<string, string>();
  const set = new Set(barcodes);
  for (const r of rows) {
    if (r.savannaBarcode && set.has(r.savannaBarcode)) out.set(r.savannaBarcode, r.id);
  }
  return out;
}

