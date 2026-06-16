"use client";

import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";

interface Props {
  csv: string;
  filename: string;
}

/** Inline-CSV download — the CSV string is rendered into the page bundle. */
export function ErrorsDownloadButton({ csv, filename }: Props) {
  function onClick() {
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <Button variant="outline" size="sm" onClick={onClick}>
      <Download className="h-4 w-4" />
      Download errors CSV
    </Button>
  );
}
