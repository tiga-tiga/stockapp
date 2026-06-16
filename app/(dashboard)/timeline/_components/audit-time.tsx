"use client";

import { useEffect, useState } from "react";

/**
 * Renders an absolute time in the viewer's locale and timezone.
 * Defaults to ISO until hydration so SSR and CSR don't diverge.
 */
export function AuditTime({ iso, mode = "time" }: { iso: string; mode?: "time" | "day-header" | "full" }) {
  const [text, setText] = useState<string>(iso);

  useEffect(() => {
    const d = new Date(iso);
    if (mode === "time") setText(formatTime(d));
    else if (mode === "day-header") setText(formatDayHeader(d));
    else setText(formatFull(d));
  }, [iso, mode]);

  return <time dateTime={iso}>{text}</time>;
}

function formatTime(d: Date) {
  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}

function formatFull(d: Date) {
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}

function formatDayHeader(d: Date): string {
  const now = new Date();
  const startOfToday = new Date(now); startOfToday.setHours(0, 0, 0, 0);
  const startOfYesterday = new Date(startOfToday); startOfYesterday.setDate(startOfYesterday.getDate() - 1);
  const startOfWeek = new Date(startOfToday); startOfWeek.setDate(startOfWeek.getDate() - 6);
  const startOfYear = new Date(startOfToday.getFullYear(), 0, 1);

  if (d >= startOfToday) return "Today";
  if (d >= startOfYesterday) return "Yesterday";
  if (d >= startOfWeek) {
    return new Intl.DateTimeFormat(undefined, { weekday: "long", month: "short", day: "numeric" }).format(d);
  }
  if (d >= startOfYear) {
    return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(d);
  }
  return new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" }).format(d);
}

