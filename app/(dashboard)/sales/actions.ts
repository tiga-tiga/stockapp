"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { products, sales, type SaleStockSource, type UserRole } from "@/lib/db/schema";
import { auth } from "@/lib/auth";
import { assertCan, ForbiddenError } from "@/lib/auth/permissions";
import { logAudit } from "@/lib/audit";
import {
  recordSaleSchema,
  voidSaleSchema,
} from "@/lib/sales/validators";

// ---------------------------------------------------------------------------
// Result shape — mirrors the inventory action result union.
// ---------------------------------------------------------------------------

export type SaleErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "STALE_VERSION"
  | "INSUFFICIENT_STOCK"
  | "VALIDATION_FAILED"
  | "NOT_FOUND"
  | "ALREADY_VOIDED"
  | "INTERNAL";

export type SaleActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: SaleErrorCode; message: string; fieldErrors?: Record<string, string> };

const messages: Record<SaleErrorCode, string> = {
  UNAUTHENTICATED: "Your session has expired. Please sign in again.",
  FORBIDDEN: "You don't have permission to do that.",
  STALE_VERSION:
    "Someone else edited this product. Please refresh and try again.",
  INSUFFICIENT_STOCK: "Not enough stock in the selected source.",
  VALIDATION_FAILED: "Please fix the highlighted fields.",
  NOT_FOUND: "Product not found.",
  ALREADY_VOIDED: "This sale has already been voided.",
  INTERNAL: "Something went wrong. Try again — if it persists, contact admin.",
};

type SaleFailure = {
  ok: false;
  code: SaleErrorCode;
  message: string;
  fieldErrors?: Record<string, string>;
};

function fail(code: SaleErrorCode, fieldErrors?: Record<string, string>): SaleFailure {
  return { ok: false, code, message: messages[code], fieldErrors };
}

function zodToFieldErrors(err: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of err.issues) {
    const k = issue.path.join(".");
    if (!out[k]) out[k] = issue.message;
  }
  return out;
}

interface Actor {
  id: string;
  email: string;
  role: UserRole;
}

async function requireActor(): Promise<Actor | SaleFailure> {
  const session = await auth();
  if (!session?.user?.id) return fail("UNAUTHENTICATED");
  return {
    id: session.user.id,
    email: session.user.email ?? "",
    role: session.user.role,
  };
}

/** stock_source → the matching products column name + DB column for audit. */
const SOURCE_TO_FIELD: Record<SaleStockSource, "stockMainshop" | "stockWebsite" | "stockRetailer"> = {
  mainshop: "stockMainshop",
  website: "stockWebsite",
  retailer: "stockRetailer",
};
const SOURCE_TO_COLUMN: Record<SaleStockSource, string> = {
  mainshop: "stock_mainshop",
  website: "stock_website",
  retailer: "stock_retailer",
};

// ---------------------------------------------------------------------------
// Action: recordSale
// ---------------------------------------------------------------------------

export interface RecordSaleOk {
  saleId: string;
  newVersion: number;
  /** New value of the stock column the sale drew from. */
  newStockValue: number;
  newSoldValue: number;
}

