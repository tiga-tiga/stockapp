"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChevronDown, Download, Loader2, Plus, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { UserRole } from "@/lib/db/schema";
import { can } from "@/lib/auth/permissions";
import { useInventoryActions } from "./inventory-actions-provider";
import { exportInventoryToExcel } from "../import/export-action";

interface Props {
  role: UserRole;
}

export function ActionButtons({ role }: Props) {
  const { openCreate } = useInventoryActions();
  const searchParams = useSearchParams();
  const [isExporting, startExport] = useTransition();
  const [menuOpen, setMenuOpen] = useState(false);

  const canCreate = can(role, "product:create");
  const canImport = can(role, "inventory:import");
  const canExport = can(role, "inventory:export");
  const canEverything =
    role === "ADMIN" || role === "EDITOR_FULL"; // "Export everything" gate

  function runExport(includeDeactivated: boolean) {
    setMenuOpen(false);
    startExport(async () => {
      const res = await exportInventoryToExcel({
        searchParamsString: searchParams.toString(),
        includeDeactivated,
      });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      // Decode base64 → ArrayBuffer → Blob → download.
      const buffer = base64ToArrayBuffer(res.base64);
      const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = res.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(`Exported ${res.rowCount.toLocaleString()} rows.`);
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {canExport && (
        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" disabled={isExporting}>
              {isExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              Export
              <ChevronDown className="h-3.5 w-3.5 opacity-60" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuItem onSelect={() => runExport(false)}>
              Export current view
              <span className="ml-auto text-[10px] text-muted-foreground">filtered</span>
            </DropdownMenuItem>
            {canEverything && (
              <DropdownMenuItem onSelect={() => runExport(true)}>
                Export everything
                <span className="ml-auto text-[10px] text-muted-foreground">incl. deactivated</span>
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {canImport && (
        <Button asChild variant="outline" size="sm">
          <Link href="/inventory/import">
            <Upload className="h-4 w-4" />
            Import
          </Link>
        </Button>
      )}
      {canCreate && (
        <Button size="sm" onClick={openCreate}>
          <Plus className="h-4 w-4" />
          New
        </Button>
      )}
    </div>
  );
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const buf = new ArrayBuffer(bin.length);
  const view = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i++) view[i] = bin.charCodeAt(i);
  return buf;
}
