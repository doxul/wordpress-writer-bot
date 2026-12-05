export const AUTO_REFRESH_MS = 30_000;

// Replace only rows that were present when the request began. Local additions
// made while it was in flight must not disappear, nor should local deletions return.
export function reconcileRefresh<T extends { id: string }>(
  current: T[], baseline: T[], refreshed: T[],
): T[] {
  const before = new Map(baseline.map(row => [row.id, row]));
  const now = new Map(current.map(row => [row.id, row]));
  const result = refreshed.filter(row => !before.has(row.id) || now.has(row.id))
    .map(row => {
      const local = now.get(row.id);
      return local && local !== before.get(row.id) ? local : row;
    });
  const seen = new Set(result.map(row => row.id));
  for (const row of current) {
    if (!seen.has(row.id) && (!before.has(row.id) || row !== before.get(row.id))) result.push(row);
  }
  return result;
}

export function startAutoRefresh(
  refresh: () => Promise<void>,
  environment: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'> = document,
  events: Pick<Window, 'addEventListener' | 'removeEventListener'> = window,
) {
  let stopped = false;
  let running = false;
  const run = async () => {
    if (stopped || running || environment.visibilityState !== 'visible') return;
    running = true;
    try { await refresh(); }
    catch (error) { console.warn('Automatic refresh failed; will retry', error); }
    finally { running = false; }
  };
  const timer = setInterval(() => { void run(); }, AUTO_REFRESH_MS);
  environment.addEventListener('visibilitychange', run);
  events.addEventListener('focus', run);
  events.addEventListener('online', run);
  void run();
  return () => {
    stopped = true;
    clearInterval(timer);
    environment.removeEventListener('visibilitychange', run);
    events.removeEventListener('focus', run);
    events.removeEventListener('online', run);
  };
}