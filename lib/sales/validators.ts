import { z } from "zod";
import { SALE_STOCK_SOURCES } from "@/lib/db/schema";

export const saleStockSourceSchema = z.enum(SALE_STOCK_SOURCES);

/** Free-text fields on a sale are capped at 200 chars (per spec). */
const optionalSaleText = z
  .string()
  .trim()
  .max(200, "Keep it under 200 characters")
  .optional()
  .transform((v) => (v && v.length ? v : null));

/**
 * Sale price: accepts a number or a numeric string, ≥ 0 (zero allowed — a
 * comped / gifted item). Stored as a fixed-2 decimal string to match the
 * numeric(10,2) column.
 */
const salePriceSchema = z
  .union([
    z.number().nonnegative("Cannot be negative"),
    z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,2})?$/, "Use a number like 4200 or 4200.50"),
  ])
  .transform((v) => Number(v).toFixed(2));

export const recordSaleSchema = z.object({
  productId: z.string().uuid(),
  version: z.number().int().min(1),
  quantity: z
    .number({ invalid_type_error: "Must be a number" })
    .int("Whole numbers only")
    .min(1, "At least 1")
    .max(1_000_000, "Too large"),
  unitPrice: salePriceSchema,
  stockSource: saleStockSourceSchema,
  // Accepts a Date or an ISO string from the client.
  soldAt: z.coerce.date(),
  customerName: optionalSaleText,
  notes: optionalSaleText,
});

export type RecordSaleInput = z.input<typeof recordSaleSchema>;

export const voidSaleSchema = z.object({
  saleId: z.string().uuid(),
  reason: z
    .string()
    .trim()
    .max(500, "Keep it under 500 characters")
    .optional()
    .transform((v) => (v && v.length ? v : null)),
});

export type VoidSaleInput = z.input<typeof voidSaleSchema>;
