"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useTransition } from "react";
import {
  buildSalesSearchParams,
  parseSalesSearchParams,
  type SalesSearchParams,
} from "@/lib/sales/url-params";

/** URL-param hook for the /sales page. Mirrors the inventory updater. */
export function useSalesParams() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const current: SalesSearchParams = parseSalesSearchParams(
    new URLSearchParams(searchParams.toString()),
  );

  const update = useCallback(
    (patch: Partial<SalesSearchParams>, opts: { keepPage?: boolean } = {}) => {
      const qs = buildSalesSearchParams(current, patch, opts);
      startTransition(() => {
        router.push(qs ? `/sales?${qs}` : "/sales", { scroll: false });
      });
    },
    [current, router],
  );

  return { current, update, isPending };
}
