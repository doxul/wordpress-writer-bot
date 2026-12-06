export function amazonHost(host: string): boolean {
  return host === 'amazon.com' || host.endsWith('.amazon.com') || shortHost(host);
}

function shortHost(host: string): boolean {
  return ['amzn.to', 'a.co', 'link.amazon', 'amzlinks.in'].includes(host);
}

/** Preserve campaign identifiers while replacing every source tag with the site's tag. */
export function creatorAffiliateUrl(input: string, asin: string, siteTag: string): string {
  const parsed = parseCreatorLine(input);
  const url = new URL(parsed.asin === asin.toUpperCase() && parsed.url ? parsed.url : `https://www.amazon.com/dp/${asin.toUpperCase()}`);
  if (siteTag.trim()) url.searchParams.set('tag', siteTag.trim());
  return url.href;
}

export function parseCreatorLine(input: string): { asin?: string; url?: string; error?: string } {
  const text = input.trim();
  if (/^[A-Z0-9]{10}$/i.test(text)) return { asin: text.toUpperCase() };
  try {
    const url = new URL(text);
    if (url.protocol !== 'https:' || !amazonHost(url.hostname) || url.username || url.password || url.port) return { error: 'Use a US Amazon HTTPS product link or ASIN' };
    const match = url.pathname.match(/\/(?:dp|gp\/product|product)\/([A-Z0-9]{10})(?:\/|$)/i);
    if (match) return { asin: match[1].toUpperCase(), url: url.href };
    if (shortHost(url.hostname)) return { url: url.href };
    return { error: 'No product ASIN in link' };
  } catch { return { error: 'Invalid link or ASIN' }; }
}

export async function resolveCreatorLine(input: string, fetcher: (url: string, init?: RequestInit) => Promise<Response> = fetch) {
  let parsed = parseCreatorLine(input);
  const deadline = Date.now() + 12000;
  for (let hop = 0; hop < 5 && !parsed.asin && parsed.url && !parsed.error; hop++) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return { error: 'Short link timed out; use the full product link' };
    const response = await fetcher(parsed.url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(Math.min(6000, remaining)) });
    await response.body?.cancel();
    const location = response.headers.get('location');
    if (!location || response.status < 300 || response.status >= 400) return { error: 'Short link did not resolve to a product' };
    const next = new URL(location, parsed.url);
    // Some Amazon redirects use HTTP; upgrade only allowlisted destinations before fetching.
    if (next.protocol === 'http:' && amazonHost(next.hostname)) next.protocol = 'https:';
    parsed = parseCreatorLine(next.href);
  }
  return parsed.asin ? parsed : { error: parsed.error || 'Too many redirects' };
}