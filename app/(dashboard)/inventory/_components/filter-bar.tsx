"use client";

import { useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { MultiFilter } from "./multi-filter";
import { StockFilter } from "./stock-filter";
import { useSearchParamsUpdater } from "./use-search-params-updater";
import type { Facet } from "@/lib/products/queries";
import { hasAnyFilter, countActiveFilters } from "@/lib/products/url-params";
import { SHOP_KEYS } from "@/lib/products/constants";
import type { UserRole } from "@/lib/db/schema";
import { can } from "@/lib/auth/permissions";

interface Props {
  facets: {
    categories: Facet[];
    seasons: Facet[];
    colors: Facet[];
    sizes: Facet[];
  };
  role: UserRole;
}

function ColorSwatch({ value }: { value: string }) {
  return (
    <span className="flex items-center gap-2">
      <span
        className="inline-block h-3 w-3 rounded-full border border-border"
        style={{ background: cssColorOrFallback(value) }}
        aria-hidden
      />
      <span>{value}</span>
    </span>
  );
}

function cssColorOrFallback(name: string): string {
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
  if (map[name]) return map[name];
  return name.toLowerCase().replace(/\s+/g, "");
}

function FilterControls({ facets, role }: Props) {
  const { current, update } = useSearchParamsUpdater();
  const showDeactivatedToggle = can(role, "product:deactivate");

  return (
    <>
      <MultiFilter
        label="CATEGORY"
        options={facets.categories}
        selected={current.categories}
        onChange={(v) => update({ categories: v })}
      />
      <MultiFilter
        label="SEASON"
        options={facets.seasons}
        selected={current.seasons}
        onChange={(v) => update({ seasons: v })}
      />
      <MultiFilter
        label="SAVANNA COLOR"
        options={facets.colors}
        selected={current.colors}
        onChange={(v) => update({ colors: v })}
        renderValue={(v) => <ColorSwatch value={v} />}
      />
      <MultiFilter
        label="SIZES"
        options={facets.sizes}
        selected={current.sizes}
        onChange={(v) => update({ sizes: v })}
        searchable={false}
      />
      <StockFilter
        stockStatus={current.stockStatus}
        shops={current.shops}
        onStockChange={(v) => update({ stockStatus: v })}
        onShopsChange={(v) => update({ shops: v })}
      />
      {showDeactivatedToggle && (
        <div className="ml-1 flex items-center gap-2 rounded-md border px-2.5 py-1">
          <Switch
            id="deactivated-toggle"
            checked={current.includeDeactivated}
            onCheckedChange={(checked) =>
              update({ includeDeactivated: !!checked })
            }
          />
          <Label
            htmlFor="deactivated-toggle"
            className="cursor-pointer text-xs font-normal text-muted-foreground"
          >
            Show deactivated
          </Label>
        </div>
      )}
    </>
  );
}

export function FilterBar({ facets, role }: Props) {
  const { current, update } = useSearchParamsUpdater();
  const [open, setOpen] = useState(false);

  function clearAll() {
    update({
      q: "",
      categories: [],
      seasons: [],
      colors: [],
      sizes: [],
      stockStatus: "any",
      shops: [...SHOP_KEYS],
      includeDeactivated: false,
    });
  }

  const anyFilter = hasAnyFilter(current) || current.includeDeactivated;
  const activeCount = countActiveFilters(current);

  return (
    <>
      {/* Desktop: inline filter chips */}
      <div className="hidden md:flex flex-wrap items-center gap-2">
        <FilterControls facets={facets} role={role} />
        {anyFilter && (
          <Button
            variant="ghost"
            size="sm"
            className="text-xs text-muted-foreground"
            onClick={clearAll}
          >
            Clear all
          </Button>
        )}
      </div>

      {/* Mobile: a single Filters button that opens a sheet */}
      <div className="flex md:hidden items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => setOpen(true)}
          className="gap-2"
        >
          <SlidersHorizontal className="h-4 w-4" />
          Filters
          {activeCount > 0 && (
            <span className="inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-medium text-primary-foreground">
              {activeCount}
            </span>
          )}
        </Button>
        {anyFilter && (
          <Button
            variant="ghost"
            size="sm"
            className="text-xs text-muted-foreground"
            onClick={clearAll}
          >
            Clear
          </Button>
        )}

        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent side="right" className="w-full sm:max-w-md p-0">
            <SheetHeader>
              <SheetTitle>Filters</SheetTitle>
              <SheetDescription>
                Narrow down the inventory list.
              </SheetDescription>
            </SheetHeader>
            <div className="flex-1 overflow-y-auto px-6 py-4">
              <div className="flex flex-wrap gap-2">
                <FilterControls facets={facets} role={role} />
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 border-t bg-muted/20 px-6 py-3">
              <Button
                variant="ghost"
                size="sm"
                onClick={clearAll}
                disabled={!anyFilter}
              >
                Clear all
              </Button>
              <Button size="sm" onClick={() => setOpen(false)}>
                Done
              </Button>
            </div>
          </SheetContent>
        </Sheet>
      </div>
    </>
  );
}
