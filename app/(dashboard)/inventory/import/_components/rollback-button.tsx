"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { rollbackImport } from "../actions";
import { fetchRollbackPlan } from "./fetch-rollback-plan";

interface Props {
  importId: string;
  filename: string;
}

interface PlanPreview {
  filename: string;
  importCompletedAt: string;
  restoreCount: number;
  productsToDeactivateCount: number;
  productsToReactivateCount: number;
  productsWithManualEdits: number;
  totalManualEditsSkipped: number;
}

export function RollbackButton({ importId, filename }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [plan, setPlan] = useState<PlanPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (!open) {
      setPlan(null);
      return;
    }
    setLoading(true);
    fetchRollbackPlan(importId)
      .then((res) => {
        if (res.ok) setPlan(res.plan);
        else toast.error(res.message);
      })
      .finally(() => setLoading(false));
  }, [open, importId]);

  function confirm() {
    startTransition(async () => {
      const res = await rollbackImport({ id: importId });
      if (res.ok) {
        toast.success(
          `Rolled back ${res.data.productsRestored} products` +
            (res.data.fieldsSkipped > 0
              ? `. ${res.data.fieldsSkipped} fields preserved due to manual edits.`
              : "."),
        );
        setOpen(false);
        router.refresh();
      } else {
        toast.error(res.message);
      }
    });
  }

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className="gap-1.5 text-xs"
        onClick={() => setOpen(true)}
      >
        <Undo2 className="h-3.5 w-3.5" />
        Rollback
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Roll back import?</DialogTitle>
            <DialogDescription>
              You&apos;re about to roll back <strong>{filename}</strong>. Fields
              manually edited since the import will stay as-is.
            </DialogDescription>
          </DialogHeader>

          {loading && (
            <div className="flex justify-center py-6 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          )}

          {plan && (
            <ul className="space-y-1.5 rounded-md border bg-muted/30 p-3 text-sm">
              <li>
                <span className="font-medium">{plan.restoreCount.toLocaleString()}</span>{" "}
                products will be restored to their pre-import state.
              </li>
              {plan.productsToReactivateCount > 0 && (
                <li>
                  <span className="font-medium">
                    {plan.productsToReactivateCount.toLocaleString()}
                  </span>{" "}
                  products that the import deactivated will be reactivated.
                </li>
              )}
              {plan.productsToDeactivateCount > 0 && (
                <li>
                  <span className="font-medium">
                    {plan.productsToDeactivateCount.toLocaleString()}
                  </span>{" "}
                  products created by this import will be deactivated.
                </li>
              )}
              {plan.productsWithManualEdits > 0 && (
                <li className="text-muted-foreground">
                  {plan.productsWithManualEdits.toLocaleString()} products had
                  manual edits since this import —{" "}
                  {plan.totalManualEditsSkipped.toLocaleString()} fields will be
                  preserved.
                </li>
              )}
            </ul>
          )}

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={isPending}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={confirm}
              disabled={isPending || loading || !plan}
            >
              {isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Confirm rollback
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
