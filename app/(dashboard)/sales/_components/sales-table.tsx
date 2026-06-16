"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, ChevronsUpDown, Inbox, Ban } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { UserRole } from "@/lib/db/schema";
import { can } from "@/lib/auth/permissions";
import { SOURCE_LABELS, type SaleSortableColumn } from "@/lib/sales/constants";
import type { SaleRow } from "@/lib/sales/queries";
import { useSalesParams } from "./use-sales-params";
import { VoidDialog } from "./void-dialog";

interface Props {
  rows: SaleRow[];
  role: UserRole;
}

const aedFormatter = new Intl.NumberFormat("en-AE", {
  style: "currency",
  currency: "AED",
  minimumFractionDigits: 2,
});

const dateTimeFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const sourceTone: Record<string, "default" | "secondary" | "outline"> = {
  mainshop: "default",
  website: "secondary",
  retailer: "outline",
};

export function SalesTable({ rows, role }: Props) {
  const { current, update, isPending } = useSalesParams();
  const canVoid = can(role, "sale:void");
  const [voiding, setVoiding] = useState<SaleRow | null>(null);

  function toggleSort(col: SaleSortableColumn) {
    if (current.sortBy === col) {
      update({ sortDir: current.sortDir === "asc" ? "desc" : "asc" }, { keepPage: true });
    } else {
      update({ sortBy: col, sortDir: "desc" }, { keepPage: true });
    }
  }

  function SortHeader({ col, label, align = "left" }: { col: SaleSortableColumn; label: string; align?: "left" | "right" }) {
    const activeSort = current.sortBy === col;
    const Icon = !activeSort ? ChevronsUpDown : current.sortDir === "asc" ? ArrowUp : ArrowDown;
    return (
      <button
        type="button"
        onClick={() => toggleSort(col)}
        className={cn(
          "inline-flex items-center gap-1 hover:text-foreground",
          align === "right" && "flex-row-reverse",
          activeSort ? "text-foreground" : "text-muted-foreground",
        )}
      >
        {label}
        <Icon className="h-3 w-3" />
      </button>
    );
  }

  const colCount = 7 + (canVoid ? 1 : 0);

  return (
    <>
      <div
        className={cn(
          "relative overflow-auto rounded-md border bg-card max-h-[calc(100vh-320px)]",
          isPending && "opacity-60 transition-opacity",
        )}
      >
        <table className="w-full border-collapse text-sm">
          <thead className="sticky top-0 z-10 bg-muted/70 backdrop-blur">
            <tr className="border-b">
              <th className="h-10 px-3 text-left align-middle font-medium">
                <SortHeader col="soldAt" label="Date" />
              </th>
              <th className="h-10 px-3 text-left align-middle font-medium">Product</th>
              <th className="h-10 px-3 text-right align-middle font-medium">
                <SortHeader col="quantity" label="Qty" align="right" />
              </th>
              <th className="h-10 px-3 text-right align-middle font-medium">Unit price</th>
              <th className="h-10 px-3 text-right align-middle font-medium">
                <SortHeader col="totalAmount" label="Total" align="right" />
              </th>
              <th className="h-10 px-3 text-left align-middle font-medium">Source</th>
              <th className="h-10 px-3 text-left align-middle font-medium">Customer / Staff</th>
              {canVoid && <th className="h-10 px-3 text-right align-middle font-medium">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={colCount} className="py-16">
                  <div className="flex flex-col items-center gap-3 text-center">
                    <div className="rounded-full bg-muted p-3">
                      <Inbox className="h-6 w-6 text-muted-foreground" />
                    </div>
                    <p className="text-sm font-medium">No sales match</p>
                    <p className="text-xs text-muted-foreground">
                      Try adjusting your filters or date range.
                    </p>
                  </div>
                </td>
              </tr>
            ) : (
              rows.map((s) => (
                <tr
                  key={s.id}
                  className={cn(
                    "border-b last:border-b-0 hover:bg-muted/40",
                    s.isVoided && "bg-destructive/5 text-muted-foreground",
                  )}
                >
                  <td className="whitespace-nowrap px-3 py-2 align-middle tabular-nums">
                    {dateTimeFormatter.format(new Date(s.soldAt))}
                  </td>
                  <td className="px-3 py-2 align-middle">
                    <div className={cn("font-medium", s.isVoided && "line-through")}>
                      {[s.productName, s.size, s.color].filter(Boolean).join(" / ")}
                    </div>
                    {s.savannaBarcode && (
                      <div className="font-mono text-xs text-muted-foreground">
                        {s.savannaBarcode}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right align-middle tabular-nums">{s.quantity}</td>
                  <td className="px-3 py-2 text-right align-middle tabular-nums">
                    {aedFormatter.format(Number(s.unitPrice))}
                  </td>
                  <td className={cn("px-3 py-2 text-right align-middle tabular-nums font-medium", s.isVoided && "line-through")}>
                    {aedFormatter.format(Number(s.totalAmount))}
                  </td>
                  <td className="px-3 py-2 align-middle">
                    <Badge variant={sourceTone[s.stockSource] ?? "outline"}>
                      {SOURCE_LABELS[s.stockSource]}
                    </Badge>
                  </td>
                  <td className="px-3 py-2 align-middle">
                    <div>{s.customerName ?? <span className="text-muted-foreground/60">—</span>}</div>
                    <div className="text-xs text-muted-foreground">
                      {s.soldByName ?? "Unknown"}
                      {s.isVoided && (
                        <Badge variant="destructive" className="ml-2 text-[10px]">
                          Voided
                        </Badge>
                      )}
                    </div>
                  </td>
                  {canVoid && (
                    <td className="px-3 py-2 text-right align-middle">
                      {!s.isVoided && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 gap-1 text-destructive hover:bg-destructive/10 hover:text-destructive"
                          onClick={() => setVoiding(s)}
                        >
                          <Ban className="h-3.5 w-3.5" />
                          Void
                        </Button>
                      )}
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <VoidDialog sale={voiding} onOpenChange={(o) => !o && setVoiding(null)} />
    </>
  );
}
