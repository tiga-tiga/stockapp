"use client";

import * as React from "react";
import { Check, ChevronDown, Plus } from "lucide-react";
import { Command as CommandPrimitive } from "cmdk";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export interface ComboboxOption {
  value: string;
  label?: string;
}

interface ComboboxProps {
  options: ComboboxOption[];
  value: string | null;
  onChange: (value: string | null) => void;
  placeholder?: string;
  /** Allow users to type and use a brand-new value. */
  allowCreate?: boolean;
  disabled?: boolean;
  /** Element id of an associated label, for a11y. */
  id?: string;
}

/**
 * Searchable combobox built on cmdk. When `allowCreate` is true, an
 * unmatched query becomes a "Use 'x'" creation option.
 */
export function Combobox({
  options,
  value,
  onChange,
  placeholder = "Select...",
  allowCreate = false,
  disabled,
  id,
}: ComboboxProps) {
  const [open, setOpen] = React.useState(false);
  const [search, setSearch] = React.useState("");

  const matched = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) =>
      (o.label ?? o.value).toLowerCase().includes(q),
    );
  }, [options, search]);

  const exactMatch = React.useMemo(
    () => options.some((o) => o.value.toLowerCase() === search.trim().toLowerCase()),
    [options, search],
  );

  const showCreate = allowCreate && !!search.trim() && !exactMatch;

  function select(next: string | null) {
    onChange(next);
    setOpen(false);
    setSearch("");
  }

  const display =
    value
      ? options.find((o) => o.value === value)?.label ?? value
      : placeholder;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className={cn(
            "flex h-10 w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
            !value && "text-muted-foreground",
          )}
        >
          <span className="truncate">{display}</span>
          <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
        <CommandPrimitive
          shouldFilter={false}
          className="flex w-full flex-col overflow-hidden rounded-md bg-popover text-popover-foreground"
        >
          <div className="flex items-center border-b px-3">
            <CommandPrimitive.Input
              value={search}
              onValueChange={setSearch}
              placeholder="Search or type..."
              className="flex h-9 w-full bg-transparent py-2 text-sm outline-none placeholder:text-muted-foreground"
            />
          </div>
          <CommandPrimitive.List className="max-h-64 overflow-y-auto p-1">
            {matched.length === 0 && !showCreate && (
              <div className="px-3 py-6 text-center text-sm text-muted-foreground">
                No options
              </div>
            )}
            {matched.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <CommandPrimitive.Item
                  key={opt.value}
                  value={opt.value}
                  onSelect={() => select(opt.value)}
                  className={cn(
                    "relative flex cursor-default select-none items-center rounded-sm py-1.5 pl-8 pr-2 text-sm outline-none data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground aria-selected:bg-accent",
                  )}
                >
                  {isSelected && (
                    <Check className="absolute left-2 h-4 w-4" aria-hidden />
                  )}
                  <span className="truncate">{opt.label ?? opt.value}</span>
                </CommandPrimitive.Item>
              );
            })}
            {showCreate && (
              <CommandPrimitive.Item
                key="__create__"
                value={`__create__${search}`}
                onSelect={() => select(search.trim())}
                className="relative flex cursor-default select-none items-center gap-2 rounded-sm py-1.5 px-2 text-sm outline-none data-[selected=true]:bg-accent"
              >
                <Plus className="h-3.5 w-3.5" />
                Use &quot;{search.trim()}&quot;
              </CommandPrimitive.Item>
            )}
            {value !== null && (
              <CommandPrimitive.Item
                value="__clear__"
                onSelect={() => select(null)}
                className="mt-1 border-t border-border/60 px-2 py-1.5 text-xs text-muted-foreground hover:bg-accent"
              >
                Clear selection
              </CommandPrimitive.Item>
            )}
          </CommandPrimitive.List>
        </CommandPrimitive>
      </PopoverContent>
    </Popover>
  );
}
