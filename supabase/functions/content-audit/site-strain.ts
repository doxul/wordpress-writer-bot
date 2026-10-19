export const SLOW_SITE_MS = 5000;
export const STRAIN_PAUSE_MS = 60000;

/** True when CineNetWorth looks overloaded: throttled, unavailable, or slow. */
export const isSiteStrained = (status: number, elapsedMs: number) =>
  status === 429 || status === 503 || elapsedMs > SLOW_SITE_MS;
