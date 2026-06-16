import type { Product } from "@/lib/db/schema";

/** Columns the user is allowed to sort by. Whitelisted to keep EXPLAIN plans predictable. */
export const SORTABLE_COLUMNS = [
  "productName",
  "category",
  "season",
  "glColor",
  "savannaColor",
  "size",
  "price",
  "vendorCode",
  "glBarcode",
  "glBarcode2",
  "savannaBarcode",
  "stockMainshop",
  "stockWebsite",
  "stockRetailer",
  "sold",
  "notes",
] as const satisfies readonly (keyof Product)[];

export type SortableColumn = (typeof SORTABLE_COLUMNS)[number];

export function isSortableColumn(v: unknown): v is SortableColumn {
  return typeof v === "string" && (SORTABLE_COLUMNS as readonly string[]).includes(v);
}

export type SortDir = "asc" | "desc";
export type StockStatus = "any" | "in_stock" | "low_stock" | "out_of_stock";

/**
 * The three stock locations. The shop filter is a multi-select over these;
 * "in stock" means stock > 0 in ANY selected shop. (Phase 7 replaced the old
 * single-value `Shop = both | mainshop | retailer`.)
 */
export const SHOP_KEYS = ["mainshop", "website", "retailer"] as const;
export type ShopKey = (typeof SHOP_KEYS)[number];

export const SHOP_LABELS: Record<ShopKey, string> = {
  mainshop: "In House",
  website: "Website",
  retailer: "GL",
};

export function isShopKey(v: unknown): v is ShopKey {
  return typeof v === "string" && (SHOP_KEYS as readonly string[]).includes(v);
}

/** Logical clothing size order. Anything not listed falls to the end alphabetically. */
const SIZE_ORDER = [
  "XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL", "OS", "FS",
];

export function compareSizes(a: string, b: string): number {
  const ia = SIZE_ORDER.indexOf(a.toUpperCase());
  const ib = SIZE_ORDER.indexOf(b.toUpperCase());
  if (ia !== -1 && ib !== -1) return ia - ib;
  if (ia !== -1) return -1;
  if (ib !== -1) return 1;
  return a.localeCompare(b);
}

export const PAGE_SIZE_OPTIONS = [25, 50, 100, 200] as const;
export type PageSize = (typeof PAGE_SIZE_OPTIONS)[number];
export const DEFAULT_PAGE_SIZE: PageSize = 50;

export function isPageSize(n: number): n is PageSize {
  return (PAGE_SIZE_OPTIONS as readonly number[]).includes(n);
}

/**
 * Display labels match the SAVANNA-canonical Excel header strings exactly
 * (UPPERCASE) so the UI and the file speak the same vocabulary. Column ORDER
 * matches the file too.
 */
export const ALL_COLUMNS = [
  { id: "productName", label: "PRODUCT NAME" },
  { id: "category", label: "CATEGORY" },
  { id: "season", label: "SEASON" },
  { id: "glColor", label: "GL COLOR" },
  { id: "savannaColor", label: "SAVANNA COLOR" },
  { id: "price", label: "PRICE" },
  { id: "size", label: "SIZES" },
  { id: "vendorCode", label: "VENDOR CODE" },
  { id: "glBarcode", label: "GL BARCODE" },
  { id: "glBarcode2", label: "GL BARCODE 2" },
  { id: "savannaBarcode", label: "SAVANNA BARCODE" },
  { id: "stockMainshop", label: "STOCKS IN HOUSE" },
  { id: "stockWebsite", label: "WEBSITE STOCKS" },
  { id: "stockRetailer", label: "STOCKS IN GL" },
  { id: "sold", label: "SOLD" },
  { id: "notes", label: "NOTES" },
] as const satisfies readonly { id: SortableColumn; label: string }[];

export type ColumnId = (typeof ALL_COLUMNS)[number]["id"];

/**
 * Columns hidden by default (user can re-enable via the gear icon).
 * NOTES is hidden because cells are long; VENDOR CODE is hidden because it's
 * rarely needed for day-to-day browsing.
 */
const DEFAULT_HIDDEN: ReadonlySet<ColumnId> = new Set(["notes", "vendorCode"]);

export const DEFAULT_VISIBLE_COLUMNS: readonly ColumnId[] = ALL_COLUMNS.map(
  (c) => c.id,
).filter((id) => !DEFAULT_HIDDEN.has(id));

/**
 * Legacy column-id renames. The inventory table loads its visibility
 * preference from localStorage; if the user has a stored array from before a
 * rename, we translate the old id rather than dropping the row entirely.
 */
export const LEGACY_COLUMN_IDS: Record<string, ColumnId> = {
  internalBarcode: "glBarcode2",
};
