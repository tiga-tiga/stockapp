import { z } from "zod";

export const QUANTITY_FIELDS = [
  "stockMainshop",
  "stockWebsite",
  "stockRetailer",
] as const;
export type QuantityField = (typeof QUANTITY_FIELDS)[number];

export const quantityFieldSchema = z.enum(QUANTITY_FIELDS);

export const quantitySchema = z
  .number({ invalid_type_error: "Must be a number" })
  .int("Whole numbers only")
  .min(0, "Cannot be negative")
  .max(1_000_000, "Too large");

export const updateQuantitySchema = z.object({
  id: z.string().uuid(),
  field: quantityFieldSchema,
  newValue: quantitySchema,
  version: z.number().int().min(1),
});

/** SOLD inline edit (ADMIN / EDITOR_FULL only) — same shape, fixed field. */
export const updateSoldSchema = z.object({
  id: z.string().uuid(),
  newValue: quantitySchema,
  version: z.number().int().min(1),
});

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v && v.length ? v : null));

/** Common product payload — used for both create and full update. */
export const productInputSchema = z.object({
  brand: z
    .string()
    .trim()
    .min(1, "Required")
    .max(100)
    .default("SAVANNA"),
  category: z.string().trim().min(1, "Required").max(80),
  productName: z.string().trim().min(1, "Required").max(200),
  size: z.string().trim().min(1, "Required").max(30),
  season: optionalText(80),
  glColor: optionalText(80),
  savannaColor: optionalText(80),
  price: z
    .union([
      z.number().nonnegative("Cannot be negative"),
      z
        .string()
        .trim()
        .regex(/^\d+(\.\d{1,2})?$/, "Use a number like 1250 or 1250.50"),
      z.null(),
      z.literal(""),
    ])
    .optional()
    .transform((v) =>
      v === "" || v === null || v === undefined ? null : String(v),
    ),
  vendorCode: optionalText(100),
  glBarcode: optionalText(100),
  glBarcode2: optionalText(100),
  savannaBarcode: optionalText(100),
  stockMainshop: quantitySchema.default(0),
  stockWebsite: quantitySchema.default(0),
  stockRetailer: quantitySchema.default(0),
  // SOLD is editable from the edit panel (ADMIN / EDITOR_FULL only — enforced
  // server-side by product:edit_full, which those roles also gate edit_sold on).
  sold: quantitySchema.default(0),
  notes: optionalText(2000),
});
export type ProductInput = z.infer<typeof productInputSchema>;

export const updateProductSchema = z.object({
  id: z.string().uuid(),
  version: z.number().int().min(1),
  patch: productInputSchema,
});

export const deactivateSchema = z.object({
  id: z.string().uuid(),
  version: z.number().int().min(1),
  reason: z
    .string()
    .trim()
    .max(500)
    .optional()
    .transform((v) => (v && v.length ? v : null)),
});

export const reactivateSchema = z.object({
  id: z.string().uuid(),
  version: z.number().int().min(1),
});

export const bulkQuantitySchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(500),
  field: quantityFieldSchema,
  mode: z.enum(["set", "delta"]),
  value: z
    .number({ invalid_type_error: "Must be a number" })
    .int("Whole numbers only")
    // For delta mode this can go negative (subtraction).
    .min(-1_000_000)
    .max(1_000_000),
});
