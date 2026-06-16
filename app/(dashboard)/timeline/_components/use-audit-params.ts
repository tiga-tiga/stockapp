"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useTransition } from "react";
import {
  buildAuditSearchParams,
  parseAuditSearchParams,
  type AuditFeedSearchParams,
} from "@/lib/audit/url-params";

export function useAuditParams() {
  const router = useRouter();
  const sp = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const current: AuditFeedSearchParams = parseAuditSearchParams(
    new URLSearchParams(sp.toString()),
  );

  const update = useCallback(
    (patch: Partial<AuditFeedSearchParams>, opts: { keepPage?: boolean } = {}) => {
      const qs = buildAuditSearchParams(current, patch, opts);
      startTransition(() => {
        router.push(qs ? `/timeline?${qs}` : "/timeline", { scroll: false });
      });
    },
    [current, router],
  );

  return { current, update, isPending };
}
