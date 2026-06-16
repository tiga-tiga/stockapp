/**
 * Display labels for `audit_log.field_changed` values. The stored values are
 * raw DB column names (e.g. `stock_mainshop`); the labels here are the
 * SAVANNA-canonical Excel header strings users recognize.
 *
 * Used by:
 *  - the timeline UI (audit-group-item.tsx) for the diff display
 *  - the CSV export route handler for the entity-display column
 *
 * Backward compatibility: pre-rename audit rows still carry
 * `internal_barcode` here; that key intentionally maps to the new column's
 * display label ("GL BARCODE 2") so old entries read correctly.
 */
export const FIELD_LABEL: Record<string, string> = {
  brand: "BRAND",
  category: "CATEGORY",
  season: "SEASON",
  product_name: "PRODUCT NAME",
  gl_color: "GL COLOR",
  savanna_color: "SAVANNA COLOR",
  price: "PRICE",
  size: "SIZES",
  vendor_code: "VENDOR CODE",
  gl_barcode: "GL BARCODE",
  gl_barcode_2: "GL BARCODE 2",
  internal_barcode: "GL BARCODE 2", // legacy rows, see note above
  savanna_barcode: "SAVANNA BARCODE",
  stock_mainshop: "STOCKS IN HOUSE",
  stock_website: "WEBSITE STOCKS",
  stock_retailer: "STOCKS IN GL",
  sold: "SOLD",
  notes: "NOTES",
  is_active: "active",
  role: "role",
  name: "name",
  email: "email",
  password: "password",
};

export function labelForField(field: string | null | undefined): string {
  if (!field) return "";
  return FIELD_LABEL[field] ?? field.replace(/_/g, " ");
}
