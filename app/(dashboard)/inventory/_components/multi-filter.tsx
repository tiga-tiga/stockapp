"use client";

import { useMemo, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { Facet } from "@/lib/products/queries";

interface MultiFilterProps {
  label: string;
  options: Facet[];
  selected: string[];
  onChange: (next: string[]) => void;
  /** Set false to disable client-side search input (e.g. when list is short). */
  searchable?: boolean;
  /** Optional preformatter to render each value (e.g. show color swatch). */
  renderValue?: (value: string) => React.ReactNode;
}

export function MultiFilter({
  label,
  options,
  selected,
  onChange,
  searchable = true,
  renderValue,
}: MultiFilterProps) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");

  const filtered = useMemo(() => {
    if (!filter.trim()) return options;
    const f = filter.toLowerCase();
    return options.filter((o) => o.value.toLowerCase().includes(f));
  }, [options, filter]);

  const count = selected.length;

  function toggle(value: string) {
    if (selected.includes(value)) {
      onChange(selected.filter((v) => v !== value));
    } else {
      onChange([...selected, value]);
    }
  }

  function clear() {
    onChange([]);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={cn("gap-2 font-normal", count > 0 && "border-primary/50")}
        >
          <span className="text-muted-foreground">{label}</span>
          {count > 0 ? (
            <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold leading-none text-primary-foreground">
              {count}
            </span>
          ) : null}
          <ChevronDown className="h-3.5 w-3.5 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-0" align="start">
        {searchable && (
          <div className="border-b p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder={`Search ${label.toLowerCase()}...`}
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                className="h-8 pl-7 text-sm"
              />
            </div>
          </div>
        )}
        <div className="max-h-64 overflow-y-auto py-1">
          {filtered.length === 0 ? (
            <div className="px-3 py-6 text-center text-sm text-muted-foreground">
              No matches
            </div>
          ) : (
            filtered.map((opt) => {
              const isChecked = selected.includes(opt.value);
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => toggle(opt.value)}
                  className="flex w-full items-center justify-between gap-2 px-2 py-1.5 text-left text-sm hover:bg-accent"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Checkbox checked={isChecked} tabIndex={-1} aria-hidden />
                    <span className="truncate">
                      {renderValue ? renderValue(opt.value) : opt.value}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {opt.count.toLocaleString()}
                  </span>
                </button>
              );
            })
          )}
        </div>
        {count > 0 && (
          <div className="border-t p-2">
            <Button
              variant="ghost"
              size="sm"
              className="w-full text-xs"
              onClick={clear}
            >
              Clear {count}
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
