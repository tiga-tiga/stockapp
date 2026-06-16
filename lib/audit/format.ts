/**
 * Pure formatting helpers for the timeline. No React, no hooks, no client-only
 * APIs — safe to import from both server components and client components.
 */

/**
 * Stable day bucket key (YYYY-MM-DD slice of the ISO string).
 *
 * Server renders the same date in UTC; client re-renders with local tz on
 * hydration. Using the UTC date keeps SSR/CSR markup identical, avoiding a
 * hydration mismatch. The visible header text is rendered separately by
 * `<AuditTime mode="day-header">` which re-formats in the viewer's tz.
 */
export function dayBucketKey(iso: string): string {
  return iso.slice(0, 10);
}
