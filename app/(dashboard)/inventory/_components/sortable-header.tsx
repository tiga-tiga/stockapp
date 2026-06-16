"use client";

import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import type { SortableColumn, SortDir } from "@/lib/products/constants";
import { useSearchParamsUpdater } from "./use-search-params-updater";

interface Props {
  column: SortableColumn;
  label: string;
  align?: "left" | "right";
}

/**
 * Server-driven sortable column header. Clicking cycles ASC → DESC → off.
 */
export function SortableHeader({ column, label, align = "left" }: Props) {
  const { current, update } = useSearchParamsUpdater();
  const isActive = current.sortBy === column;
  const dir: SortDir | null = isActive ? current.sortDir : null;

  function onClick() {
    if (!isActive) update({ sortBy: column, sortDir: "asc" });
    else if (dir === "asc") update({ sortBy: column, sortDir: "desc" });
    else update({ sortBy: null, sortDir: "asc" });
  }

  const Icon = !isActive ? ArrowUpDown : dir === "asc" ? ArrowUp : ArrowDown;

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-1.5 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground hover:text-foreground",
        align === "right" && "justify-end",
        isActive && "text-foreground",
      )}
    >
      <span>{label}</span>
      <Icon className={cn("h-3 w-3", !isActive && "opacity-40")} />
    </button>
  );
}