export async function recordSale(input: unknown): Promise<SaleActionResult<RecordSaleOk>> {
  const actor = await requireActor();
  if ("code" in actor) return actor;

  try {
    assertCan(actor.role, "sale:record");
  } catch (e) {
    if (e instanceof ForbiddenError) return fail("FORBIDDEN");
    throw e;
  }

  const parsed = recordSaleSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION_FAILED", zodToFieldErrors(parsed.error));
  const { productId, version, quantity, unitPrice, stockSource, soldAt, customerName, notes } =
    parsed.data;

  // Sale date cannot be in the future (small clock-skew tolerance).
  if (soldAt.getTime() > Date.now() + 60_000) {
    return fail("VALIDATION_FAILED", { soldAt: "Sale date can't be in the future." });
  }

  const field = SOURCE_TO_FIELD[stockSource];

  try {
    const result = await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(products)
        .where(eq(products.id, productId))
        .for("update");

      if (!row) return { kind: "not_found" as const };
      if (!row.isActive) return { kind: "not_found" as const };
      if (row.version !== version) return { kind: "stale" as const };

      // Sale date can't predate the product.
      if (soldAt.getTime() < new Date(row.createdAt).getTime()) {
        return { kind: "before_creation" as const };
      }

      const available = row[field] as number;
      if (available < quantity) {
        return { kind: "insufficient" as const };
      }

      const newStockValue = available - quantity;
      const newSoldValue = row.sold + quantity;
      const newVersion = row.version + 1;

      await tx
        .update(products)
        .set({
          [field]: newStockValue,
          sold: newSoldValue,
          version: newVersion,
          updatedAt: new Date(),
          updatedBy: actor.id,
        })
        .where(eq(products.id, productId));

      const [sale] = await tx
        .insert(sales)
        .values({
          productId: row.id,
          productNameSnapshot: row.productName,
          savannaBarcodeSnapshot: row.savannaBarcode,
          categorySnapshot: row.category,
          sizeSnapshot: row.size,
          savannaColorSnapshot: row.savannaColor,
          quantity,
          unitPrice,
          stockSource,
          customerName,
          notes,
          soldAt,
          soldBy: actor.id,
        })
        .returning({ id: sales.id, totalAmount: sales.totalAmount });

      const correlationId = randomUUID();
      const meta = {
        productName: row.productName,
        savannaBarcode: row.savannaBarcode,
        category: row.category,
      };

      // Stock decrement.
      await logAudit(
        {
          userId: actor.id,
          userEmailSnapshot: actor.email,
          actionType: "QUANTITY_UPDATED",
          entityType: "product",
          entityId: row.id,
          fieldChanged: SOURCE_TO_COLUMN[stockSource],
          oldValue: String(available),
          newValue: String(newStockValue),
          metadata: { ...meta, sale: true, saleId: sale.id },
          correlationId,
        },
        tx,
      );
      // Sold increment.
      await logAudit(
        {
          userId: actor.id,
          userEmailSnapshot: actor.email,
          actionType: "QUANTITY_UPDATED",
          entityType: "product",
          entityId: row.id,
          fieldChanged: "sold",
          oldValue: String(row.sold),
          newValue: String(newSoldValue),
          metadata: { ...meta, sale: true, saleId: sale.id },
          correlationId,
        },
        tx,
      );
      // Sale record (entity = the sale).
      await logAudit(
        {
          userId: actor.id,
          userEmailSnapshot: actor.email,
          actionType: "SALE_RECORDED",
          entityType: "sale",
          entityId: sale.id,
          metadata: {
            productId: row.id,
            productName: row.productName,
            savannaBarcode: row.savannaBarcode,
            quantity,
            unitPrice,
            totalAmount: sale.totalAmount,
            stockSource,
            customer: customerName,
            soldAt: soldAt.toISOString(),
          },
          correlationId,
        },
        tx,
      );

      return { kind: "ok" as const, saleId: sale.id, newVersion, newStockValue, newSoldValue };
    });

    switch (result.kind) {
      case "not_found":
        return fail("NOT_FOUND");
      case "stale":
        return fail("STALE_VERSION");
      case "insufficient":
        return fail("INSUFFICIENT_STOCK");
      case "before_creation":
        return fail("VALIDATION_FAILED", {
          soldAt: "Sale date can't be before the product was created.",
        });
    }

    revalidatePath("/inventory");
    revalidatePath("/sales");
    revalidatePath("/dashboard");
    revalidatePath("/timeline");
    return {
      ok: true,
      data: {
        saleId: result.saleId,
        newVersion: result.newVersion,
        newStockValue: result.newStockValue,
        newSoldValue: result.newSoldValue,
      },
    };
  } catch (err) {
    console.error("recordSale:", err);
    return fail("INTERNAL");
  }
}

