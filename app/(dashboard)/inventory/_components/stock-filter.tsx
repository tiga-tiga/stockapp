"use client";

import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SHOP_KEYS,
  SHOP_LABELS,
  type ShopKey,
  type StockStatus,
} from "@/lib/products/constants";
import { cn } from "@/lib/utils";

interface Props {
  stockStatus: StockStatus;
  shops: ShopKey[];
  onStockChange: (s: StockStatus) => void;
  onShopsChange: (s: ShopKey[]) => void;
}

const stockLabels: Record<StockStatus, string> = {
  any: "Any stock",
  in_stock: "In stock",
  low_stock: "Low stock (1–5)",
  out_of_stock: "Out of stock",
};

export function StockFilter({ stockStatus, shops, onStockChange, onShopsChange }: Props) {
  const allShops = SHOP_KEYS.every((k) => shops.includes(k));
  const active = stockStatus !== "any" || !allShops;

  function toggleShop(key: ShopKey) {
    const has = shops.includes(key);
    let next = has ? shops.filter((s) => s !== key) : [...shops, key];
    // Never allow an empty selection — fall back to "all".
    if (next.length === 0) next = [...SHOP_KEYS];
    onShopsChange(next);
  }

  const shopSummary = allShops
    ? null
    : shops.map((s) => SHOP_LABELS[s]).join(", ");

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={cn("gap-2 font-normal", active && "border-primary/50")}
        >
          <span className="text-muted-foreground">Stock</span>
          {stockStatus !== "any" && (
            <span className="text-foreground">{stockLabels[stockStatus]}</span>
          )}
          {shopSummary && (
            <span className="text-muted-foreground">· {shopSummary}</span>
          )}
          <ChevronDown className="h-3.5 w-3.5 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuLabel className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Status
        </DropdownMenuLabel>
        {(Object.keys(stockLabels) as StockStatus[]).map((s) => (
          <DropdownMenuItem
            key={s}
            onSelect={() => onStockChange(s)}
            className={cn(stockStatus === s && "bg-accent/60 font-medium")}
          >
            {stockLabels[s]}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Shop
        </DropdownMenuLabel>
        {SHOP_KEYS.map((s) => (
          <DropdownMenuCheckboxItem
            key={s}
            checked={shops.includes(s)}
            // Keep the menu open across multiple toggles.
            onSelect={(e) => {
              e.preventDefault();
              toggleShop(s);
            }}
          >
            {SHOP_LABELS[s]}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
