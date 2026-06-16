"use client";

import { useTransition } from "react";
import { useSearchParams } from "next/navigation";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/**
 * Triggers the /sales/export route with the current filters. Streams a CSV
 * download. Visible only to ADMIN / EDITOR_FULL (gated by the page).
 */
export function SalesExportButton() {
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  function run() {
    startTransition(async () => {
      const qs = searchParams.toString();
      const res = await fetch(`/sales/export${qs ? `?${qs}` : ""}`);
      if (!res.ok) {
        if (res.status === 413) {
          toast.error("Too many rows — narrow the filters and try again.");
        } else {
          toast.error("Export failed.");
        }
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `sales-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success("Export ready.");
    });
  }

  return (
    <Button variant="outline" size="sm" onClick={run} disabled={isPending}>
      {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
      Export CSV
    </Button>
  );
}
