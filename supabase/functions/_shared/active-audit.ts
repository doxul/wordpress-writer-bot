export const ACTIVE_STATUSES = ['publish', 'future'] as const;
export const isActivePost = (status: string) => ACTIVE_STATUSES.some((s) => s === status);

export async function fetchActivePage(siteUrl: string, auth: string, page: number) {
  const url = new URL(`${siteUrl.replace(/\/+$/, '')}/wp-json/wp/v2/posts`);
  url.search = new URLSearchParams({ status: ACTIVE_STATUSES.join(','), page: String(page), per_page: '100', orderby: 'id', order: 'asc', _fields: 'id,slug,status,title,link' }).toString();
  const response = await fetch(url, { headers: { Authorization: auth, Accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error(`WordPress inventory [${response.status}]: ${(await response.text()).slice(0, 350)}`);
  const posts = await response.json();
  if (!Array.isArray(posts) || posts.some((p) => !Number.isInteger(p.id) || !p.slug || !isActivePost(p.status))) throw new Error('WordPress returned an invalid active-post inventory');
  const totalPages = Number(response.headers.get('X-WP-TotalPages'));
  if (!Number.isFinite(totalPages) || totalPages < 0) throw new Error('WordPress pagination header missing');
  return { posts, done: page >= totalPages };
}