"use client";

import { useMemo, useState } from "react";
import { CalendarDays, ChevronDown, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { SALE_STOCK_SOURCES, type SaleStockSource } from "@/lib/db/schema";
import {
  SALE_DATE_PRESETS,
  SALE_DATE_PRESET_LABELS,
  SOURCE_LABELS,
  type SaleDatePreset,
} from "@/lib/sales/constants";
import type { SaleStaffOption } from "@/lib/sales/queries";
import { useSalesParams } from "./use-sales-params";

interface Props {
  staffOptions: SaleStaffOption[];
}

export function SalesFilters({ staffOptions }: Props) {
  const { current, update } = useSalesParams();

  return (
    <div className="flex flex-wrap items-center gap-2">
      <SourceFilter
        selected={current.sources}
        onChange={(v) => update({ sources: v })}
      />
      {staffOptions.length > 0 && (
        <StaffFilter
          options={staffOptions}
          selected={current.staff}
          onChange={(v) => update({ staff: v })}
        />
      )}
      <DateRangeFilter
        range={current.range}
        from={current.from}
        to={current.to}
        onPreset={(range) => update({ range, from: null, to: null })}
        onCustom={(from, to) => update({ range: "custom", from, to })}
      />
      <div className="ml-1 flex items-center gap-2 rounded-md border px-2.5 py-1">
        <Switch
          id="show-voided"
          checked={current.showVoided}
          onCheckedChange={(checked) => update({ showVoided: !!checked })}
        />
        <Label
          htmlFor="show-voided"
          className="cursor-pointer text-xs font-normal text-muted-foreground"
        >
          Show voided
        </Label>
      </div>
    </div>
  );
}

function SourceFilter({
  selected,
  onChange,
}: {
  selected: SaleStockSource[];
  onChange: (v: SaleStockSource[]) => void;
}) {
  function toggle(s: SaleStockSource) {
    onChange(selected.includes(s) ? selected.filter((x) => x !== s) : [...selected, s]);
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={cn("gap-2 font-normal", selected.length > 0 && "border-primary/50")}
        >
          <span className="text-muted-foreground">Stock source</span>
          {selected.length > 0 && (
            <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold leading-none text-primary-foreground">
              {selected.length}
            </span>
          )}
          <ChevronDown className="h-3.5 w-3.5 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-44">
        {SALE_STOCK_SOURCES.map((s) => (
          <DropdownMenuCheckboxItem
            key={s}
            checked={selected.includes(s)}
            onSelect={(e) => {
              e.preventDefault();
              toggle(s);
            }}
          >
            {SOURCE_LABELS[s]}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function StaffFilter({
  options,
  selected,
  onChange,
}: {
  options: SaleStaffOption[];
  selected: string[];
  onChange: (v: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const filtered = useMemo(() => {
    if (!filter.trim()) return options;
    const f = filter.toLowerCase();
    return options.filter(
      (o) => o.name.toLowerCase().includes(f) || o.email.toLowerCase().includes(f),
    );
  }, [options, filter]);

  function toggle(id: string) {
    onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={cn("gap-2 font-normal", selected.length > 0 && "border-primary/50")}
        >
          <span className="text-muted-foreground">Staff</span>
          {selected.length > 0 && (
            <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold leading-none text-primary-foreground">
              {selected.length}
            </span>
          )}
          <ChevronDown className="h-3.5 w-3.5 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-0" align="start">
        <div className="border-b p-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search staff..."
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className="h-8 pl-7 text-sm"
            />
          </div>
        </div>
        <div className="max-h-64 overflow-y-auto py-1">
          {filtered.length === 0 ? (
            <div className="px-3 py-6 text-center text-sm text-muted-foreground">
              No matches
            </div>
          ) : (
            filtered.map((o) => (
              <button
                key={o.id}
                type="button"
                onClick={() => toggle(o.id)}
                className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-sm hover:bg-accent"
              >
                <Checkbox checked={selected.includes(o.id)} tabIndex={-1} aria-hidden />
                <span className="min-w-0 truncate">{o.name}</span>
              </button>
            ))
          )}
        </div>
        {selected.length > 0 && (
          <div className="border-t p-2">
            <Button
              variant="ghost"
              size="sm"
              className="w-full text-xs"
              onClick={() => onChange([])}
            >
              Clear {selected.length}
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

function DateRangeFilter({
  range,
  from,
  to,
  onPreset,
  onCustom,
}: {
  range: SaleDatePreset | null;
  from: string | null;
  to: string | null;
  onPreset: (range: SaleDatePreset | null) => void;
  onCustom: (from: string | null, to: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const active = range !== null || from !== null || to !== null;
  const label =
    range && range !== "custom"
      ? SALE_DATE_PRESET_LABELS[range]
      : from || to
        ? "Custom"
        : "Any time";

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={cn("gap-2 font-normal", active && "border-primary/50")}
        >
          <CalendarDays className="h-3.5 w-3.5 text-muted-foreground" />
          <span className={active ? "text-foreground" : "text-muted-foreground"}>{label}</span>
          <ChevronDown className="h-3.5 w-3.5 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuItem
          onSelect={() => onPreset(null)}
          className={cn(!active && "bg-accent/60 font-medium")}
        >
          Any time
        </DropdownMenuItem>
        {SALE_DATE_PRESETS.filter((r) => r !== "custom").map((r) => (
          <DropdownMenuItem
            key={r}
            onSelect={() => onPreset(r)}
            className={cn(range === r && "bg-accent/60 font-medium")}
          >
            {SALE_DATE_PRESET_LABELS[r]}
          </DropdownMenuItem>
        ))}
        <div className="border-t px-2 py-2">
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Custom
          </div>
          <div className="flex flex-col gap-1.5">
            <Input
              type="date"
              value={from ?? ""}
              max={to ?? undefined}
              onChange={(e) => onCustom(e.target.value || null, to)}
              className="h-8 text-sm"
              aria-label="From date"
            />
            <Input
              type="date"
              value={to ?? ""}
              min={from ?? undefined}
              onChange={(e) => onCustom(from, e.target.value || null)}
              className="h-8 text-sm"
              aria-label="To date"
            />
          </div>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
