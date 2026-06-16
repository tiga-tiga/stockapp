"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { cancelImport, executeImport } from "../../../actions";

interface Props {
  importId: string;
  /** When true, the Confirm button is disabled. */
  hasNothingToDo: boolean;
  /** When true, the stock-zero warning fired — highlight the checkbox. */
  highlightPreserveStock?: boolean;
}

export function ConfirmBar({
  importId,
  hasNothingToDo,
  highlightPreserveStock,
}: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  // Default ON when the stock-zero warning fired; OFF otherwise.
  const [preserveStock, setPreserveStock] = useState(!!highlightPreserveStock);

  function onCancel() {
    startTransition(async () => {
      const res = await cancelImport({ id: importId });
      if (res.ok) {
        toast.success("Import cancelled.");
        router.push("/inventory/import");
      } else {
        toast.error(res.message);
      }
    });
  }

  function onConfirm() {
    startTransition(async () => {
      const res = await executeImport({ id: importId, preserveStock });
      if (res.ok) {
        toast.success(
          `Imported. ${res.data.created} created, ${res.data.updated} updated, ${res.data.deactivated} deactivated.` +
            (preserveStock ? " Existing stock preserved." : ""),
        );
        router.push("/inventory");
      } else {
        toast.error(res.message);
      }
    });
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <label
        className={cn(
          "flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-sm",
          highlightPreserveStock && "border-amber-400 bg-amber-50/70",
          isPending && "pointer-events-none opacity-60",
        )}
      >
        <Checkbox
          checked={preserveStock}
          onCheckedChange={(c) => setPreserveStock(c === true)}
          disabled={isPending}
        />
        <span className="font-medium">Preserve existing stock values</span>
        <span className="text-xs text-muted-foreground">
          (empty cells leave stock untouched)
        </span>
      </label>
      <div className="flex items-center gap-2">
        <Button variant="outline" onClick={onCancel} disabled={isPending}>
          <X className="h-4 w-4" />
          Cancel
        </Button>
        <Button onClick={onConfirm} disabled={isPending || hasNothingToDo}>
          {isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <CheckCircle2 className="h-4 w-4" />
          )}
          Confirm import
        </Button>
      </div>
    </div>
  );
}
