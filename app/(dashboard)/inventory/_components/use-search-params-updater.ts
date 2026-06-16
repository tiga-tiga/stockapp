"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useTransition } from "react";
import {
  buildSearchParams,
  parseProductSearchParams,
  type ProductListSearchParams,
} from "@/lib/products/url-params";

/**
 * Hook for updating the inventory URL search params from client components.
 * Wraps router.push in startTransition so the table can show a pending state.
 */
export function useSearchParamsUpdater() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const current: ProductListSearchParams = parseProductSearchParams(
    new URLSearchParams(searchParams.toString()),
  );

  const update = useCallback(
    (patch: Partial<ProductListSearchParams>, opts: { keepPage?: boolean } = {}) => {
      const qs = buildSearchParams(current, patch, opts);
      startTransition(() => {
        router.push(qs ? `/inventory?${qs}` : "/inventory", { scroll: false });
      });
    },
    [current, router],
  );

  return { current, update, isPending };
}
