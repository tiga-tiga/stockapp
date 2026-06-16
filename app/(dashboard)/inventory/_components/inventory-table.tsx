"use client";

import { useEffect, useMemo, useState } from "react";
import { Inbox, Pencil, ShoppingCart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import {
  ALL_COLUMNS,
  DEFAULT_VISIBLE_COLUMNS,
  LEGACY_COLUMN_IDS,
  SHOP_KEYS,
  type ColumnId,
} from "@/lib/products/constants";
import type { Product, UserRole } from "@/lib/db/schema";
import { can } from "@/lib/auth/permissions";
import { cn } from "@/lib/utils";
import { ColumnVisibility } from "./column-visibility";
import { StockBadge } from "./stock-badge";
import { QuantityCell } from "./quantity-cell";
import { Highlight } from "./highlight";
import { SortableHeader } from "./sortable-header";
import { useSearchParamsUpdater } from "./use-search-params-updater";
import { useInventoryActions } from "./inventory-actions-provider";

const STORAGE_KEY = "savanna.inventory.columns.v1";

interface Props {
  rows: Product[];
  searchQuery: string;
  role: UserRole;
}

interface ColumnMeta {
  id: ColumnId;
  label: string;
  align: "left" | "right";
  render: (row: Product, ctx: RenderCtx) => React.ReactNode;
  cellClassName?: string;
}

interface RenderCtx {
  searchQuery: string;
  role: UserRole;
}

const aedFormatter = new Intl.NumberFormat("en-AE", {
  style: "currency",
  currency: "AED",
  minimumFractionDigits: 2,
});

const dash = <span className="text-muted-foreground/60">—</span>;

const COLUMN_META: Record<ColumnId, ColumnMeta> = {
  productName: {
    id: "productName",
    label: "PRODUCT NAME",
    align: "left",
    render: (r, { searchQuery }) => (
      <span className="flex items-center gap-2 font-medium">
        <span className="truncate">
          <Highlight text={r.productName} q={searchQuery} />
        </span>
        {!r.isActive && (
          <Badge variant="warning" className="shrink-0 text-[10px] px-1.5 py-0">
            Deactivated
          </Badge>
        )}
      </span>
    ),
  },
  category: {
    id: "category",
    label: "CATEGORY",
    align: "left",
    render: (r) => r.category,
  },
  season: {
    id: "season",
    label: "SEASON",
    align: "left",
    render: (r) => r.season ?? dash,
  },
  glColor: {
    id: "glColor",
    label: "GL COLOR",
    align: "left",
    render: (r) => r.glColor ?? dash,
  },
  savannaColor: {
    id: "savannaColor",
    label: "SAVANNA COLOR",
    align: "left",
    render: (r) =>
      r.savannaColor ? (
        <span className="inline-flex items-center gap-2">
          <span
            className="inline-block h-2.5 w-2.5 rounded-full border border-border"
            style={{ background: cssSafeColor(r.savannaColor) }}
            aria-hidden
          />
          {r.savannaColor}
        </span>
      ) : (
        dash
      ),
  },
  size: {
    id: "size",
    label: "SIZES",
    align: "left",
    render: (r) => r.size ?? dash,
  },
  price: {
    id: "price",
    label: "PRICE",
    align: "right",
    cellClassName: "tabular-nums",
    render: (r) =>
      r.price !== null && r.price !== undefined
        ? aedFormatter.format(Number(r.price))
        : dash,
  },
  vendorCode: {
    id: "vendorCode",
    label: "VENDOR CODE",
    align: "left",
    cellClassName: "font-mono text-xs",
    render: (r) => r.vendorCode ?? dash,
  },
  glBarcode: {
    id: "glBarcode",
    label: "GL BARCODE",
    align: "left",
    cellClassName: "font-mono text-xs",
    render: (r) => r.glBarcode ?? dash,
  },
  glBarcode2: {
    id: "glBarcode2",
    label: "GL BARCODE 2",
    align: "left",
    cellClassName: "font-mono text-xs",
    render: (r) => r.glBarcode2 ?? dash,
  },
  savannaBarcode: {
    id: "savannaBarcode",
    label: "SAVANNA BARCODE",
    align: "left",
    cellClassName: "font-mono text-xs",
    render: (r) => r.savannaBarcode ?? dash,
  },
  stockMainshop: {
    id: "stockMainshop",
    label: "STOCKS IN HOUSE",
    align: "right",
    render: (r, { role }) => {
      const editable = can(role, "product:edit_quantity") && r.isActive;
      return editable ? (
        <QuantityCell
          productId={r.id}
          field="stockMainshop"
          initialValue={r.stockMainshop}
          initialVersion={r.version}
          editable
        />
      ) : (
        <StockBadge value={r.stockMainshop} />
      );
    },
  },
  stockWebsite: {
    id: "stockWebsite",
    label: "WEBSITE STOCKS",
    align: "right",
    render: (r, { role }) => {
      const editable = can(role, "product:edit_quantity") && r.isActive;
      return editable ? (
        <QuantityCell
          productId={r.id}
          field="stockWebsite"
          initialValue={r.stockWebsite}
          initialVersion={r.version}
          editable
        />
      ) : (
        <StockBadge value={r.stockWebsite} />
      );
    },
  },
  stockRetailer: {
    id: "stockRetailer",
    label: "STOCKS IN GL",
    align: "right",
    render: (r, { role }) => {
      const editable = can(role, "product:edit_quantity") && r.isActive;
      return editable ? (
        <QuantityCell
          productId={r.id}
          field="stockRetailer"
          initialValue={r.stockRetailer}
          initialVersion={r.version}
          editable
        />
      ) : (
        <StockBadge value={r.stockRetailer} />
      );
    },
  },
  sold: {
    id: "sold",
    label: "SOLD",
    align: "right",
    cellClassName: "tabular-nums text-muted-foreground",
    render: (r, { role }) => {
      const editable = can(role, "product:edit_sold") && r.isActive;
      return editable ? (
        <QuantityCell
          productId={r.id}
          field="sold"
          initialValue={r.sold}
          initialVersion={r.version}
          editable
          variant="plain"
        />
      ) : (
        <span title="Auto-updated by sales">{r.sold}</span>
      );
    },
  },
  notes: {
    id: "notes",
    label: "NOTES",
    align: "left",
    cellClassName: "max-w-[20rem] text-muted-foreground",
    render: (r) =>
      r.notes ? (
        <span className="block truncate" title={r.notes}>
          {r.notes}
        </span>
      ) : (
        dash
      ),
  },
};

function cssSafeColor(name: string): string {
  const map: Record<string, string> = {
    "Army Green": "#4b5320",
    "Off White": "#f5f5f0",
    "Light Gold": "#d4af37",
    "Hot Pink": "#ff69b4",
    "Powder Blue": "#b0e0e6",
    "Royal Blue": "#4169e1",
    "Navy Blue": "#1f2a5a",
    "Forest Green": "#228b22",
    "Burnt Orange": "#cc5500",
    "Mustard Yellow": "#e1ad01",
    "Charcoal Grey": "#36454f",
  };
  return map[name] ?? name.toLowerCase().replace(/\s+/g, "");
}

/**
 * Migrate a stored column-id array. Translates legacy ids (e.g. the pre-rename
 * `internalBarcode` → `glBarcode2`), drops anything unknown, dedupes, and
 * returns `null` when the result is empty or the input wasn't an array.
 *
 * Done as a transform (not a guard) because users with stored preferences
 * from before a rename should keep their other choices instead of losing all
 * column visibility settings.
 */
function migrateColumnIds(v: unknown): ColumnId[] | null {
  if (!Array.isArray(v)) return null;
  const valid = new Set<ColumnId>(ALL_COLUMNS.map((c) => c.id));
  const out: ColumnId[] = [];
  const seen = new Set<ColumnId>();
  for (const x of v) {
    if (typeof x !== "string") continue;
    const mapped = (LEGACY_COLUMN_IDS[x] ?? x) as ColumnId;
    if (!valid.has(mapped)) continue;
    if (seen.has(mapped)) continue;
    seen.add(mapped);
    out.push(mapped);
  }
  return out.length > 0 ? out : null;
}

export function InventoryTable({ rows, searchQuery, role }: Props) {
  const { update, isPending } = useSearchParamsUpdater();
  const { openEdit, openSell, selected, toggleSelected, selectMany } = useInventoryActions();

  const canSelect = can(role, "product:edit_quantity");
  const canEditFull = can(role, "product:edit_full");
  const canRecordSale = can(role, "sale:record");
  const showActions = canEditFull || canRecordSale;

  const [visible, setVisible] = useState<ColumnId[]>([...DEFAULT_VISIBLE_COLUMNS]);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const migrated = migrateColumnIds(JSON.parse(raw));
      if (migrated) setVisible(migrated);
    } catch {
      // ignore
    }
  }, []);

  function setVisibleAndPersist(next: ColumnId[]) {
    setVisible(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }

  const cols = useMemo(() => visible.map((id) => COLUMN_META[id]), [visible]);
  const renderCtx = useMemo<RenderCtx>(() => ({ searchQuery, role }), [searchQuery, role]);

  // "Select all on page" — checked when every row on this page is selected.
  const allOnPageSelected =
    rows.length > 0 && rows.every((r) => selected.has(r.id));
  const someOnPageSelected =
    !allOnPageSelected && rows.some((r) => selected.has(r.id));

  function toggleAll() {
    selectMany(rows.map((r) => r.id), !allOnPageSelected);
  }

  // +1 for select column, +1 for the row-actions column — empty-state colspan
  const leadCols = (canSelect ? 1 : 0) + (showActions ? 1 : 0);
  const colCount = leadCols + cols.length;

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <ColumnVisibility visible={visible} onChange={setVisibleAndPersist} />
      </div>

      <div
        className={cn(
          "relative overflow-auto rounded-md border bg-card",
          "max-h-[calc(100vh-280px)]",
          isPending && "opacity-60 transition-opacity",
        )}
      >
        <table className="w-full border-collapse text-sm">
          <thead className="sticky top-0 z-10 bg-muted/70 backdrop-blur">
            <tr className="border-b">
              {canSelect && (
                <th scope="col" className="w-10 px-3 align-middle">
                  <Checkbox
                    checked={
                      allOnPageSelected ? true : someOnPageSelected ? "indeterminate" : false
                    }
                    onCheckedChange={toggleAll}
                    aria-label="Select all rows on this page"
                  />
                </th>
              )}
              {showActions && (
                <th scope="col" className="w-16 px-2 text-left align-middle text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <span className="sr-only md:not-sr-only">Actions</span>
                </th>
              )}
              {cols.map((c) => (
                <th
                  key={c.id}
                  scope="col"
                  className={cn(
                    "h-10 whitespace-nowrap border-b px-3 text-left align-middle",
                    c.align === "right" && "text-right",
                    c.id === "productName" &&
                      "sticky left-0 z-20 bg-muted/95 md:static md:bg-transparent",
                  )}
                >
                  <SortableHeader column={c.id} label={c.label} align={c.align} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={colCount} className="py-16">
                  <EmptyState onClear={() =>
                    update({
                      q: "",
                      categories: [],
                      seasons: [],
                      colors: [],
                      sizes: [],
                      stockStatus: "any",
                      shops: [...SHOP_KEYS],
                    })
                  } />
                </td>
              </tr>
            ) : (
              rows.map((row) => {
                const isSel = selected.has(row.id);
                return (
                  <tr
                    key={row.id}
                    className={cn(
                      "border-b last:border-b-0 transition-colors hover:bg-muted/40",
                      isSel && "bg-primary/5",
                      !row.isActive && "opacity-60",
                    )}
                  >
                    {canSelect && (
                      <td className="px-3 align-middle">
                        <Checkbox
                          checked={isSel}
                          onCheckedChange={() => toggleSelected(row.id)}
                          aria-label={`Select ${row.productName}`}
                        />
                      </td>
                    )}
                    {showActions && (
                      <td className="px-1 align-middle">
                        <div className="flex items-center gap-0.5">
                          {canEditFull && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-muted-foreground hover:text-foreground"
                              onClick={() => openEdit(row)}
                              aria-label={`Edit ${row.productName}`}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                          )}
                          {canRecordSale && row.isActive && (
                            <SellButton row={row} onSell={() => openSell(row)} />
                          )}
                        </div>
                      </td>
                    )}
                    {cols.map((c) => (
                      <td
                        key={c.id}
                        className={cn(
                          "whitespace-nowrap px-3 py-2 align-middle",
                          c.align === "right" && "text-right",
                          c.id === "productName" &&
                            "sticky left-0 z-[1] bg-card md:static md:bg-transparent",
                          isSel && c.id === "productName" && "bg-primary/5",
                          c.cellClassName,
                        )}
                      >
                        {c.render(row, renderCtx)}
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SellButton({ row, onSell }: { row: Product; onSell: () => void }) {
  const totalStock = row.stockMainshop + row.stockWebsite + row.stockRetailer;
  const disabled = totalStock === 0;
  return (
    <Button
      variant="ghost"
      size="icon"
      className="h-7 w-7 text-emerald-600 hover:bg-emerald-50 hover:text-emerald-700 disabled:text-muted-foreground/40"
      onClick={onSell}
      disabled={disabled}
      title={disabled ? "No stock available" : "Record a sale"}
      aria-label={`Record a sale for ${row.productName}`}
    >
      <ShoppingCart className="h-3.5 w-3.5" />
    </Button>
  );
}

function EmptyState({ onClear }: { onClear: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <div className="rounded-full bg-muted p-3">
        <Inbox className="h-6 w-6 text-muted-foreground" />
      </div>
      <div className="space-y-1">
        <p className="text-sm font-medium">No products match</p>
        <p className="text-xs text-muted-foreground">
          Try adjusting your filters or search.
        </p>
      </div>
      <Button variant="outline" size="sm" onClick={onClear}>
        Clear all filters
      </Button>
    </div>
  );
}
