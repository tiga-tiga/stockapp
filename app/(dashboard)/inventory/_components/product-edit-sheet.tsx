"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm, Controller } from "react-hook-form";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Combobox, type ComboboxOption } from "@/components/ui/combobox";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import {
  createProduct,
  updateProduct,
  type ActionResult,
  type ProductCreateOk,
  type ProductUpdateOk,
} from "../actions";
import type { Product, UserRole } from "@/lib/db/schema";
import { compareSizes } from "@/lib/products/constants";
import { can } from "@/lib/auth/permissions";
import { DeactivateDialog } from "./deactivate-dialog";

export type SheetMode =
  | { kind: "edit"; product: Product }
  | { kind: "create" }
  | null;

interface Props {
  mode: SheetMode;
  onOpenChange: (open: boolean) => void;
  role: UserRole;
  facets: {
    categories: { value: string; count: number }[];
    seasons: { value: string; count: number }[];
    colors: { value: string; count: number }[];
    sizes: { value: string; count: number }[];
  };
}

interface FormValues {
  brand: string;
  category: string;
  productName: string;
  size: string;
  season: string;
  glColor: string;
  savannaColor: string;
  price: string;
  vendorCode: string;
  glBarcode: string;
  glBarcode2: string;
  savannaBarcode: string;
  stockMainshop: number;
  stockWebsite: number;
  stockRetailer: number;
  sold: number;
  notes: string;
}

function productToForm(p: Product): FormValues {
  return {
    brand: p.brand,
    category: p.category,
    productName: p.productName,
    size: p.size ?? "",
    season: p.season ?? "",
    glColor: p.glColor ?? "",
    savannaColor: p.savannaColor ?? "",
    price: p.price ?? "",
    vendorCode: p.vendorCode ?? "",
    glBarcode: p.glBarcode ?? "",
    glBarcode2: p.glBarcode2 ?? "",
    savannaBarcode: p.savannaBarcode ?? "",
    stockMainshop: p.stockMainshop,
    stockWebsite: p.stockWebsite,
    stockRetailer: p.stockRetailer,
    sold: p.sold,
    notes: p.notes ?? "",
  };
}

const EMPTY_FORM: FormValues = {
  brand: "SAVANNA",
  category: "",
  productName: "",
  size: "",
  season: "",
  glColor: "",
  savannaColor: "",
  price: "",
  vendorCode: "",
  glBarcode: "",
  glBarcode2: "",
  savannaBarcode: "",
  stockMainshop: 0,
  stockWebsite: 0,
  stockRetailer: 0,
  sold: 0,
  notes: "",
};

/** Display labels match the canonical Excel header strings exactly. */
const HUMAN_FIELD_LABEL: Record<keyof FormValues, string> = {
  brand: "BRAND",
  category: "CATEGORY",
  productName: "PRODUCT NAME",
  size: "SIZES",
  season: "SEASON",
  glColor: "GL COLOR",
  savannaColor: "SAVANNA COLOR",
  price: "PRICE",
  vendorCode: "VENDOR CODE",
  glBarcode: "GL BARCODE",
  glBarcode2: "GL BARCODE 2",
  savannaBarcode: "SAVANNA BARCODE",
  stockMainshop: "STOCKS IN HOUSE",
  stockWebsite: "WEBSITE STOCKS",
  stockRetailer: "STOCKS IN GL",
  sold: "SOLD",
  notes: "NOTES",
};

function diffFields(initial: FormValues, current: FormValues): { field: keyof FormValues; from: string; to: string }[] {
  const out: { field: keyof FormValues; from: string; to: string }[] = [];
  (Object.keys(current) as (keyof FormValues)[]).forEach((k) => {
    const a = initial[k];
    const b = current[k];
    // Normalize numeric/string comparisons.
    const aa = a === null || a === undefined ? "" : String(a);
    const bb = b === null || b === undefined ? "" : String(b);
    if (aa !== bb) out.push({ field: k, from: aa, to: bb });
  });
  return out;
}

function formatVal(v: string) {
  if (v === "" || v === null || v === undefined) return "—";
  return v;
}

