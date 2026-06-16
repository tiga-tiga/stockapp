"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { bulkUpdateQuantities } from "../actions";

interface Props {
  selectedIds: string[];
  onClear: () => void;
}

type ShopField = "stockMainshop" | "stockWebsite" | "stockRetailer";
type Mode = "set" | "delta";

export function BulkActionBar({ selectedIds, onClear }: Props) {
  const router = useRouter();
  const [field, setField] = useState<ShopField>("stockMainshop");
  const [mode, setMode] = useState<Mode>("set");
  const [value, setValue] = useState("");
  const [isPending, startTransition] = useTransition();

  if (selectedIds.length < 2) return null;

  const tooLarge = selectedIds.length > 500;

  function apply() {
    const parsed = Number.parseInt(value, 10);
    if (!Number.isFinite(parsed) || String(parsed) !== value.trim()) {
      toast.error("Enter a whole number.");
      return;
    }
    if (mode === "set" && parsed < 0) {
      toast.error("Set value cannot be negative.");
      return;
    }

    startTransition(async () => {
      const res = await bulkUpdateQuantities({
        ids: selectedIds,
        field,
        mode,
        value: parsed,
      });
      if (res.ok) {
        toast.success(
          `Updated ${res.data.affected} product${res.data.affected === 1 ? "" : "s"}` +
            (res.data.skipped > 0 ? ` (${res.data.skipped} unchanged).` : "."),
        );
        setValue("");
        onClear();
        router.refresh();
      } else if (res.code === "BULK_TOO_LARGE") {
        toast.error("Select 500 or fewer rows.");
      } else {
        toast.error(res.message);
      }
    });
  }

  return (
    <div
      role="region"
      aria-label="Bulk actions"
      className="pointer-events-auto fixed inset-x-0 bottom-4 z-30 mx-auto flex w-fit max-w-[95vw] items-center gap-3 rounded-lg border bg-card px-4 py-3 shadow-xl"
    >
      <span className="text-sm font-medium tabular-nums">
        {selectedIds.length} selected
      </span>
      <div className="h-5 w-px bg-border" aria-hidden />

      <Select value={field} onValueChange={(v) => setField(v as ShopField)} disabled={isPending}>
        <SelectTrigger className="h-9 w-40">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="stockMainshop">In House</SelectItem>
          <SelectItem value="stockWebsite">Website</SelectItem>
          <SelectItem value="stockRetailer">GL</SelectItem>
        </SelectContent>
      </Select>

      <Select value={mode} onValueChange={(v) => setMode(v as Mode)} disabled={isPending}>
        <SelectTrigger className="h-9 w-28">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="set">Set to</SelectItem>
          <SelectItem value="delta">Adjust by</SelectItem>
        </SelectContent>
      </Select>

      <Input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        type="text"
        inputMode="numeric"
        placeholder={mode === "delta" ? "e.g. +5 or -2" : "0"}
        className="h-9 w-24 text-right tabular-nums"
        disabled={isPending}
      />

      <Button onClick={apply} disabled={isPending || tooLarge || !value}>
        {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        Apply
      </Button>

      {tooLarge && (
        <span className="text-xs text-destructive">Max 500 — reduce selection.</span>
      )}

      <button
        type="button"
        onClick={onClear}
        className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
        aria-label="Clear selection"
        disabled={isPending}
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
