import { publicUrl } from './content.ts';

export class WordPressResponseError extends Error {
  constructor(public readonly status: number) {
    super(`WordPress refused request (${status}); nothing will be treated as a missing post`);
  }
}

export class WordPressTimeoutError extends Error {
  constructor(write: boolean) {
    super(write ? 'WordPress took too long to confirm the update. Backup retained; Retry update will check the post before writing again.' : 'WordPress took too long to respond after a safe retry. Please scan this URL again.');
  }
}

const transient = (error: unknown) => error instanceof Error && ['TimeoutError', 'AbortError', 'TypeError'].includes(error.name);

/** Only canonical host aliases / HTTPS upgrades of the exact same REST endpoint may receive credentials. */
export function canonicalRestRedirect(current: URL, location: string): URL {
  const next = publicUrl(new URL(location, current).href);
  const host = (u: URL) => u.hostname.replace(/^www\./, '');
  if (host(next) !== host(current) || next.pathname !== current.pathname || next.search !== current.search || next.protocol !== 'https:') throw new Error('WordPress redirected outside the approved secure endpoint');
  return next;
}

/** Writes get a longer single attempt (large posts with cache/SEO plugins save slowly) but are never retried here. */
export async function wordpressRequest(base: URL, auth: string, path: string, body?: unknown, operationDeadline = Infinity, writeBudgetMs = 10000) {
  let url = new URL(`${base.href.replace(/\/$/, '')}/wp-json/wp/v2/${path}`);
  const write = body !== undefined;
  const deadline = Math.min(operationDeadline, Date.now() + (write ? writeBudgetMs : 18000));
  let retries = 0;
  for (let redirects = 0; redirects < 3;) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new WordPressTimeoutError(write);
    try {
    const signal = AbortSignal.timeout(write ? remaining : Math.min(10000, remaining));
    const response = await fetch(url.href, { method: write ? 'POST' : 'GET', redirect: 'manual', signal, headers: { Authorization: auth, 'Content-Type': 'application/json' }, ...(write ? { body: JSON.stringify(body) } : {}) });
    if ([301,302,303,307,308].includes(response.status)) {
      const location = response.headers.get('Location'); await response.body?.cancel();
      if (!location || redirects === 2) throw new Error('WordPress redirect could not be resolved safely');
      url = canonicalRestRedirect(url, location); redirects++; continue;
    }
    if (!write && [502,503,504].includes(response.status) && retries < 1 && Date.now() < deadline) {
      await response.body?.cancel(); retries++; continue;
    }
    if (!response.ok) { await response.body?.cancel(); throw new WordPressResponseError(response.status); }
    return await response.json();
    } catch (error) {
      if (!transient(error)) throw error;
      if (!write && retries < 1 && Date.now() < deadline) { retries++; continue; }
      throw new WordPressTimeoutError(write);
    }
  }
  throw new Error('WordPress redirect limit exceeded');
}