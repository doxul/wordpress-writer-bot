// Temporary infrastructure errors must never turn paid topics into failures.
export const MAX_TRANSIENT_RETRIES = 5;

const TRANSIENT = [
  /statement timeout/i, /canceling statement/i, /connection (reset|refused|terminated|closed)/i,
  /ECONNRESET/i, /ETIMEDOUT/i, /fetch failed/i, /network/i, /timed? ?out/i,
  /\b50[0234]\b/, /\b429\b/, /rate limit/i, /too many requests/i, /temporarily unavailable/i,
  /upstream/i, /socket hang up/i, /unexpected\s+(end of file|eof)\b/i,
];

export function isTransientError(msg: unknown): boolean {
  const s = String(msg ?? '');
  if (!s) return false;
  return TRANSIENT.some((r) => r.test(s));
}

/** 'retry' keeps topics untouched for the next pass; 'fail' records them visibly. */
export function transientAction(msg: unknown, retriesSoFar: number): 'retry' | 'fail' {
  return isTransientError(msg) && retriesSoFar < MAX_TRANSIENT_RETRIES ? 'retry' : 'fail';
}

export async function withTransientRetry<T>(fn: () => PromiseLike<T> | T, attempts = 3, baseMs = 1500): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try { return await fn(); } catch (e) {
      last = e;
      if (!isTransientError(e instanceof Error ? e.message : e) || i === attempts - 1) throw e;
      await new Promise((r) => setTimeout(r, baseMs * (i + 1)));
    }
  }
  throw last;
}
