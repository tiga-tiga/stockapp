"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import type { Product } from "@/lib/db/schema";
import { deactivateProduct } from "../actions";

interface Props {
  open: boolean;
  product: Product;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}

export function DeactivateDialog({ open, product, onOpenChange, onSuccess }: Props) {
  const [reason, setReason] = useState("");
  const [isPending, startTransition] = useTransition();

  function confirm() {
    startTransition(async () => {
      const res = await deactivateProduct({
        id: product.id,
        version: product.version,
        reason: reason.trim() || undefined,
      });
      if (res.ok) {
        toast.success("Product deactivated.");
        setReason("");
        onSuccess();
      } else {
        toast.error(res.message);
      }
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setReason("");
        onOpenChange(o);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Deactivate product?</DialogTitle>
          <DialogDescription>
            <strong>{product.productName}</strong> ({product.size}) will be hidden from
            the inventory. You can reactivate it later. The audit trail is preserved.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <Label htmlFor="deactivate-reason" className="text-xs">
            Reason (optional)
          </Label>
          <Textarea
            id="deactivate-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. discontinued, vendor issue"
            rows={2}
            maxLength={500}
            disabled={isPending}
          />
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={confirm} disabled={isPending}>
            {isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Deactivate
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
