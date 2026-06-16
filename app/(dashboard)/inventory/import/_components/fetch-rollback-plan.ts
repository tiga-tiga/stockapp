"use server";

import { auth } from "@/lib/auth";
import { can } from "@/lib/auth/permissions";
import { computeRollbackPlan } from "@/lib/imports/rollback";

export type FetchRollbackPlanResult =
  | {
      ok: true;
      plan: {
        filename: string;
        importCompletedAt: string;
        restoreCount: number;
        productsToDeactivateCount: number;
        productsToReactivateCount: number;
        productsWithManualEdits: number;
        totalManualEditsSkipped: number;
      };
    }
  | { ok: false; message: string };

/**
 * Server action used by the rollback dialog to fetch a preview without
 * mutating anything. Permission re-checked here (never trust the client).
 */
export async function fetchRollbackPlan(
  importId: string,
): Promise<FetchRollbackPlanResult> {
  const session = await auth();
  if (!session?.user?.id) return { ok: false, message: "Sign in again." };
  if (!can(session.user.role, "inventory:rollback")) {
    return { ok: false, message: "You don't have permission." };
  }
  try {
    const { plan } = await computeRollbackPlan(importId);
    return {
      ok: true,
      plan: {
        filename: plan.importFilename,
        importCompletedAt: plan.importCompletedAt.toISOString(),
        restoreCount: plan.restoreCount,
        productsToDeactivateCount: plan.productsToDeactivateCount,
        productsToReactivateCount: plan.productsToReactivateCount,
        productsWithManualEdits: plan.productsWithManualEdits,
        totalManualEditsSkipped: plan.totalManualEditsSkipped,
      },
    };
  } catch (err) {
    console.error("fetchRollbackPlan:", err);
    return {
      ok: false,
      message: err instanceof Error ? err.message : "Failed to compute plan.",
    };
  }
}
