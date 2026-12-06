import { publicUrl } from './content.ts';

export class WordPressResponseError extends Error {
  constructor(public readonly status: number) {
    super(`WordPress refused request (${status}); nothing will be treated as a missing post`);
  }
}

/** Only canonical host aliases / HTTPS upgrades of the exact same REST endpoint may receive credentials. */
export function canonicalRestRedirect(current: URL, location: string): URL {
  const next = publicUrl(new URL(location, current).href);
  const host = (u: URL) => u.hostname.replace(/^www\./, '');
  if (host(next) !== host(current) || next.pathname !== current.pathname || next.search !== current.search || next.protocol !== 'https:') throw new Error('WordPress redirected outside the approved secure endpoint');
  return next;
}

export async function wordpressRequest(base: URL, auth: string, path: string, body?: unknown) {
  let url = new URL(`${base.href.replace(/\/$/, '')}/wp-json/wp/v2/${path}`);
  const signal = AbortSignal.timeout(10000);
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetch(url.href, { method: body ? 'POST' : 'GET', redirect: 'manual', signal, headers: { Authorization: auth, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    if ([301,302,303,307,308].includes(response.status)) {
      const location = response.headers.get('Location'); await response.body?.cancel();
      if (!location || attempt === 2) throw new Error('WordPress redirect could not be resolved safely');
      url = canonicalRestRedirect(url, location); continue;
    }
    if (!response.ok) { await response.body?.cancel(); throw new WordPressResponseError(response.status); }
    return response.json();
  }
  throw new Error('WordPress redirect limit exceeded');
}