// ---------------------------------------------------------------------------
// Action: voidSale (ADMIN only)
// ---------------------------------------------------------------------------

export interface VoidSaleOk {
  saleId: string;
}

export async function voidSale(input: unknown): Promise<SaleActionResult<VoidSaleOk>> {
  const actor = await requireActor();
  if ("code" in actor) return actor;

  try {
    assertCan(actor.role, "sale:void");
  } catch (e) {
    if (e instanceof ForbiddenError) return fail("FORBIDDEN");
    throw e;
  }

  const parsed = voidSaleSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION_FAILED", zodToFieldErrors(parsed.error));
  const { saleId, reason } = parsed.data;

  try {
    const result = await db.transaction(async (tx) => {
      const [sale] = await tx
        .select()
        .from(sales)
        .where(eq(sales.id, saleId))
        .for("update");

      if (!sale) return { kind: "not_found" as const };
      if (sale.isVoided) return { kind: "already_voided" as const };

      const source = sale.stockSource as SaleStockSource;
      const field = SOURCE_TO_FIELD[source];

      // The product may have been soft-deleted; we still reverse the numbers.
      const [product] = await tx
        .select()
        .from(products)
        .where(eq(products.id, sale.productId))
        .for("update");

      const now = new Date();
      const correlationId = randomUUID();

      if (product) {
        const restoredStock = (product[field] as number) + sale.quantity;
        const restoredSold = Math.max(0, product.sold - sale.quantity);
        const newVersion = product.version + 1;

        await tx
          .update(products)
          .set({
            [field]: restoredStock,
            sold: restoredSold,
            version: newVersion,
            updatedAt: now,
            updatedBy: actor.id,
          })
          .where(eq(products.id, product.id));

        const meta = {
          productName: product.productName,
          savannaBarcode: product.savannaBarcode,
          category: product.category,
          voidedSaleId: saleId,
        };
        await logAudit(
          {
            userId: actor.id,
            userEmailSnapshot: actor.email,
            actionType: "QUANTITY_UPDATED",
            entityType: "product",
            entityId: product.id,
            fieldChanged: SOURCE_TO_COLUMN[source],
            oldValue: String(product[field] as number),
            newValue: String(restoredStock),
            metadata: meta,
            correlationId,
          },
          tx,
        );
        await logAudit(
          {
            userId: actor.id,
            userEmailSnapshot: actor.email,
            actionType: "QUANTITY_UPDATED",
            entityType: "product",
            entityId: product.id,
            fieldChanged: "sold",
            oldValue: String(product.sold),
            newValue: String(restoredSold),
            metadata: meta,
            correlationId,
          },
          tx,
        );
      }

      await tx
        .update(sales)
        .set({
          isVoided: true,
          voidedAt: now,
          voidedBy: actor.id,
          voidReason: reason,
        })
        .where(eq(sales.id, saleId));

      await logAudit(
        {
          userId: actor.id,
          userEmailSnapshot: actor.email,
          actionType: "SALE_VOIDED",
          entityType: "sale",
          entityId: saleId,
          metadata: {
            productId: sale.productId,
            productName: sale.productNameSnapshot,
            savannaBarcode: sale.savannaBarcodeSnapshot,
            quantity: sale.quantity,
            unitPrice: sale.unitPrice,
            totalAmount: sale.totalAmount,
            stockSource: sale.stockSource,
            reason,
          },
          correlationId,
        },
        tx,
      );

      return { kind: "ok" as const };
    });

    if (result.kind === "not_found") return fail("NOT_FOUND");
    if (result.kind === "already_voided") return fail("ALREADY_VOIDED");

    revalidatePath("/inventory");
    revalidatePath("/sales");
    revalidatePath("/dashboard");
    revalidatePath("/timeline");
    return { ok: true, data: { saleId } };
  } catch (err) {
    console.error("voidSale:", err);
    return fail("INTERNAL");
  }
}
