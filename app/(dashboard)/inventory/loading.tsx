export default function InventoryLoading() {
  return (
    <div className="flex h-screen flex-col">
      <div className="border-b bg-background px-6 py-4">
        <div className="flex items-center justify-between">
          <div className="space-y-2">
            <div className="h-7 w-32 animate-pulse rounded bg-muted" />
            <div className="h-4 w-48 animate-pulse rounded bg-muted/60" />
          </div>
          <div className="flex gap-2">
            <div className="h-8 w-24 animate-pulse rounded bg-muted" />
            <div className="h-8 w-24 animate-pulse rounded bg-muted" />
          </div>
        </div>
      </div>

      <div className="border-b bg-background px-6 py-3">
        <div className="flex flex-wrap gap-2">
          <div className="h-9 w-80 animate-pulse rounded bg-muted" />
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-8 w-24 animate-pulse rounded bg-muted/60" />
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-hidden px-6 py-4">
        <div className="overflow-hidden rounded-md border bg-card">
          <div className="h-10 border-b bg-muted/40" />
          {Array.from({ length: 12 }).map((_, i) => (
            <div
              key={i}
              className="flex h-12 items-center gap-3 border-b px-3 last:border-b-0"
              style={{ animationDelay: `${i * 30}ms` }}
            >
              <div className="h-3.5 w-48 animate-pulse rounded bg-muted" />
              <div className="h-3.5 w-20 animate-pulse rounded bg-muted/70" />
              <div className="h-3.5 w-24 animate-pulse rounded bg-muted/70" />
              <div className="h-3.5 w-16 animate-pulse rounded bg-muted/70" />
              <div className="ml-auto h-5 w-10 animate-pulse rounded bg-muted/80" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
