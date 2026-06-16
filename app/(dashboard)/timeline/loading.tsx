export default function TimelineLoading() {
  return (
    <div className="flex h-screen flex-col">
      <div className="border-b bg-background px-6 py-4">
        <div className="space-y-2">
          <div className="h-7 w-32 animate-pulse rounded bg-muted" />
          <div className="h-4 w-40 animate-pulse rounded bg-muted/60" />
        </div>
      </div>

      <div className="border-b bg-background px-6 py-3">
        <div className="flex flex-wrap gap-2">
          <div className="h-9 w-80 animate-pulse rounded bg-muted" />
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-8 w-24 animate-pulse rounded bg-muted/60" />
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-hidden px-6 py-4">
        <div className="overflow-hidden rounded-md border bg-card">
          <div className="h-8 border-b bg-muted/40" />
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="flex gap-3 border-b px-3 py-3 last:border-b-0">
              <div className="mt-1.5 h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-muted" />
              <div className="space-y-1.5">
                <div className="h-3.5 w-72 animate-pulse rounded bg-muted" />
                <div className="h-3 w-56 animate-pulse rounded bg-muted/60" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
