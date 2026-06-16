"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SOURCE_LABELS } from "@/lib/sales/constants";
import type { SaleRow } from "@/lib/sales/queries";
import { voidSale } from "../actions";

const aedFormatter = new Intl.NumberFormat("en-AE", {
  style: "currency",
  currency: "AED",
  minimumFractionDigits: 2,
});

interface Props {
  sale: SaleRow | null;
  onOpenChange: (open: boolean) => void;
}

export function VoidDialog({ sale, onOpenChange }: Props) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [isPending, startTransition] = useTransition();

  function confirm() {
    if (!sale) return;
    startTransition(async () => {
      const res = await voidSale({ saleId: sale.id, reason: reason.trim() || undefined });
      if (res.ok) {
        toast.success("Sale voided. Stock restored.");
        setReason("");
        onOpenChange(false);
        router.refresh();
      } else {
        toast.error(res.message);
        if (res.code === "ALREADY_VOIDED") {
          onOpenChange(false);
          router.refresh();
        }
      }
    });
  }

  return (
    <Dialog
      open={sale !== null}
      onOpenChange={(o) => {
        if (!o) setReason("");
        onOpenChange(o);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Void this sale?</DialogTitle>
          <DialogDescription>
            {sale
              ? `${[sale.productName, sale.size, sale.color].filter(Boolean).join(" / ")}${
                  sale.customerName ? `, sold to ${sale.customerName}` : ""
                }`
              : ""}
          </DialogDescription>
        </DialogHeader>

        {sale && (
          <div className="space-y-3">
            <div className="rounded-md border bg-muted/30 px-3 py-2 text-sm">
              Quantity {sale.quantity}, total{" "}
              <span className="font-medium">{aedFormatter.format(Number(sale.totalAmount))}</span>
              , from <span className="font-medium">{SOURCE_LABELS[sale.stockSource]}</span>
            </div>
            <ul className="space-y-1 text-xs text-muted-foreground">
              <li>• Marks the sale as VOIDED (record kept for history)</li>
              <li>• Adds {sale.quantity} back to {SOURCE_LABELS[sale.stockSource]} stock</li>
              <li>• Subtracts {sale.quantity} from SOLD count</li>
            </ul>
            <div className="space-y-1.5">
              <Label htmlFor="void-reason" className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Reason for voiding (optional)
              </Label>
              <Textarea
                id="void-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={500}
                rows={2}
                disabled={isPending}
              />
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={confirm} disabled={isPending}>
            {isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Void sale
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
