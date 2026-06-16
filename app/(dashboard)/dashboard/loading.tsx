export default function DashboardLoading() {
  return (
    <div className="container max-w-5xl py-8">
      <div className="mb-6">
        <div className="h-7 w-40 animate-pulse rounded bg-muted" />
        <div className="mt-2 h-4 w-56 animate-pulse rounded bg-muted" />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="h-28 animate-pulse rounded-lg border bg-muted/40" />
        ))}
      </div>
      <div className="mt-6 h-64 animate-pulse rounded-lg border bg-muted/40" />
    </div>
  );
}
