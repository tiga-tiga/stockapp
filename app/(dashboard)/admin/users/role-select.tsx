"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { UserRole } from "@/lib/db/schema";

const options: { value: UserRole; label: string; hint: string }[] = [
  { value: "ADMIN", label: "Admin", hint: "Full access incl. user management" },
  { value: "EDITOR_FULL", label: "Editor (full)", hint: "Edit all product fields" },
  { value: "EDITOR_QUANTITY", label: "Editor (quantity)", hint: "Edit stock quantity only" },
  { value: "VIEWER", label: "Viewer", hint: "Read-only" },
];

export function RoleSelect({
  name,
  defaultValue,
  disabled,
}: {
  name: string;
  defaultValue?: UserRole;
  disabled?: boolean;
}) {
  return (
    <Select name={name} defaultValue={defaultValue} disabled={disabled}>
      <SelectTrigger>
        <SelectValue placeholder="Select a role" />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            <div className="flex flex-col">
              <span>{o.label}</span>
              <span className="text-xs text-muted-foreground">{o.hint}</span>
            </div>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
