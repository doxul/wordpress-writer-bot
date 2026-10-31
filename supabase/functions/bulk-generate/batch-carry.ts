// Sorts DeepInfra batch item failures so temporary ones (timeout, capacity,
// overload, rate limit, 5xx, expired/cancelled) are carried into the next
// batch instead of being dropped.

export type BatchFailureKind = 'transient' | 'content' | 'fatal';

export const MAX_CARRIES = 2;

const TRANSIENT = [
  'timeout', 'timed out', 'time out', 'deadline', 'capacity', 'overload', 'busy',
  'unavailable', 'rate limit', 'too many requests', 'try again', 'temporar',
  'expired', 'cancelled', 'canceled', 'connection reset', 'econnreset', 'gateway',
  'no output', 'internal server error', 'server error',
];
const CONTENT = ['json', 'unparseable', 'unreadable', 'empty', 'too short', 'malformed'];

export function classifyBatchFailure(error: string | null | undefined, statusCode?: number): BatchFailureKind {
  if (statusCode && (statusCode === 408 || statusCode === 429 || statusCode >= 500)) return 'transient';
  const m = String(error || '').toLowerCase();
  if (!m) return 'transient'; // no output and no reason: treat as a dropped request
  if (/\b(408|429|5\d\d)\b/.test(m)) return 'transient';
  if (TRANSIENT.some((t) => m.includes(t))) return 'transient';
  if (CONTENT.some((t) => m.includes(t))) return 'content';
  return 'fatal';
}

/** Should a topic that failed temporarily be put into the next batch? */
export function shouldCarry(kind: BatchFailureKind, carryCount: number): boolean {
  return kind === 'transient' && (Number(carryCount) || 0) < MAX_CARRIES;
}

/** Carried topics go first in the next batch, then new topics, no repeats. */
export function orderNextBatch<T extends { name: string }>(carried: T[], fresh: T[], handled: Set<string>, max: number): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const t of [...carried, ...fresh]) {
    if (seen.has(t.name) || handled.has(t.name)) continue;
    seen.add(t.name);
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}
