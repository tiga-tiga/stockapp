"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Pencil, Power } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatDate } from "@/lib/utils";
import type { UserRole } from "@/lib/db/schema";
import { deleteUserAction } from "./actions";

export interface UserRow {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
}

const roleLabels: Record<UserRole, string> = {
  ADMIN: "Admin",
  EDITOR_FULL: "Editor (full)",
  EDITOR_QUANTITY: "Editor (quantity)",
  VIEWER: "Viewer",
};

const roleVariants: Record<UserRole, "default" | "secondary" | "outline"> = {
  ADMIN: "default",
  EDITOR_FULL: "secondary",
  EDITOR_QUANTITY: "secondary",
  VIEWER: "outline",
};

export function UsersTable({
  rows,
  currentUserId,
}: {
  rows: UserRow[];
  currentUserId: string;
}) {
  const [pendingDelete, setPendingDelete] = useState<UserRow | null>(null);
  const [isPending, startTransition] = useTransition();

  function confirmDisable() {
    if (!pendingDelete) return;
    const target = pendingDelete;
    startTransition(async () => {
      const res = await deleteUserAction(target.id);
      if (res.ok) {
        toast.success(res.message ?? "User disabled.");
        setPendingDelete(null);
      } else {
        toast.error(res.error);
      }
    });
  }

  const onlySelf =
    rows.length === 1 && rows[0]?.id === currentUserId;

  return (
    <>
      {onlySelf && (
        <div className="mb-4 rounded-md border border-dashed bg-muted/30 px-4 py-3 text-sm text-muted-foreground">
          You&apos;re the only user. Use{" "}
          <Link href="/admin/users/new" className="font-medium text-foreground hover:underline">
            Add user
          </Link>{" "}
          to invite teammates.
        </div>
      )}
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Created</TableHead>
              <TableHead className="w-[140px] text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-center text-muted-foreground py-10">
                  No users yet.
                </TableCell>
              </TableRow>
            ) : (
              rows.map((u) => {
                const isSelf = u.id === currentUserId;
                return (
                  <TableRow key={u.id}>
                    <TableCell className="font-medium">
                      {u.name}
                      {isSelf && (
                        <span className="ml-2 text-xs text-muted-foreground">(you)</span>
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{u.email}</TableCell>
                    <TableCell>
                      <Badge variant={roleVariants[u.role]}>{roleLabels[u.role]}</Badge>
                    </TableCell>
                    <TableCell>
                      {u.isActive ? (
                        <Badge variant="success">Active</Badge>
                      ) : (
                        <Badge variant="warning">Disabled</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {formatDate(u.createdAt)}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button
                          asChild
                          variant="ghost"
                          size="icon"
                          aria-label={`Edit ${u.name}`}
                        >
                          <Link href={`/admin/users/${u.id}/edit`}>
                            <Pencil className="h-4 w-4" />
                          </Link>
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Disable ${u.name}`}
                          disabled={isSelf || !u.isActive}
                          onClick={() => setPendingDelete(u)}
                          title={
                            isSelf
                              ? "You cannot disable your own account"
                              : !u.isActive
                                ? "Already disabled"
                                : "Disable user"
                          }
                        >
                          <Power className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog
        open={!!pendingDelete}
        onOpenChange={(open) => !open && setPendingDelete(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Disable user?</DialogTitle>
            <DialogDescription>
              {pendingDelete && (
                <>
                  <strong>{pendingDelete.name}</strong> ({pendingDelete.email}) will
                  no longer be able to sign in. You can re-enable them later from the
                  edit page. Their audit history is preserved.
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setPendingDelete(null)}
              disabled={isPending}
            >
              Cancel
            </Button>
            <Button variant="destructive" onClick={confirmDisable} disabled={isPending}>
              {isPending ? "Disabling..." : "Disable"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