export function ProductEditSheet({ mode, onOpenChange, role, facets }: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [serverError, setServerError] = useState<string | null>(null);

  const isEdit = mode?.kind === "edit";
  const product = mode?.kind === "edit" ? mode.product : null;
  const canEditSold = can(role, "product:edit_sold");

  const initialValues = useMemo<FormValues>(
    () => (product ? productToForm(product) : EMPTY_FORM),
    [product],
  );

  const form = useForm<FormValues>({ defaultValues: initialValues });

  // Reset form on mode change (open/close, edit→another row).
  useEffect(() => {
    form.reset(initialValues);
    setServerError(null);
  }, [initialValues, form]);

  const currentValues = form.watch();
  const changes = useMemo(
    () => diffFields(initialValues, currentValues),
    [initialValues, currentValues],
  );

  const categoryOptions: ComboboxOption[] = facets.categories.map((f) => ({ value: f.value }));
  const seasonOptions: ComboboxOption[] = facets.seasons.map((f) => ({ value: f.value }));
  const colorOptions: ComboboxOption[] = facets.colors.map((f) => ({ value: f.value }));
  const sizeOptions: ComboboxOption[] = facets.sizes
    .map((f) => ({ value: f.value }))
    .sort((a, b) => compareSizes(a.value, b.value));

  function onSubmit(values: FormValues) {
    setServerError(null);

    // Light client validation — server is authoritative.
    if (!values.category.trim()) {
      form.setError("category", { message: "Required" });
      return;
    }
    if (!values.productName.trim()) {
      form.setError("productName", { message: "Required" });
      return;
    }
    if (!values.size.trim()) {
      form.setError("size", { message: "Required" });
      return;
    }
    if (values.price && !/^\d+(\.\d{1,2})?$/.test(values.price)) {
      form.setError("price", { message: "Use a number like 1250 or 1250.50" });
      return;
    }
    if (
      values.stockMainshop < 0 ||
      values.stockWebsite < 0 ||
      values.stockRetailer < 0 ||
      values.sold < 0
    ) {
      toast.error("Stock and sold cannot be negative");
      return;
    }

    startTransition(async () => {
      if (isEdit && product) {
        const res: ActionResult<ProductUpdateOk> = await updateProduct({
          id: product.id,
          version: product.version,
          patch: values,
        });
        if (res.ok) {
          if (res.data.changedFields === 0) {
            toast.info("No changes to save.");
          } else {
            toast.success(`Saved (${res.data.changedFields} field${res.data.changedFields === 1 ? "" : "s"}).`);
          }
          onOpenChange(false);
          router.refresh();
        } else {
          applyServerErrors(res);
        }
      } else {
        const res: ActionResult<ProductCreateOk> = await createProduct(values);
        if (res.ok) {
          toast.success("Product created.");
          onOpenChange(false);
          router.refresh();
        } else {
          applyServerErrors(res);
        }
      }
    });
  }

  function applyServerErrors(res: ActionResult<unknown>) {
    if (res.ok) return;
    if (res.fieldErrors) {
      for (const [k, msg] of Object.entries(res.fieldErrors)) {
        form.setError(k as keyof FormValues, { message: msg });
      }
    }
    setServerError(res.message);
    if (res.code !== "VALIDATION_FAILED") {
      toast.error(res.message);
    }
    if (res.code === "STALE_VERSION") {
      router.refresh();
    }
  }

  return (
    <Sheet open={mode !== null} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>{isEdit ? "Edit product" : "New product"}</SheetTitle>
          <SheetDescription>
            {isEdit
              ? "Update product fields. Only changed fields are saved and audited."
              : "Create a SKU. Category, name, and size are required."}
          </SheetDescription>
        </SheetHeader>

        <form
          className="flex-1 overflow-y-auto px-6 py-4"
          onSubmit={form.handleSubmit(onSubmit)}
          id="product-form"
        >
          {/* Field order matches the inventory table / canonical Excel order. */}
          <div className="grid grid-cols-2 gap-4">
            <FieldRow label="PRODUCT NAME" required error={form.formState.errors.productName?.message} span={2}>
              <Input
                {...form.register("productName")}
                disabled={isPending}
                aria-invalid={!!form.formState.errors.productName}
              />
            </FieldRow>

            <FieldRow label="CATEGORY" required error={form.formState.errors.category?.message}>
              <Controller
                control={form.control}
                name="category"
                render={({ field }) => (
                  <Combobox
                    options={categoryOptions}
                    value={field.value || null}
                    onChange={(v) => field.onChange(v ?? "")}
                    placeholder="Choose or create..."
                    allowCreate
                    disabled={isPending}
                  />
                )}
              />
            </FieldRow>

            <FieldRow label="SEASON">
              <Controller
                control={form.control}
                name="season"
                render={({ field }) => (
                  <Combobox
                    options={seasonOptions}
                    value={field.value || null}
                    onChange={(v) => field.onChange(v ?? "")}
                    placeholder="Optional"
                    allowCreate
                    disabled={isPending}
                  />
                )}
              />
            </FieldRow>

            <FieldRow label="GL COLOR">
              <Input {...form.register("glColor")} disabled={isPending} />
            </FieldRow>

            <FieldRow label="SAVANNA COLOR">
              <Controller
                control={form.control}
                name="savannaColor"
                render={({ field }) => (
                  <Combobox
                    options={colorOptions}
                    value={field.value || null}
                    onChange={(v) => field.onChange(v ?? "")}
                    placeholder="Optional"
                    allowCreate
                    disabled={isPending}
                  />
                )}
              />
            </FieldRow>

            <FieldRow label="PRICE" error={form.formState.errors.price?.message}>
              <Input
                {...form.register("price")}
                inputMode="decimal"
                placeholder="e.g. 1250.00"
                disabled={isPending}
                aria-invalid={!!form.formState.errors.price}
              />
            </FieldRow>

            <FieldRow label="SIZES" required error={form.formState.errors.size?.message}>
              <Controller
                control={form.control}
                name="size"
                render={({ field }) => (
                  <Combobox
                    options={sizeOptions}
                    value={field.value || null}
                    onChange={(v) => field.onChange(v ?? "")}
                    placeholder="Choose or create..."
                    allowCreate
                    disabled={isPending}
                  />
                )}
              />
            </FieldRow>

            <FieldRow label="VENDOR CODE">
              <Input {...form.register("vendorCode")} disabled={isPending} className="font-mono" />
            </FieldRow>

            <FieldRow label="GL BARCODE">
              <Input {...form.register("glBarcode")} disabled={isPending} className="font-mono" />
            </FieldRow>

            <FieldRow label="GL BARCODE 2">
              <Input {...form.register("glBarcode2")} disabled={isPending} className="font-mono" />
            </FieldRow>

            <FieldRow label="SAVANNA BARCODE" error={form.formState.errors.savannaBarcode?.message} span={2}>
              <Input
                {...form.register("savannaBarcode")}
                disabled={isPending}
                className="font-mono"
                aria-invalid={!!form.formState.errors.savannaBarcode}
              />
            </FieldRow>

            <FieldRow label="STOCKS IN HOUSE">
              <Input
                type="number"
                inputMode="numeric"
                {...form.register("stockMainshop", { valueAsNumber: true })}
                disabled={isPending}
                min={0}
              />
            </FieldRow>

            <FieldRow label="WEBSITE STOCKS">
              <Input
                type="number"
                inputMode="numeric"
                {...form.register("stockWebsite", { valueAsNumber: true })}
                disabled={isPending}
                min={0}
              />
            </FieldRow>

            <FieldRow label="STOCKS IN GL">
              <Input
                type="number"
                inputMode="numeric"
                {...form.register("stockRetailer", { valueAsNumber: true })}
                disabled={isPending}
                min={0}
              />
            </FieldRow>

            <FieldRow label="SOLD">
              {canEditSold ? (
                <Input
                  type="number"
                  inputMode="numeric"
                  {...form.register("sold", { valueAsNumber: true })}
                  disabled={isPending}
                  min={0}
                />
              ) : (
                <Input
                  type="number"
                  value={initialValues.sold}
                  readOnly
                  disabled
                  title="Auto-updated by sales"
                />
              )}
            </FieldRow>

            <FieldRow label="NOTES" span={2}>
              <Textarea {...form.register("notes")} disabled={isPending} rows={3} />
            </FieldRow>
          </div>

          {/* Read-only meta + diff summary */}
          {isEdit && product && (
            <div className="mt-6 space-y-4">
              <ReadonlyMeta product={product} />
              {changes.length > 0 && (
                <DiffSummary changes={changes} />
              )}
              {role === "ADMIN" && (
                <DangerZone product={product} onActionDone={() => { onOpenChange(false); router.refresh(); }} />
              )}
            </div>
          )}

          {serverError && (
            <div
              role="alert"
              className="mt-4 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {serverError}
            </div>
          )}
        </form>

        <SheetFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="product-form"
            disabled={
              isPending ||
              (isEdit && changes.length === 0)
            }
          >
            {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {isEdit ? `Save${changes.length ? ` (${changes.length})` : ""}` : "Create"}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

// ---------- helpers --------------------------------------------------------

function FieldRow({
  label,
  required,
  error,
  span = 1,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  span?: 1 | 2;
  children: React.ReactNode;
}) {
  return (
    <div className={span === 2 ? "col-span-2 space-y-1.5" : "space-y-1.5"}>
      <Label className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
        {label}
        {required && <span className="ml-1 text-destructive">*</span>}
      </Label>
      {children}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

function ReadonlyMeta({ product }: { product: Product }) {
  return (
    <div className="rounded-md border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <span>Brand: <span className="font-medium text-foreground">{product.brand}</span></span>
        <span>Version: <span className="font-mono text-foreground">v{product.version}</span></span>
      </div>
      <div className="mt-1 flex flex-wrap gap-x-4">
        <span>Created: {new Date(product.createdAt).toLocaleString()}</span>
        <span>Updated: {new Date(product.updatedAt).toLocaleString()}</span>
      </div>
    </div>
  );
}

function DiffSummary({ changes }: { changes: { field: keyof FormValues; from: string; to: string }[] }) {
  return (
    <div className="rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-xs">
      <div className="mb-1 font-semibold text-foreground">
        {changes.length} field{changes.length === 1 ? "" : "s"} changed
      </div>
      <ul className="space-y-0.5">
        {changes.map((c) => (
          <li key={c.field}>
            <span className="font-medium">{HUMAN_FIELD_LABEL[c.field]}</span>:{" "}
            <span className="text-muted-foreground line-through">{formatVal(c.from)}</span>{" "}
            → <span>{formatVal(c.to)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function DangerZone({
  product,
  onActionDone,
}: {
  product: Product;
  onActionDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-3">
      <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-destructive">
        Danger zone
      </div>
      {product.isActive ? (
        <>
          <p className="mb-2 text-xs text-muted-foreground">
            Deactivating hides the product from the inventory and prevents edits. It can
            be reactivated later. History is preserved.
          </p>
          <Button variant="destructive" size="sm" onClick={() => setOpen(true)}>
            Deactivate product
          </Button>
        </>
      ) : (
        <>
          <p className="mb-2 text-xs text-muted-foreground">
            This product was deactivated on{" "}
            {product.deactivatedAt
              ? new Date(product.deactivatedAt).toLocaleString()
              : "unknown date"}
            . You can reactivate it.
          </p>
          <ReactivateInline product={product} onDone={onActionDone} />
        </>
      )}
      <DeactivateDialog
        open={open}
        product={product}
        onOpenChange={setOpen}
        onSuccess={onActionDone}
      />
      <Badge variant={product.isActive ? "success" : "warning"} className="ml-auto">
        {product.isActive ? "Active" : "Deactivated"}
      </Badge>
    </div>
  );
}

function ReactivateInline({ product, onDone }: { product: Product; onDone: () => void }) {
  const [isPending, startTransition] = useTransition();
  return (
    <Button
      size="sm"
      onClick={() =>
        startTransition(async () => {
          const { reactivateProduct } = await import("../actions");
          const res = await reactivateProduct({ id: product.id, version: product.version });
          if (res.ok) {
            toast.success("Product reactivated.");
            onDone();
          } else {
            toast.error(res.message);
          }
        })
      }
      disabled={isPending}
    >
      {isPending && <Loader2 className="h-4 w-4 animate-spin" />}
      Reactivate product
    </Button>
  );
}
