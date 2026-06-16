"use client";

import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useSearchParamsUpdater } from "./use-search-params-updater";

const DEBOUNCE_MS = 300;

export function SearchBox() {
  const { current, update } = useSearchParamsUpdater();
  const [value, setValue] = useState(current.q);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Keep local state in sync if the URL changes externally (back button, etc.)
  useEffect(() => {
    setValue(current.q);
  }, [current.q]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  function onChange(next: string) {
    setValue(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (next !== current.q) update({ q: next });
    }, DEBOUNCE_MS);
  }

  function clear() {
    setValue("");
    if (timer.current) clearTimeout(timer.current);
    update({ q: "" });
  }

  return (
    <div className="relative max-w-md flex-1">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Search by name, SAVANNA BARCODE, GL BARCODE, GL BARCODE 2, vendor code..."
        className="pl-9 pr-9"
        aria-label="Search inventory"
      />
      {value && (
        <button
          type="button"
          onClick={clear}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
          aria-label="Clear search"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
