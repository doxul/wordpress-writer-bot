export function normalizeWpUrl(raw: string): string {
  const url = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
  if (url.hostname === 'powernetworth.com') url.hostname = 'www.powernetworth.com';
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/`;
  url.search = '';
  url.hash = '';
  return url.toString();
}

export async function fetchWpPage(wpUrl: string, credentials: string, page: number) {
  const url = `${wpUrl}wp-json/wp/v2/posts?status=publish,future,draft,pending,private&_fields=id,slug,status&per_page=100&page=${page}`;
  const resp = await fetch(url, {
    headers: {
      Authorization: `Basic ${credentials}`,
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(8000),
  });
  const body = await resp.json().catch(() => null);
  if (resp.status === 400 && body?.code === 'rest_post_invalid_page_number') {
    return { posts: [], totalEstimated: 0, status: 400 };
  }
  if (!resp.ok) {
    throw new Error(`WordPress page ${page} returned HTTP ${resp.status}${resp.status === 403 ? '; the site firewall is blocking requests. Allow the WordPress REST API for this connection.' : ''}`);
  }
  if (!Array.isArray(body)) throw new Error(`WordPress page ${page} did not return a post list`);
  return { posts: body, totalEstimated: Number(resp.headers.get('X-WP-Total')) || 0, status: resp.status };
}