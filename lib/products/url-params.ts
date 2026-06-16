import {
  DEFAULT_PAGE_SIZE,
  isPageSize,
  isShopKey,
  isSortableColumn,
  SHOP_KEYS,
  type PageSize,
  type ShopKey,
  type SortDir,
  type SortableColumn,
  type StockStatus,
} from "./constants";

export interface ProductListSearchParams {
  q: string;
  categories: string[];
  seasons: string[];
  colors: string[];
  sizes: string[];
  stockStatus: StockStatus;
  /** Selected stock locations. Empty or all-three both mean "any shop". */
  shops: ShopKey[];
  sortBy: SortableColumn | null;
  sortDir: SortDir;
  page: number;
  pageSize: PageSize;
  /** Include deactivated products (is_active = false) in results. */
  includeDeactivated: boolean;
}

const STOCK_STATUSES: readonly StockStatus[] = [
  "any",
  "in_stock",
  "low_stock",
  "out_of_stock",
];

/**
 * Parse the `shop` URL param into a list of shop keys.
 *  - new form: comma-separated, e.g. "mainshop,website"
 *  - legacy single value: "mainshop" / "retailer" (Phase 2–6)
 *  - legacy "both": means "any shop" → all three
 * Anything unrecognized / empty → all three (the default "any" semantics).
 */
function parseShops(v: string | undefined): ShopKey[] {
  if (!v) return [...SHOP_KEYS];
  const parts = v.split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.includes("both")) return [...SHOP_KEYS];
  const keys = parts.filter(isShopKey);
  return keys.length > 0 ? Array.from(new Set(keys)) : [...SHOP_KEYS];
}

/** True when the shop filter is effectively unrestricted (all three selected). */
export function shopsAreAll(shops: ShopKey[]): boolean {
  return SHOP_KEYS.every((k) => shops.includes(k));
}

function getOne(
  src: URLSearchParams | Record<string, string | string[] | undefined>,
  key: string,
): string | undefined {
  if (src instanceof URLSearchParams) return src.get(key) ?? undefined;
  const v = src[key];
  if (Array.isArray(v)) return v[0];
  return v;
}

function parseCsv(v: string | undefined): string[] {
  if (!v) return [];
  return v
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Parse Next.js searchParams (server side) or URLSearchParams (client) into a typed shape. */
export function parseProductSearchParams(
  src: URLSearchParams | Record<string, string | string[] | undefined>,
): ProductListSearchParams {
  const rawSort = getOne(src, "sort"); // "productName:asc"
  let sortBy: SortableColumn | null = null;
  let sortDir: SortDir = "asc";
  if (rawSort) {
    const [col, dir] = rawSort.split(":");
    if (isSortableColumn(col)) {
      sortBy = col;
      sortDir = dir === "desc" ? "desc" : "asc";
    }
  }

  const pageNum = Math.max(1, Number.parseInt(getOne(src, "page") ?? "1", 10) || 1);
  const pageSizeRaw = Number.parseInt(
    getOne(src, "pageSize") ?? String(DEFAULT_PAGE_SIZE),
    10,
  );
  const pageSize: PageSize = isPageSize(pageSizeRaw) ? pageSizeRaw : DEFAULT_PAGE_SIZE;

  const stockRaw = getOne(src, "stock") as StockStatus | undefined;
  const stockStatus: StockStatus = stockRaw && STOCK_STATUSES.includes(stockRaw)
    ? stockRaw
    : "any";

  const shops = parseShops(getOne(src, "shop"));

  return {
    q: (getOne(src, "q") ?? "").trim(),
    categories: parseCsv(getOne(src, "category")),
    seasons: parseCsv(getOne(src, "season")),
    colors: parseCsv(getOne(src, "color")),
    sizes: parseCsv(getOne(src, "size")),
    stockStatus,
    shops,
    sortBy,
    sortDir,
    page: pageNum,
    pageSize,
    includeDeactivated: getOne(src, "deactivated") === "1",
  };
}

/**
 * Build a search-param string, omitting defaults so URLs stay clean.
 * `next.page` is forced unless caller passes `keepPage: true`.
 */
export function buildSearchParams(
  current: ProductListSearchParams,
  patch: Partial<ProductListSearchParams>,
  opts: { keepPage?: boolean } = {},
): string {
  const merged: ProductListSearchParams = { ...current, ...patch };
  if (!opts.keepPage && !("page" in patch)) merged.page = 1;

  const p = new URLSearchParams();
  if (merged.q) p.set("q", merged.q);
  if (merged.categories.length) p.set("category", merged.categories.join(","));
  if (merged.seasons.length) p.set("season", merged.seasons.join(","));
  if (merged.colors.length) p.set("color", merged.colors.join(","));
  if (merged.sizes.length) p.set("size", merged.sizes.join(","));
  if (merged.stockStatus !== "any") p.set("stock", merged.stockStatus);
  // Omit when all three are selected (the "any shop" default).
  if (!shopsAreAll(merged.shops) && merged.shops.length > 0) {
    p.set("shop", merged.shops.join(","));
  }
  if (merged.sortBy) p.set("sort", `${merged.sortBy}:${merged.sortDir}`);
  if (merged.includeDeactivated) p.set("deactivated", "1");
  if (merged.page > 1) p.set("page", String(merged.page));
  if (merged.pageSize !== DEFAULT_PAGE_SIZE) p.set("pageSize", String(merged.pageSize));

  return p.toString();
}

export function hasAnyFilter(params: ProductListSearchParams): boolean {
  return (
    !!params.q ||
    params.categories.length > 0 ||
    params.seasons.length > 0 ||
    params.colors.length > 0 ||
    params.sizes.length > 0 ||
    params.stockStatus !== "any" ||
    !shopsAreAll(params.shops)
  );
}

export function countActiveFilters(params: ProductListSearchParams): number {
  let n = 0;
  n += params.categories.length;
  n += params.seasons.length;
  n += params.colors.length;
  n += params.sizes.length;
  if (params.stockStatus !== "any") n += 1;
  if (!shopsAreAll(params.shops)) n += 1;
  if (params.includeDeactivated) n += 1;
  return n;
}
