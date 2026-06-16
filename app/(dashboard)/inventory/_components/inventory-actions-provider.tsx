"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ProductEditSheet, type SheetMode } from "./product-edit-sheet";
import { SellModal } from "./sell-modal";
import { BulkActionBar } from "./bulk-action-bar";
import type { Product, UserRole } from "@/lib/db/schema";
import { can } from "@/lib/auth/permissions";
import type { Facet } from "@/lib/products/queries";

interface InventoryActionsContextValue {
  role: UserRole;
  openCreate: () => void;
  openEdit: (product: Product) => void;
  openSell: (product: Product) => void;
  selected: Set<string>;
  toggleSelected: (id: string) => void;
  selectMany: (ids: string[], on: boolean) => void;
  clearSelection: () => void;
}

const Ctx = createContext<InventoryActionsContextValue | null>(null);

export function useInventoryActions(): InventoryActionsContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useInventoryActions must be used inside InventoryActionsProvider");
  return v;
}

interface ProviderProps {
  role: UserRole;
  facets: {
    categories: Facet[];
    seasons: Facet[];
    colors: Facet[];
    sizes: Facet[];
  };
  children: React.ReactNode;
}

export function InventoryActionsProvider({ role, facets, children }: ProviderProps) {
  const router = useRouter();
  const [sheet, setSheet] = useState<SheetMode>(null);
  const [sellProduct, setSellProduct] = useState<Product | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const openCreate = useCallback(() => {
    if (!can(role, "product:create")) return;
    setSheet({ kind: "create" });
  }, [role]);

  const openEdit = useCallback(
    (product: Product) => {
      if (!can(role, "product:edit_full")) return;
      setSheet({ kind: "edit", product });
    },
    [role],
  );

  const openSell = useCallback(
    (product: Product) => {
      if (!can(role, "sale:record")) return;
      setSellProduct(product);
    },
    [role],
  );

  const toggleSelected = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const selectMany = useCallback((ids: string[], on: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) for (const id of ids) next.add(id);
      else for (const id of ids) next.delete(id);
      return next;
    });
  }, []);

  const clearSelection = useCallback(() => setSelected(new Set()), []);

  const value = useMemo<InventoryActionsContextValue>(
    () => ({
      role,
      openCreate,
      openEdit,
      openSell,
      selected,
      toggleSelected,
      selectMany,
      clearSelection,
    }),
    [role, openCreate, openEdit, openSell, selected, toggleSelected, selectMany, clearSelection],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      <ProductEditSheet
        mode={sheet}
        role={role}
        facets={facets}
        onOpenChange={(open) => {
          if (!open) {
            setSheet(null);
            router.refresh();
          }
        }}
      />
      <SellModal
        product={sellProduct}
        onOpenChange={(open) => {
          if (!open) setSellProduct(null);
        }}
      />
      {can(role, "product:edit_quantity") && (
        <BulkActionBar
          selectedIds={Array.from(selected)}
          onClear={clearSelection}
        />
      )}
    </Ctx.Provider>
  );
}
