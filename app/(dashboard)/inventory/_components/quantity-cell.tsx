"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { StockBadge } from "./stock-badge";
import {
  updateProductQuantity,
  updateProductSold,
  type ActionResult,
} from "../actions";

type CellField = "stockMainshop" | "stockWebsite" | "stockRetailer" | "sold";

const FIELD_LABEL: Record<CellField, string> = {
  stockMainshop: "In House",
  stockWebsite: "Website",
  stockRetailer: "GL",
  sold: "Sold",
};

interface Props {
  productId: string;
  field: CellField;
  initialValue: number;
  initialVersion: number;
  /** If false, render the badge but don't allow editing. */
  editable: boolean;
  /**
   * SOLD renders as a plain number (no green/amber/red stock pill). Stock
   * cells keep the StockBadge.
   */
  variant?: "stock" | "plain";
}

export function QuantityCell({
  productId,
  field,
  initialValue,
  initialVersion,
  editable,
  variant = "stock",
}: Props) {
  const router = useRouter();
  const [value, setValue] = useState(initialValue);
  const [version, setVersion] = useState(initialVersion);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(initialValue));
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);

  // Adopt fresh props only when the parent actually re-renders with new data
  // (e.g. router.refresh() after STALE_VERSION, or after a bulk update).
  // Crucially, do NOT depend on editing/isPending — that caused the trailing
  // edge of every successful save to snap value/version back to stale props
  // (the action doesn't revalidate, so props haven't changed).
  useEffect(() => {
    setValue(initialValue);
    setVersion(initialVersion);
  }, [initialValue, initialVersion]);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const renderValue = (v: number) =>
    variant === "plain" ? (
      <span className="tabular-nums">{v}</span>
    ) : (
      <StockBadge value={v} />
    );

  if (!editable) {
    return renderValue(value);
  }

  function commit() {
    setError(null);
    const parsed = Number.parseInt(draft, 10);
    if (!Number.isFinite(parsed) || String(parsed) !== draft.trim() || parsed < 0) {
      setError("Enter a non-negative whole number.");
      return;
    }
    if (parsed === value) {
      setEditing(false);
      return;
    }

    // Optimistic update.
    const prevValue = value;
    const prevVersion = version;
    setValue(parsed);
    setEditing(false);

    startTransition(async () => {
      const res: ActionResult<{ newVersion: number }> =
        field === "sold"
          ? await updateProductSold({ id: productId, newValue: parsed, version: prevVersion })
          : await updateProductQuantity({
              id: productId,
              field,
              newValue: parsed,
              version: prevVersion,
            });

      if (res.ok) {
        setVersion(res.data.newVersion);
        return;
      }

      // Revert optimistic state and toast.
      setValue(prevValue);
      if (res.code === "STALE_VERSION") {
        toast.error("Someone else edited this. Refreshing…");
        router.refresh();
      } else if (res.code === "FORBIDDEN") {
        toast.error("You don't have permission to change this.");
      } else if (res.code === "VALIDATION_FAILED") {
        const fe = res.fieldErrors;
        toast.error(fe?.newValue ?? res.message);
      } else {
        toast.error(res.message);
      }
    });
  }

  function cancel() {
    setDraft(String(value));
    setError(null);
    setEditing(false);
  }

  if (editing) {
    return (
      <div className="flex items-center justify-end gap-1">
        <input
          ref={inputRef}
          type="text"
          inputMode="numeric"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            } else if (e.key === "Escape") {
              e.preventDefault();
              cancel();
            }
          }}
          onBlur={commit}
          className={cn(
            "h-11 w-20 rounded border bg-background px-1.5 text-right text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-ring md:h-7 md:w-16",
            error && "border-destructive focus:ring-destructive",
          )}
          aria-label={`${FIELD_LABEL[field]} ${field === "sold" ? "count" : "stock"}`}
          aria-invalid={!!error}
        />
        {error && <span className="sr-only">{error}</span>}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => {
        setDraft(String(value));
        setEditing(true);
      }}
      className="group inline-flex items-center justify-end gap-1.5 rounded px-1 py-0.5 hover:bg-accent"
      title="Click to edit"
    >
      {renderValue(value)}
      {isPending && (
        <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" aria-hidden />
      )}
    </button>
  );
}
