"use client";

import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RoleSelect } from "../../role-select";
import { updateUserAction, type ActionState } from "../../actions";
import type { UserRole } from "@/lib/db/schema";

interface Props {
  userId: string;
  initial: {
    name: string;
    email: string;
    role: UserRole;
    isActive: boolean;
  };
  isSelf: boolean;
}

export function EditUserForm({ userId, initial, isSelf }: Props) {
  const boundAction = updateUserAction.bind(null, userId);
  const [state, formAction, pending] = useActionState<ActionState | undefined, FormData>(
    boundAction,
    undefined,
  );
  const [isActive, setIsActive] = useState(initial.isActive);

  useEffect(() => {
    if (!state) return;
    if (state.ok) toast.success(state.message ?? "Saved.");
    else if (!state.fieldErrors) toast.error(state.error);
  }, [state]);

  const err = (k: string) =>
    state && !state.ok ? state.fieldErrors?.[k] : undefined;

  return (
    <form action={formAction} className="space-y-5 max-w-xl">
      <div className="space-y-2">
        <Label htmlFor="name">Name</Label>
        <Input id="name" name="name" defaultValue={initial.name} required disabled={pending} />
        {err("name") && <p className="text-sm text-destructive">{err("name")}</p>}
      </div>

      <div className="space-y-2">
        <Label>Email</Label>
        <Input value={initial.email} disabled readOnly />
        <p className="text-xs text-muted-foreground">
          Email cannot be changed. Create a new account if needed.
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="role">Role</Label>
        <RoleSelect
          name="role"
          defaultValue={initial.role}
          disabled={pending || isSelf}
        />
        {isSelf && (
          <p className="text-xs text-muted-foreground">
            You cannot change your own role.
          </p>
        )}
        {err("role") && <p className="text-sm text-destructive">{err("role")}</p>}
      </div>

      <div className="space-y-2">
        <Label htmlFor="isActive">Status</Label>
        <Select
          value={isActive ? "true" : "false"}
          onValueChange={(v) => setIsActive(v === "true")}
          disabled={pending || isSelf}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="true">Active</SelectItem>
            <SelectItem value="false">Disabled</SelectItem>
          </SelectContent>
        </Select>
        <input type="hidden" name="isActive" value={String(isActive)} />
        {isSelf && (
          <p className="text-xs text-muted-foreground">
            You cannot disable your own account.
          </p>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor="password">Reset password (optional)</Label>
        <Input
          id="password"
          name="password"
          type="password"
          placeholder="Leave blank to keep current password"
          minLength={8}
          disabled={pending}
        />
        {err("password") && <p className="text-sm text-destructive">{err("password")}</p>}
      </div>

      {state && !state.ok && !state.fieldErrors && (
        <div
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {state.error}
        </div>
      )}

      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving..." : "Save changes"}
        </Button>
        <Button asChild variant="outline" disabled={pending}>
          <Link href="/admin/users">Back</Link>
        </Button>
      </div>
    </form>
  );
}
