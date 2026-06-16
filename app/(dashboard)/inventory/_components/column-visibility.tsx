"use client";

import { Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ALL_COLUMNS, type ColumnId } from "@/lib/products/constants";

interface Props {
  visible: ColumnId[];
  onChange: (ids: ColumnId[]) => void;
}

export function ColumnVisibility({ visible, onChange }: Props) {
  const visibleSet = new Set(visible);

  function toggle(id: ColumnId) {
    if (visibleSet.has(id)) {
      // Always keep at least one column.
      if (visible.length <= 1) return;
      onChange(visible.filter((v) => v !== id));
    } else {
      // Preserve canonical column order regardless of click order.
      onChange(ALL_COLUMNS.filter((c) => visibleSet.has(c.id) || c.id === id).map((c) => c.id));
    }
  }

  function reset() {
    onChange(ALL_COLUMNS.map((c) => c.id));
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" aria-label="Show/hide columns">
          <Settings2 className="h-4 w-4" />
          Columns
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Columns
        </DropdownMenuLabel>
        {ALL_COLUMNS.map((c) => (
          <DropdownMenuCheckboxItem
            key={c.id}
            checked={visibleSet.has(c.id)}
            onSelect={(e) => {
              e.preventDefault();
              toggle(c.id);
            }}
          >
            {c.label}
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        <button
          type="button"
          onClick={reset}
          className="w-full px-2 py-1.5 text-left text-xs text-muted-foreground hover:bg-accent"
        >
          Reset to default
        </button>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
