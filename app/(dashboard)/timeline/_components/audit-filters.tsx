"use client";

import { useState } from "react";
import { Calendar, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { AuditActionType, UserRole } from "@/lib/db/schema";
import { ACTION_LABELS, VISIBLE_ACTIONS_FOR_ROLE, type DateRangePreset } from "@/lib/audit/constants";
import { hasAnyAuditFilter } from "@/lib/audit/url-params";
import type { AuditUserOption } from "@/lib/audit/queries";
import { useAuditParams } from "./use-audit-params";

interface Props {
  role: UserRole;
  userOptions: AuditUserOption[];
}

const presetLabels: Record<DateRangePreset, string> = {
  today: "Today",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  month: "This month",
  custom: "Custom…",
};

export function AuditFilters({ role, userOptions }: Props) {
  const { current, update } = useAuditParams();

  const visibleActions = VISIBLE_ACTIONS_FOR_ROLE[role];

  function clearAll() {
    update({
      q: "",
      actions: [],
      users: [],
      range: null,
      from: null,
      to: null,
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <ActionFilter
        visibleActions={visibleActions}
        selected={current.actions}
        onChange={(next) => update({ actions: next })}
      />

      {role === "ADMIN" && userOptions.length > 0 && (
        <UserFilter
          options={userOptions}
          selected={current.users}
          onChange={(next) => update({ users: next })}
        />
      )}

      <DateRangeFilter
        current={{ range: current.range, from: current.from, to: current.to }}
        onChange={(next) => update(next)}
      />

      {hasAnyAuditFilter(current) && (
        <Button
          variant="ghost"
          size="sm"
          className="text-xs text-muted-foreground"
          onClick={clearAll}
        >
          Clear all
        </Button>
      )}
    </div>
  );
}

// ---------- Action multi-select ----------

function ActionFilter({
  visibleActions,
  selected,
  onChange,
}: {
  visibleActions: readonly AuditActionType[];
  selected: AuditActionType[];
  onChange: (next: AuditActionType[]) => void;
}) {
  function toggle(value: AuditActionType) {
    if (selected.includes(value)) onChange(selected.filter((v) => v !== value));
    else onChange([...selected, value]);
  }
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={cn("gap-2 font-normal", selected.length > 0 && "border-primary/50")}
        >
          <span className="text-muted-foreground">Action</span>
          {selected.length > 0 && (
            <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold leading-none text-primary-foreground">
              {selected.length}
            </span>
          )}
          <ChevronDown className="h-3.5 w-3.5 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-0" align="start">
        <div className="max-h-72 overflow-y-auto py-1">
          {visibleActions.map((a) => {
            const isChecked = selected.includes(a);
            return (
              <button
                key={a}
                type="button"
                onClick={() => toggle(a)}
                className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-sm hover:bg-accent"
              >
                <Checkbox checked={isChecked} tabIndex={-1} aria-hidden />
                <span className="truncate">{ACTION_LABELS[a]}</span>
                <span className="ml-auto text-[10px] font-mono uppercase text-muted-foreground">
                  {a}
                </span>
              </button>
            );
          })}
        </div>
        {selected.length > 0 && (
          <div className="border-t p-2">
            <Button variant="ghost" size="sm" className="w-full text-xs" onClick={() => onChange([])}>
              Clear {selected.length}
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

// ---------- User multi-select (ADMIN only) ----------

function UserFilter({
  options,
  selected,
  onChange,
}: {
  options: AuditUserOption[];
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  const [filter, setFilter] = useState("");

  const filtered = !filter.trim()
    ? options
    : options.filter((o) =>
        (o.name + " " + o.email).toLowerCase().includes(filter.toLowerCase()),
      );

  function toggle(id: string) {
    if (selected.includes(id)) onChange(selected.filter((v) => v !== id));
    else onChange([...selected, id]);
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={cn("gap-2 font-normal", selected.length > 0 && "border-primary/50")}
        >
          <span className="text-muted-foreground">User</span>
          {selected.length > 0 && (
            <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold leading-none text-primary-foreground">
              {selected.length}
            </span>
          )}
          <ChevronDown className="h-3.5 w-3.5 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-0" align="start">
        <div className="border-b p-2">
          <Input
            placeholder="Search users…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="h-8 text-sm"
          />
        </div>
        <div className="max-h-72 overflow-y-auto py-1">
          {filtered.length === 0 ? (
            <div className="px-3 py-6 text-center text-sm text-muted-foreground">No matches</div>
          ) : (
            filtered.map((o) => (
              <button
                key={o.id}
                type="button"
                onClick={() => toggle(o.id)}
                className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-sm hover:bg-accent"
              >
                <Checkbox checked={selected.includes(o.id)} tabIndex={-1} aria-hidden />
                <div className="min-w-0 flex-1">
                  <div className="truncate">
                    {o.name}
                    {!o.isActive && (
                      <span className="ml-1 text-xs text-muted-foreground">(disabled)</span>
                    )}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">{o.email}</div>
                </div>
              </button>
            ))
          )}
        </div>
        {selected.length > 0 && (
          <div className="border-t p-2">
            <Button
              variant="ghost"
              size="sm"
              className="w-full text-xs"
              onClick={() => onChange([])}
            >
              Clear {selected.length}
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

// ---------- Date range ----------

function DateRangeFilter({
  current,
  onChange,
}: {
  current: { range: DateRangePreset | null; from: string | null; to: string | null };
  onChange: (patch: {
    range?: DateRangePreset | null;
    from?: string | null;
    to?: string | null;
  }) => void;
}) {
  const active = !!current.range || !!current.from || !!current.to;
  const label = current.range
    ? presetLabels[current.range]
    : current.from || current.to
      ? `${current.from ?? "…"} → ${current.to ?? "…"}`
      : "Date";

  function pickPreset(p: DateRangePreset) {
    if (p === "custom") {
      onChange({ range: "custom" });
    } else {
      onChange({ range: p, from: null, to: null });
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={cn("gap-2 font-normal", active && "border-primary/50")}
        >
          <Calendar className="h-3.5 w-3.5 text-muted-foreground" />
          <span>{label}</span>
          <ChevronDown className="h-3.5 w-3.5 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        {(Object.keys(presetLabels) as DateRangePreset[]).map((p) => (
          <DropdownMenuItem
            key={p}
            onSelect={(e) => {
              e.preventDefault();
              pickPreset(p);
            }}
            className={cn(current.range === p && "bg-accent/60 font-medium")}
          >
            {presetLabels[p]}
          </DropdownMenuItem>
        ))}
        {current.range === "custom" && (
          <div className="space-y-2 border-t p-2">
            <div className="space-y-1">
              <Label className="text-xs">From</Label>
              <Input
                type="date"
                className="h-8"
                value={current.from ?? ""}
                max={current.to ?? undefined}
                onChange={(e) => onChange({ from: e.target.value || null })}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">To</Label>
              <Input
                type="date"
                className="h-8"
                value={current.to ?? ""}
                min={current.from ?? undefined}
                onChange={(e) => onChange({ to: e.target.value || null })}
              />
            </div>
          </div>
        )}
        {active && (
          <div className="border-t p-1">
            <Button
              variant="ghost"
              size="sm"
              className="w-full text-xs"
              onClick={() => onChange({ range: null, from: null, to: null })}
            >
              Clear date
            </Button>
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
