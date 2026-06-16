"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export function ExportCsvButton() {
  const sp = useSearchParams();
  const [busy, setBusy] = useState(false);

  async function onClick() {
    setBusy(true);
    try {
      const qs = sp.toString();
      const url = qs ? `/timeline/export?${qs}` : "/timeline/export";
      const res = await fetch(url, { method: "GET" });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        if (res.status === 413 || body?.code === "TOO_LARGE") {
          toast.error("Refine filters to under 10,000 entries to export.");
        } else if (res.status === 403) {
          toast.error("You don't have permission to export.");
        } else {
          toast.error("Export failed.");
        }
        return;
      }

      const blob = await res.blob();
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = href;
      a.download = `timeline-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(href);
      toast.success("Export ready.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button variant="outline" size="sm" onClick={onClick} disabled={busy}>
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
      Export CSV
    </Button>
  );
}
