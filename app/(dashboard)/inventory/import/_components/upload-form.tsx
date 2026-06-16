"use client";

import { useState } from "react";
import { Upload, X, FileSpreadsheet, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { uploadImportFile } from "../actions";

const MAX_MB = 10;
const MAX_BYTES = MAX_MB * 1024 * 1024;
const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export function UploadForm({ disabled }: { disabled: boolean }) {
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function pick(f: File | null) {
    if (!f) {
      setFile(null);
      return;
    }
    if (!f.name.toLowerCase().endsWith(".xlsx") && f.type !== XLSX_MIME) {
      toast.error("Only .xlsx files are accepted.");
      return;
    }
    if (f.size > MAX_BYTES) {
      toast.error(`File too large (max ${MAX_MB} MB).`);
      return;
    }
    setFile(f);
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    if (!file) {
      e.preventDefault();
      toast.error("Choose a .xlsx file first.");
      return;
    }
    setSubmitting(true);
    // The server action redirects on success / error.
  }

  return (
    <form
      action={uploadImportFile}
      onSubmit={onSubmit}
      className="space-y-3"
      encType="multipart/form-data"
    >
      <label
        className={cn(
          "relative flex cursor-pointer flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed bg-muted/30 px-6 py-10 text-center transition-colors hover:bg-muted/50",
          disabled && "pointer-events-none opacity-50",
          file && "border-primary/40 bg-primary/5",
        )}
      >
        <input
          type="file"
          name="file"
          accept=".xlsx"
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          onChange={(e) => pick(e.target.files?.[0] ?? null)}
          disabled={disabled || submitting}
        />
        {file ? (
          <>
            <FileSpreadsheet className="h-8 w-8 text-primary" />
            <div className="text-sm font-medium">{file.name}</div>
            <div className="text-xs text-muted-foreground">
              {(file.size / 1024).toFixed(0)} KB
            </div>
            <button
              type="button"
              className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
              onClick={(e) => {
                e.preventDefault();
                pick(null);
              }}
            >
              <X className="h-3 w-3" />
              Remove
            </button>
          </>
        ) : (
          <>
            <Upload className="h-8 w-8 text-muted-foreground" />
            <div className="text-sm font-medium">Drop your .xlsx here, or click to browse</div>
            <div className="text-xs text-muted-foreground">Max {MAX_MB} MB</div>
          </>
        )}
      </label>

      <div className="flex justify-end">
        <Button type="submit" disabled={disabled || !file || submitting}>
          {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
          Upload &amp; preview
        </Button>
      </div>
    </form>
  );
}
