"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  PAGE_SIZE_OPTIONS,
  type PageSize,
  isPageSize,
} from "@/lib/products/constants";
import { useSearchParamsUpdater } from "./use-search-params-updater";
import { cn } from "@/lib/utils";

interface Props {
  total: number;
}

/** Build a compact page list with ellipses, e.g. [1, 2, 3, …, 96]. */
function pageList(current: number, totalPages: number): (number | "…")[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages: (number | "…")[] = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(totalPages - 1, current + 1);
  if (left > 2) pages.push("…");
  for (let i = left; i <= right; i++) pages.push(i);
  if (right < totalPages - 1) pages.push("…");
  pages.push(totalPages);
  return pages;
}

export function InventoryPagination({ total }: Props) {
  const { current, update } = useSearchParamsUpdater();
  const totalPages = Math.max(1, Math.ceil(total / current.pageSize));
  const page = Math.min(current.page, totalPages);

  function go(p: number) {
    if (p < 1 || p > totalPages || p === page) return;
    update({ page: p }, { keepPage: true });
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-sm">
      <div className="text-muted-foreground">
        Page {page} of {totalPages}
      </div>

      <div className="flex flex-wrap items-center gap-1">
        <Button
          variant="outline"
          size="icon"
          className="h-8 w-8"
          onClick={() => go(page - 1)}
          disabled={page <= 1}
          aria-label="Previous page"
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        {pageList(page, totalPages).map((p, i) =>
          p === "…" ? (
            <span
              key={`e-${i}`}
              className="px-2 text-muted-foreground"
              aria-hidden
            >
              …
            </span>
          ) : (
            <Button
              key={p}
              variant={p === page ? "default" : "outline"}
              size="sm"
              className={cn("h-8 min-w-[2rem] px-2.5", p === page && "pointer-events-none")}
              onClick={() => go(p)}
              aria-current={p === page ? "page" : undefined}
            >
              {p}
            </Button>
          ),
        )}
        <Button
          variant="outline"
          size="icon"
          className="h-8 w-8"
          onClick={() => go(page + 1)}
          disabled={page >= totalPages}
          aria-label="Next page"
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>

      <div className="flex items-center gap-2 text-muted-foreground">
        <span>Rows per page</span>
        <Select
          value={String(current.pageSize)}
          onValueChange={(v) => {
            const n = Number.parseInt(v, 10);
            if (isPageSize(n)) update({ pageSize: n as PageSize });
          }}
        >
          <SelectTrigger className="h-8 w-[80px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PAGE_SIZE_OPTIONS.map((opt) => (
              <SelectItem key={opt} value={String(opt)}>
                {opt}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
