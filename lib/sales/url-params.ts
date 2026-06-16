import { SALE_STOCK_SOURCES, type SaleStockSource } from "@/lib/db/schema";
import {
  SALE_DATE_PRESETS,
  SALE_DEFAULT_PAGE_SIZE,
  isSalePageSize,
  isSaleSortableColumn,
  type SaleDatePreset,
  type SalePageSize,
  type SaleSortableColumn,
  type SortDir,
} from "./constants";

export interface SalesSearchParams {
  q: string;
  sources: SaleStockSource[];
  staff: string[];
  range: SaleDatePreset | null;
  from: string | null;
  to: string | null;
  showVoided: boolean;
  sortBy: SaleSortableColumn;
  sortDir: SortDir;
  page: number;
  pageSize: SalePageSize;
}

const SOURCE_SET = new Set<string>(SALE_STOCK_SOURCES);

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
  return v.split(",").map((s) => s.trim()).filter(Boolean);
}

function parseIsoDate(v: string | undefined): string | null {
  if (!v) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}

export function parseSalesSearchParams(
  src: URLSearchParams | Record<string, string | string[] | undefined>,
): SalesSearchParams {
  const sources = parseCsv(getOne(src, "source")).filter(
    (s): s is SaleStockSource => SOURCE_SET.has(s),
  );
  const staff = parseCsv(getOne(src, "staff")).filter((u) =>
    /^[0-9a-f-]{36}$/i.test(u),
  );

  const rangeRaw = getOne(src, "range") as SaleDatePreset | undefined;
  const range: SaleDatePreset | null =
    rangeRaw && (SALE_DATE_PRESETS as readonly string[]).includes(rangeRaw)
      ? rangeRaw
      : null;

  const rawSort = getOne(src, "sort"); // "soldAt:desc"
  let sortBy: SaleSortableColumn = "soldAt";
  let sortDir: SortDir = "desc";
  if (rawSort) {
    const [col, dir] = rawSort.split(":");
    if (isSaleSortableColumn(col)) {
      sortBy = col;
      sortDir = dir === "asc" ? "asc" : "desc";
    }
  }

  const page = Math.max(1, Number.parseInt(getOne(src, "page") ?? "1", 10) || 1);
  const pageSizeRaw = Number.parseInt(
    getOne(src, "pageSize") ?? String(SALE_DEFAULT_PAGE_SIZE),
    10,
  );
  const pageSize: SalePageSize = isSalePageSize(pageSizeRaw)
    ? pageSizeRaw
    : SALE_DEFAULT_PAGE_SIZE;

  return {
    q: (getOne(src, "q") ?? "").trim(),
    sources,
    staff,
    range,
    from: parseIsoDate(getOne(src, "from")),
    to: parseIsoDate(getOne(src, "to")),
    showVoided: getOne(src, "voided") === "1",
    sortBy,
    sortDir,
    page,
    pageSize,
  };
}

export function buildSalesSearchParams(
  current: SalesSearchParams,
  patch: Partial<SalesSearchParams>,
  opts: { keepPage?: boolean } = {},
): string {
  const merged: SalesSearchParams = { ...current, ...patch };
  if (!opts.keepPage && !("page" in patch)) merged.page = 1;

  const p = new URLSearchParams();
  if (merged.q) p.set("q", merged.q);
  if (merged.sources.length) p.set("source", merged.sources.join(","));
  if (merged.staff.length) p.set("staff", merged.staff.join(","));
  if (merged.range) p.set("range", merged.range);
  if (merged.from) p.set("from", merged.from);
  if (merged.to) p.set("to", merged.to);
  if (merged.showVoided) p.set("voided", "1");
  if (!(merged.sortBy === "soldAt" && merged.sortDir === "desc")) {
    p.set("sort", `${merged.sortBy}:${merged.sortDir}`);
  }
  if (merged.page > 1) p.set("page", String(merged.page));
  if (merged.pageSize !== SALE_DEFAULT_PAGE_SIZE) {
    p.set("pageSize", String(merged.pageSize));
  }
  return p.toString();
}

export function hasAnySalesFilter(p: SalesSearchParams): boolean {
  return (
    !!p.q ||
    p.sources.length > 0 ||
    p.staff.length > 0 ||
    p.range !== null ||
    p.from !== null ||
    p.to !== null ||
    p.showVoided
  );
}

/**
 * Resolve a preset (or explicit custom from/to) into Date bounds. Uses the
 * server's local clock; the slight tz drift at the day boundary is acceptable
 * (documented limitation, same as the audit timeline).
 */
export function resolveSalesDateRange(
  p: SalesSearchParams,
  now: Date = new Date(),
): { from: Date | null; to: Date | null } {
  const startOfDay = (d: Date) => {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
  };
  const endOfDay = (d: Date) => {
    const x = new Date(d);
    x.setHours(23, 59, 59, 999);
    return x;
  };

  switch (p.range) {
    case "today":
      return { from: startOfDay(now), to: endOfDay(now) };
    case "yesterday": {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      return { from: startOfDay(y), to: endOfDay(y) };
    }
    case "7d": {
      const f = new Date(now);
      f.setDate(f.getDate() - 6);
      return { from: startOfDay(f), to: endOfDay(now) };
    }
    case "30d": {
      const f = new Date(now);
      f.setDate(f.getDate() - 29);
      return { from: startOfDay(f), to: endOfDay(now) };
    }
    case "month": {
      const f = new Date(now.getFullYear(), now.getMonth(), 1);
      return { from: startOfDay(f), to: endOfDay(now) };
    }
    case "last_month": {
      const f = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const t = new Date(now.getFullYear(), now.getMonth(), 0); // last day prev month
      return { from: startOfDay(f), to: endOfDay(t) };
    }
    default:
      return {
        from: p.from ? startOfDay(new Date(`${p.from}T00:00:00`)) : null,
        to: p.to ? endOfDay(new Date(`${p.to}T00:00:00`)) : null,
      };
  }
}
