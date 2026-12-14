import { test, expect, afterEach } from 'bun:test';
import { consolidateTopicUrls, pickKeeper, restoreMergedUrl } from '../../supabase/functions/_shared/topic-url-merge';

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
const site = { id: 'site-1', site_url: 'https://example.org', username: 'test', application_password: 'test' };
const make = (id: number, slug: string) => ({ id, slug, link: `https://example.org/${slug}/`, status: 'publish', title: { raw: `Post ${id}` }, content: { raw: `<p>Article ${id}</p>` }, featured_media: id });
function database() {
  const tables: Record<string, any[]> = { topic_url_changes: [], wp_slug_cache: [] };
  let n = 0;
  return { tables, from(table: string) {
    let op = 'read', payload: any; const filters: ((r: any) => boolean)[] = [];
    const q: any = {
      select() { return q; }, eq(k: string, v: any) { filters.push(r => r[k] === v); return q; }, in(k: string, v: any[]) { filters.push(r => v.includes(r[k])); return q; },
      insert(d: any) { op = 'insert'; payload = d; return q; }, update(d: any) { op = 'update'; payload = d; return q; },
      upsert(d: any) { op = 'upsert'; payload = d; return q; }, delete() { op = 'delete'; return q; },
      maybeSingle() { return run().then(r => ({ data: r.data[0] ?? null, error: r.error })); },
      then(resolve: any, reject: any) { return run().then(resolve, reject); },
    };
    async function run() {
      let rows = tables[table].filter(r => filters.every(f => f(r)));
      if (op === 'insert') { const row = { id: `h${++n}`, ...payload }; tables[table].push(row); rows = [row]; }
      else if (op === 'update') rows.forEach(r => Object.assign(r, payload));
      else if (op === 'upsert') { tables[table] = tables[table].filter(r => r.slug !== payload.slug); tables[table].push(payload); rows = [payload]; }
      else if (op === 'delete') tables[table] = tables[table].filter(r => !rows.includes(r));
      return { data: rows, error: null };
    }
    return q;
  } };
}
// Mimics WordPress: a published post remembers every URL it held and redirects it; private posts do not.
function wordpress(posts: any[]) {
  const oldSlugs = new Map<string, number>(); const writes: any[] = [];
  globalThis.fetch = (async (input: any, init: any = {}) => {
    const url = new URL(String(input));
    if (!url.pathname.includes('/wp-json/')) {
      const slug = url.pathname.replace(/\//g, '');
      const live = posts.find(p => p.slug === slug && p.status === 'publish');
      if (live) return new Response('ok');
      const owner = posts.find(p => p.id === oldSlugs.get(slug));
      return owner ? new Response(null, { status: 301, headers: { Location: owner.link } }) : new Response(null, { status: 404 });
    }
    const one = url.pathname.match(/\/posts\/(\d+)$/);
    if (one) {
      const post = posts.find(p => p.id === +one[1]);
      if (init.method === 'POST') {
        const body = JSON.parse(init.body); writes.push({ id: post.id, ...body });
        if (body.status) post.status = body.status;
        if (body.slug && body.slug !== post.slug) { if (post.status === 'publish') oldSlugs.set(post.slug, post.id); oldSlugs.delete(body.slug); post.slug = body.slug; post.link = `https://example.org/${body.slug}/`; }
      }
      return Response.json(post);
    }
    const slugs = (url.searchParams.get('slug') || '').split(',');
    return Response.json(posts.filter(p => slugs.includes(p.slug)));
  }) as typeof fetch;
  return { writes, posts, opens: async (slug: string) => { const r = await fetch(`https://example.org/${slug}/`, { redirect: 'manual' }); return r.headers.get('location') ?? r.status; } };
}

test('the plural post is kept; otherwise the closest spelling, then the oldest', () => {
  expect(pickKeeper([make(1, 'gift-for-doctor'), make(2, 'gifts-for-doctors')], 'gifts-for-doctors').id).toBe(2);
  expect(pickKeeper([make(1, 'gift-for-doctor'), make(2, 'gift-for-doctors'), make(3, 'gifts-for-doctor')], 'gifts-for-doctors').id).toBe(2);
  expect(pickKeeper([make(5, 'gift-for-doctor'), make(4, 'gift-for-doctor')], 'gifts-for-doctors').id).toBe(4);
});
test('three non-plural posts all end up opening "gifts-for-doctors"', async () => {
  const db = database(), wp = wordpress([make(1, 'gift-for-doctors'), make(2, 'gifts-for-doctor'), make(3, 'gift-for-doctor')]);
  let result: any, calls = 0;
  do { result = await consolidateTopicUrls(db, site, 'gifts for doctors', 'topics'); calls++; } while (result.more && calls < 5);
  await consolidateTopicUrls(db, site, 'gifts for doctors', 'topics');
  const live = wp.posts.filter(p => p.status === 'publish');
  expect(live.map(p => p.slug)).toEqual(['gifts-for-doctors']);
  for (const slug of ['gift-for-doctors', 'gifts-for-doctor', 'gift-for-doctor']) expect(await wp.opens(slug)).toBe('https://example.org/gifts-for-doctors/');
  expect(wp.posts.filter(p => p.status === 'private').length).toBe(2);
  for (const p of wp.posts) expect(p.content.raw).toBe(`<p>Article ${p.id}</p>`);
  expect(db.tables.topic_url_changes.filter(r => r.kind === 'merge' && r.status === 'applied').length).toBe(2);
});
test('an existing plural post is kept and the singular one redirects to it', async () => {
  const db = database(), wp = wordpress([make(1, 'gifts-for-mom'), make(2, 'gifts-for-moms')]);
  const result: any = await consolidateTopicUrls(db, site, 'gifts for moms', 'topics');
  expect(result.merged).toBe(true); expect(result.redirectVerified).toBe(true);
  expect(wp.posts[1]).toMatchObject({ slug: 'gifts-for-moms', status: 'publish' });
  expect(wp.posts[0].status).toBe('private');
  expect(await wp.opens('gifts-for-mom')).toBe('https://example.org/gifts-for-moms/');
});
test('a merged duplicate can be restored to its original URL', async () => {
  const db = database(), wp = wordpress([make(1, 'gifts-for-mom'), make(2, 'gifts-for-moms')]);
  await consolidateTopicUrls(db, site, 'gifts for moms', 'topics');
  await restoreMergedUrl(db, site, db.tables.topic_url_changes[0].id);
  expect(wp.posts[0]).toMatchObject({ slug: 'gifts-for-mom', status: 'publish' });
  expect(await wp.opens('gifts-for-mom')).toBe(200);
  expect(db.tables.topic_url_changes[0].status).toBe('restored');
});
test('a single plural post is left alone', async () => {
  const db = database(), wp = wordpress([make(2, 'gifts-for-moms')]);
  expect(await consolidateTopicUrls(db, site, 'gift for mom', 'topics')).toEqual({ changed: false });
  expect(wp.writes).toEqual([]);
});
