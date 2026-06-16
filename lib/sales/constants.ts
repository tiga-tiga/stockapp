import type { SaleStockSource } from "@/lib/db/schema";
import { SHOP_LABELS } from "@/lib/products/constants";

/** Columns the sales table can sort by. Server-side, whitelisted. */
export const SALE_SORTABLE_COLUMNS = ["soldAt", "totalAmount", "quantity"] as const;
export type SaleSortableColumn = (typeof SALE_SORTABLE_COLUMNS)[number];

export function isSaleSortableColumn(v: unknown): v is SaleSortableColumn {
  return (
    typeof v === "string" &&
    (SALE_SORTABLE_COLUMNS as readonly string[]).includes(v)
  );
}

export type SortDir = "asc" | "desc";

export const SALE_PAGE_SIZE_OPTIONS = [25, 50, 100, 200] as const;
export type SalePageSize = (typeof SALE_PAGE_SIZE_OPTIONS)[number];
export const SALE_DEFAULT_PAGE_SIZE: SalePageSize = 50;

export function isSalePageSize(n: number): n is SalePageSize {
  return (SALE_PAGE_SIZE_OPTIONS as readonly number[]).includes(n);
}

/** Stock-source label reuse — same wording as the inventory shop labels. */
export const SOURCE_LABELS: Record<SaleStockSource, string> = SHOP_LABELS;

export const SALE_DATE_PRESETS = [
  "today",
  "yesterday",
  "7d",
  "30d",
  "month",
  "last_month",
  "custom",
] as const;
export type SaleDatePreset = (typeof SALE_DATE_PRESETS)[number];

export const SALE_DATE_PRESET_LABELS: Record<SaleDatePreset, string> = {
  today: "Today",
  yesterday: "Yesterday",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  month: "This month",
  last_month: "Last month",
  custom: "Custom",
};
