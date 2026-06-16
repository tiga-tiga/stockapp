"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { Product } from "@/lib/db/schema";
import { SALE_STOCK_SOURCES, type SaleStockSource } from "@/lib/db/schema";
import { SHOP_LABELS } from "@/lib/products/constants";
import { recordSale } from "../../sales/actions";

interface Props {
  product: Product | null;
  onOpenChange: (open: boolean) => void;
}

const SOURCE_TO_FIELD: Record<SaleStockSource, "stockMainshop" | "stockWebsite" | "stockRetailer"> = {
  mainshop: "stockMainshop",
  website: "stockWebsite",
  retailer: "stockRetailer",
};

const aedFormatter = new Intl.NumberFormat("en-AE", {
  style: "currency",
  currency: "AED",
  minimumFractionDigits: 2,
});

function toLocalInputValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function SellModal({ product, onOpenChange }: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [source, setSource] = useState<SaleStockSource | null>(null);
  const [quantity, setQuantity] = useState("1");
  const [price, setPrice] = useState("");
  const [soldAt, setSoldAt] = useState("");
  const [customer, setCustomer] = useState("");
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const availability = useMemo(() => {
    if (!product) return { mainshop: 0, website: 0, retailer: 0 } as Record<SaleStockSource, number>;
    return {
      mainshop: product.stockMainshop,
      website: product.stockWebsite,
      retailer: product.stockRetailer,
    } as Record<SaleStockSource, number>;
  }, [product]);

  // Reset the form whenever a new product opens the modal.
  useEffect(() => {
    if (!product) return;
    const firstAvailable =
      SALE_STOCK_SOURCES.find((s) => availability[s] > 0) ?? null;
    setSource(firstAvailable);
    setQuantity("1");
    setPrice(product.price ?? "");
    setSoldAt(toLocalInputValue(new Date()));
    setCustomer("");
    setNotes("");
    setErrors({});
  }, [product, availability]);

  const qtyNum = Number.parseInt(quantity, 10);
  const priceNum = Number.parseFloat(price);
  const total =
    Number.isFinite(qtyNum) && Number.isFinite(priceNum) && qtyNum > 0 && priceNum >= 0
      ? qtyNum * priceNum
      : null;

  const maxForSource = source ? availability[source] : 0;

  function validate(): boolean {
    const e: Record<string, string> = {};
    if (!source) e.source = "Select a stock source.";
    if (!Number.isFinite(qtyNum) || qtyNum < 1) {
      e.quantity = "Enter a whole number ≥ 1.";
    } else if (source && qtyNum > maxForSource) {
      e.quantity = `Only ${maxForSource} available in ${SHOP_LABELS[source]}.`;
    }
    if (price.trim() === "" || !/^\d+(\.\d{1,2})?$/.test(price.trim())) {
      e.price = "Enter a price like 4200 or 4200.50.";
    }
    if (!soldAt) {
      e.soldAt = "Pick a sale date.";
    } else if (new Date(soldAt).getTime() > Date.now() + 60_000) {
      e.soldAt = "Sale date can't be in the future.";
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  function submit() {
    if (!product || !source) {
      validate();
      return;
    }
    if (!validate()) return;

    startTransition(async () => {
      const res = await recordSale({
        productId: product.id,
        version: product.version,
        quantity: qtyNum,
        unitPrice: price.trim(),
        stockSource: source,
        soldAt: new Date(soldAt),
        customerName: customer.trim() || undefined,
        notes: notes.trim() || undefined,
      });

      if (res.ok) {
        toast.success(
          `Sale recorded — ${aedFormatter.format(total ?? 0)}.`,
        );
        onOpenChange(false);
        router.refresh();
        return;
      }

      if (res.code === "STALE_VERSION") {
        toast.error("This product changed. Refreshing…");
        onOpenChange(false);
        router.refresh();
      } else if (res.code === "INSUFFICIENT_STOCK") {
        setErrors({ quantity: "Not enough stock — refresh and try again." });
        router.refresh();
      } else if (res.code === "VALIDATION_FAILED" && res.fieldErrors) {
        setErrors(res.fieldErrors);
      } else {
        toast.error(res.message);
      }
    });
  }

  return (
    <Dialog open={product !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Record sale</DialogTitle>
          <DialogDescription>
            {product
              ? [product.productName, product.size, product.savannaColor]
                  .filter(Boolean)
                  .join(" / ")
              : ""}
          </DialogDescription>
        </DialogHeader>

        {product && (
          <div className="space-y-4">
            <div className="rounded-md border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                <span>
                  SAVANNA BARCODE:{" "}
                  <span className="font-mono text-foreground">
                    {product.savannaBarcode ?? "—"}
                  </span>
                </span>
                <span>
                  Listed:{" "}
                  <span className="font-medium text-foreground">
                    {product.price ? aedFormatter.format(Number(product.price)) : "—"}
                  </span>
                </span>
              </div>
            </div>

            {/* Stock source */}
            <div className="space-y-1.5">
              <Label className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Stock source <span className="text-destructive">*</span>
              </Label>
              <div className="grid grid-cols-3 gap-2">
                {SALE_STOCK_SOURCES.map((s) => {
                  const avail = availability[s];
                  const selectable = avail > 0;
                  const selected = source === s;
                  return (
                    <button
                      key={s}
                      type="button"
                      disabled={!selectable || isPending}
                      onClick={() => {
                        setSource(s);
                        setErrors((prev) => ({ ...prev, source: "", quantity: "" }));
                      }}
                      className={cn(
                        "rounded-md border px-2 py-2 text-left text-sm transition-colors",
                        selected
                          ? "border-primary bg-primary/5 ring-1 ring-primary"
                          : "hover:bg-accent",
                        !selectable && "cursor-not-allowed opacity-50",
                      )}
                    >
                      <div className="font-medium">{SHOP_LABELS[s]}</div>
                      <div className="text-xs text-muted-foreground tabular-nums">
                        {avail} avail
                      </div>
                    </button>
                  );
                })}
              </div>
              {errors.source && <p className="text-xs text-destructive">{errors.source}</p>}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="sale-qty" className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Quantity <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="sale-qty"
                  type="text"
                  inputMode="numeric"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  disabled={isPending}
                  aria-invalid={!!errors.quantity}
                />
                <p className="text-[11px] text-muted-foreground">
                  Max {maxForSource}
                </p>
                {errors.quantity && <p className="text-xs text-destructive">{errors.quantity}</p>}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="sale-price" className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Sale price (AED) <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="sale-price"
                  type="text"
                  inputMode="decimal"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  disabled={isPending}
                  aria-invalid={!!errors.price}
                />
                {errors.price && <p className="text-xs text-destructive">{errors.price}</p>}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sale-date" className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Sale date <span className="text-destructive">*</span>
              </Label>
              <Input
                id="sale-date"
                type="datetime-local"
                value={soldAt}
                max={toLocalInputValue(new Date())}
                onChange={(e) => setSoldAt(e.target.value)}
                disabled={isPending}
                aria-invalid={!!errors.soldAt}
              />
              {errors.soldAt && <p className="text-xs text-destructive">{errors.soldAt}</p>}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="sale-customer" className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Customer
                </Label>
                <Input
                  id="sale-customer"
                  value={customer}
                  maxLength={200}
                  onChange={(e) => setCustomer(e.target.value)}
                  disabled={isPending}
                  placeholder="Optional"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sale-notes" className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Notes
                </Label>
                <Input
                  id="sale-notes"
                  value={notes}
                  maxLength={200}
                  onChange={(e) => setNotes(e.target.value)}
                  disabled={isPending}
                  placeholder="Optional"
                />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-md border bg-muted/30 px-3 py-2">
              <span className="text-sm text-muted-foreground">Total</span>
              <span className="text-base font-semibold tabular-nums">
                {total !== null ? aedFormatter.format(total) : "—"}
              </span>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={isPending || !source}>
            {isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Record sale
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
