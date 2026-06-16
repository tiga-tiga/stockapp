/**
 * Postgres wire-protocol parameter cap, conservatively budgeted.
 *
 * The protocol caps a single query at 65,535 parameters. Once you add
 * Drizzle's WHERE / SET / generated columns, you don't actually get the full
 * 65k for the VALUES list. Budget 90% as a safety margin, then chunk.
 *
 * Default `hardCap` is 500 because:
 *  - Faster transaction commit per batch (shorter row-lock duration)
 *  - Lower per-batch driver memory
 *  - Reasonable progress granularity for logging
 *  - Comfortable margin under Vercel's serverless timeout
 */
const PG_MAX_PARAMS = 65535;
const SAFETY_MARGIN = 0.9;

/**
 * Largest batch size that won't blow the parameter budget for a given
 * params-per-row count. Clamped to `hardCap` (default 500).
 */
export function calcBatchSize(paramsPerRow: number, hardCap = 500): number {
  if (paramsPerRow <= 0) return hardCap;
  const protocolMax = Math.floor((PG_MAX_PARAMS * SAFETY_MARGIN) / paramsPerRow);
  return Math.max(1, Math.min(protocolMax, hardCap));
}

export interface BatchProgress {
  /** 1-based batch number. */
  batchIndex: number;
  /** Total batches across the whole `rows` input. */
  totalBatches: number;
  /** How many rows are in this batch. */
  chunkSize: number;
}

/**
 * Apply `fn` to chunks of `rows`, sized to stay under the Postgres parameter
 * cap for a query with `paramsPerRow` parameters per inserted/upserted row.
 * The chunks are applied sequentially (so each batch is awaited before the
 * next starts) — caller controls atomicity by wrapping the whole call in a
 * transaction.
 *
 * Pass an `onProgress` callback to emit logs / progress notifications per
 * batch. The callback receives 1-based indices; it's a no-op by default.
 */
export async function batched<T>(
  rows: T[],
  paramsPerRow: number,
  fn: (chunk: T[], progress: BatchProgress) => Promise<void>,
  opts: { hardCap?: number; onProgress?: (p: BatchProgress) => void } = {},
): Promise<void> {
  const size = calcBatchSize(paramsPerRow, opts.hardCap);
  const totalBatches = Math.max(1, Math.ceil(rows.length / size));
  for (let i = 0, batchIndex = 1; i < rows.length; i += size, batchIndex++) {
    const chunk = rows.slice(i, i + size);
    const progress: BatchProgress = {
      batchIndex,
      totalBatches,
      chunkSize: chunk.length,
    };
    opts.onProgress?.(progress);
    await fn(chunk, progress);
  }
}
