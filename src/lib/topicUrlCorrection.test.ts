import { test, expect, afterEach } from 'bun:test';
import { correctTopicUrl, assertSlugOnlyUpdate, slugRequest } from '../../supabase/functions/_shared/topic-url-correction';
import { nicheDuplicateVariants } from '../../supabase/functions/bulk-generate/duplicate-niche';

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
const site = { id: 'site-1', site_url: 'https://example.org', username: 'test', application_password: 'test' };
const original = { id: 42, slug: 'gifts-for-plumber', link: 'https://example.org/gifts-for-plumber/', status: 'publish', title: { raw: 'Gifts for Plumber' }, content: { raw: '<p>Keep this entire article.</p>' }, featured_media: 81 };
function database() {
  const tables: Record<string, any[]> = { topic_url_changes: [], wp_slug_cache: [{ site_id: site.id, slug: original.slug, wp_post_id: 42 }] };
  return { tables, from(table: string) {
    let op = 'read', payload: any, filters: [string, any][] = [];
    const q: any = {
      select() { return q; }, eq(k: string, v: any) { filters.push([k, v]); return q; },
      insert(data: any) { op = 'insert'; payload = data; return q; },
      update(data: any) { op = 'update'; payload = data; return q; },
      upsert(data: any) { op = 'upsert'; payload = data; return q; },
      delete() { op = 'delete'; return q; },
      maybeSingle() { return run(); }, single() { return run(); },
      then(resolve: any, reject: any) { return run().then(resolve, reject); },
    };
    async function run() {
      let rows = tables[table].filter(row => filters.every(([k, v]) => row[k] === v));
      if (op === 'insert') {
        if (tables[table].some(r => r.wp_post_id === payload.wp_post_id && r.new_slug === payload.new_slug)) return { data: null, error: { code: '23505' } };
        const row = { id: 'history-1', created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...payload };
        tables[table].push(row); rows = [row];
      } else if (op === 'update') rows.forEach(row => Object.assign(row, payload));
      else if (op === 'upsert') { tables[table].push(payload); rows = [payload]; }
      else if (op === 'delete') tables[table] = tables[table].filter(row => !rows.includes(row));
      return { data: rows[0] ?? null, error: null };
    }
    return q;
  } };
}
function wordpress({ collision = false, lostWriteResponse = false, badContent = false } = {}) {
  let post = structuredClone(original);
  const writes: any[] = [];
  globalThis.fetch = (async (input: any, init: any = {}) => {
    const url = new URL(String(input));
    if (!url.pathname.includes('/wp-json/')) return new Response(null, { status: 301, headers: { Location: 'https://example.org/gifts-for-plumbers/' } });
    if (init.method === 'POST') {
      const body = JSON.parse(init.body); writes.push(body); post.slug = body.slug; post.link = `https://example.org/${body.slug}/`;
      if (badContent) post.content.raw = 'changed';
      if (lostWriteResponse) throw new DOMException('Saved but timed out', 'TimeoutError');
      return Response.json(post);
    }
    if (/\/posts\/42$/.test(url.pathname)) return Response.json(post);
    const slug = url.searchParams.get('slug');
    if (collision && slug === 'gifts-for-plumbers') return Response.json([{ id: 99, slug }]);
    return Response.json(post.slug === slug ? [post] : []);
  }) as typeof fetch;
  return { writes, post: () => post };
}

test('bulk duplicate variants match plumber and plumbers without biography stripping', () => {
  expect(nicheDuplicateVariants('gifts for plumbers', 'gifts', s => s.replace(/ /g, '-'), () => ['wrong'])).toEqual(['gifts-for-plumbers', 'gifts-for-plumber', 'gift-for-plumbers', 'gift-for-plumber']);
});
test('a singular live match gets only a plural slug write and permanent history', async () => {
  const db = database(), wp = wordpress();
  const result = await correctTopicUrl(db, site, original.slug, 'gifts for plumbers', 'topics');
  expect(wp.writes).toEqual([{ slug: 'gifts-for-plumbers' }]);
  expect(wp.post().content.raw).toBe('<p>Keep this entire article.</p>');
  expect(wp.post().title.raw).toBe('Gifts for Plumber');
  expect(wp.post().featured_media).toBe(81);
  expect(result.redirectVerified).toBe(true);
  expect(db.tables.topic_url_changes[0].status).toBe('applied');
  expect(db.tables.topic_url_changes[0].old_url).toBe('https://example.org/gifts-for-plumber/');
  expect(db.tables.topic_url_changes[0].new_url).toBe('https://example.org/gifts-for-plumbers/');
  expect(db.tables.wp_slug_cache.map(r => r.slug)).toEqual(['gifts-for-plumbers']);
});
test('existing plural is kept with no WordPress write', async () => {
  const db = database(), wp = wordpress();
  expect(await correctTopicUrl(db, site, 'gifts-for-plumbers', 'gifts for plumber', 'bulk')).toEqual({ changed: false });
  expect(wp.writes).toEqual([]);
});
test('an occupied plural URL is never renamed into a -2 slug', async () => {
  const db = database(), wp = wordpress({ collision: true });
  expect(await correctTopicUrl(db, site, original.slug, 'gifts for plumbers', 'bulk')).toEqual({ changed: false, collision: true });
  expect(wp.writes).toEqual([]);
});
test('lost write response is confirmed by read-back without writing twice', async () => {
  const db = database(), wp = wordpress({ lostWriteResponse: true });
  expect((await correctTopicUrl(db, site, original.slug, 'gifts for plumbers', 'topics')).changed).toBe(true);
  expect(wp.writes.length).toBe(1);
  expect(db.tables.topic_url_changes[0].status).toBe('applied');
});
test('retry recovers a saved URL from the durable original snapshot without a second write', async () => {
  const db = database(), wp = wordpress();
  await correctTopicUrl(db, site, original.slug, 'gifts for plumbers', 'topics');
  db.tables.topic_url_changes[0].status = 'failed';
  expect((await correctTopicUrl(db, site, original.slug, 'gifts for plumbers', 'topics')).changed).toBe(true);
  expect(wp.writes.length).toBe(1);
  expect(db.tables.topic_url_changes.length).toBe(1);
});
test('article mutation is a visible verification failure, not an applied correction', async () => {
  const db = database(); wordpress({ badContent: true });
  await expect(correctTopicUrl(db, site, original.slug, 'gifts for plumbers', 'topics')).rejects.toThrow('without article changes');
  expect(db.tables.topic_url_changes[0].status).toBe('failed');
});
test('verification protects status, title and featured image', () => {
  for (const changed of [{ status: 'draft' }, { title: { raw: 'Other' } }, { featured_media: 0 }]) expect(() => assertSlugOnlyUpdate(original, { ...original, slug: 'gifts-for-plumbers', ...changed }, 'gifts-for-plumbers')).toThrow();
});
test('canonical redirects may not forward credentials to another host', async () => {
  const visited: string[] = [];
  globalThis.fetch = (async (url: any) => { visited.push(String(url)); return new Response(null, { status: 301, headers: { location: 'https://attacker.example/wp-json/wp/v2/posts' } }); }) as typeof fetch;
  await expect(slugRequest('https://example.org', 'Basic test', 'posts')).rejects.toThrow('Unsafe');
  expect(visited.length).toBe(1);
});
