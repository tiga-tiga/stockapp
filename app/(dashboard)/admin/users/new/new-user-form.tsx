"use client";

import { useActionState, useEffect } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RoleSelect } from "../role-select";
import { createUserAction, type ActionState } from "../actions";

export function NewUserForm() {
  const [state, formAction, pending] = useActionState<ActionState | undefined, FormData>(
    createUserAction,
    undefined,
  );

  useEffect(() => {
    if (state && !state.ok && !state.fieldErrors) toast.error(state.error);
  }, [state]);

  const err = (k: string) =>
    state && !state.ok ? state.fieldErrors?.[k] : undefined;

  return (
    <form action={formAction} className="space-y-5 max-w-xl">
      <div className="space-y-2">
        <Label htmlFor="name">Name</Label>
        <Input id="name" name="name" required disabled={pending} />
        {err("name") && <p className="text-sm text-destructive">{err("name")}</p>}
      </div>

      <div className="space-y-2">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" required disabled={pending} />
        {err("email") && <p className="text-sm text-destructive">{err("email")}</p>}
      </div>

      <div className="space-y-2">
        <Label htmlFor="password">Initial password</Label>
        <Input
          id="password"
          name="password"
          type="password"
          required
          minLength={8}
          disabled={pending}
        />
        <p className="text-xs text-muted-foreground">Minimum 8 characters.</p>
        {err("password") && <p className="text-sm text-destructive">{err("password")}</p>}
      </div>

      <div className="space-y-2">
        <Label htmlFor="role">Role</Label>
        <RoleSelect name="role" defaultValue="VIEWER" disabled={pending} />
        {err("role") && <p className="text-sm text-destructive">{err("role")}</p>}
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
          {pending ? "Creating..." : "Create user"}
        </Button>
        <Button asChild variant="outline" disabled={pending}>
          <Link href="/admin/users">Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
