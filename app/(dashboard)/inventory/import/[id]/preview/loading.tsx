export default function ImportPreviewLoading() {
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-8">
      <div className="space-y-2">
        <div className="h-7 w-48 animate-pulse rounded bg-muted" />
        <div className="h-4 w-72 animate-pulse rounded bg-muted/60" />
      </div>

      <div className="rounded-md border bg-card p-4">
        <div className="mb-3 h-4 w-40 animate-pulse rounded bg-muted/70" />
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-6 w-24 animate-pulse rounded bg-muted/60" />
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-md border bg-card">
        <div className="border-b bg-muted/40 px-4 py-3">
          <div className="h-4 w-40 animate-pulse rounded bg-muted/70" />
        </div>
        {Array.from({ length: 8 }).map((_, i) => (
          <div
            key={i}
            className="flex h-11 items-center gap-3 border-b px-3 last:border-b-0"
          >
            <div className="h-3.5 w-40 animate-pulse rounded bg-muted" />
            <div className="h-3.5 w-24 animate-pulse rounded bg-muted/70" />
            <div className="ml-auto h-3.5 w-16 animate-pulse rounded bg-muted/70" />
          </div>
        ))}
      </div>

      <p className="text-sm text-muted-foreground">Parsing file…</p>
    </div>
  );
}
