import { cn } from "@/lib/utils";

interface Props {
  value: number;
  className?: string;
}

/** Inline stock pill: red=0, amber=1–5, green=6+. */
export function StockBadge({ value, className }: Props) {
  const tone =
    value === 0
      ? "bg-red-50 text-red-700 border-red-200"
      : value <= 5
        ? "bg-amber-50 text-amber-700 border-amber-200"
        : "bg-emerald-50 text-emerald-700 border-emerald-200";
  return (
    <span
      className={cn(
        "inline-flex min-w-[2rem] items-center justify-center rounded-md border px-1.5 py-0.5 text-xs font-medium tabular-nums",
        tone,
        className,
      )}
    >
      {value}
    </span>
  );
}
