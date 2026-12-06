import { test, expect, mock } from 'bun:test';
const userId = '00000000-0000-4000-8000-000000000010';
const siteId = '00000000-0000-4000-8000-000000000011';
const productId = '00000000-0000-4000-8000-000000000012';
const original = '<p>Keep intro</p><div class="product-block-flex">Keep existing product</div><p>Keep conclusion</p>';
const wpPost: any = { id: 321, title: { raw: 'Gifts for men' }, slug: 'gifts-for-men', link: 'https://browensgifts.com/gifts-for-men/', date: '2026-01-01T00:00:00', date_gmt: '2026-01-01T00:00:00', featured_media: 80, author: 5, status: 'publish', content: { raw: original } };
const campaign = { user_id: userId, commission_pct: 50, starts_at: '2026-01-01', ends_at: '2099-01-01', archived: false, site_ids: [siteId] };
const product = { id: productId, asin: 'B0DRV8Q9NF', title: 'OLEVS Men Watch', image_url: 'https://m.media-amazon.com/watch.jpg', affiliate_url: 'https://www.amazon.com/dp/B0DRV8Q9NF?tag=old-20&campaignId=accepted', audience_tags: ['men'], keywords: ['watch'], active: true, commission_pct: null, ends_at: null, use_count: 0, features: ['Stainless steel case'], campaign };
const db: Record<string, any[]> = { wordpress_sites: [{ id: siteId, user_id: userId, site_url: 'https://browensgifts.com/', name: 'Browens', username: 'test-only', application_password: 'not-a-real-password', amazon_affiliate_tag: 'sologifts0f-20' }], creator_campaign_products: [product], creator_post_insertions: [], posts: [], creator_product_uses: [] };
let nextId = 100;
let siteVisible = true;
let campaignVisible = true;
function query(table: string, callerScoped = false) {
 let action = 'select', values: any, one = false; const filters: ((r: any) => boolean)[] = [];
 const q: any = {
  select() { return q; }, eq(k: string, v: any) { filters.push(r => k === 'campaign.user_id' ? r.campaign.user_id === v : r[k] === v); return q; }, in(k: string, v: any[]) { filters.push(r => v.includes(r[k])); return q; }, order() { return q; }, limit() { return q; },
  single() { one = true; return q; }, maybeSingle() { one = true; return q; },
  insert(v: any) { action = 'insert'; values = v; return q; }, update(v: any) { action = 'update'; values = v; return q; }, upsert(v: any) { action = 'upsert'; values = v; return q; }, delete() { action = 'delete'; return q; },
  then(resolve: any, reject: any) { return Promise.resolve().then(() => {
   let found = db[table].filter(r => (!callerScoped || table !== 'wordpress_sites' || siteVisible) && (!callerScoped || table !== 'creator_campaign_products' || campaignVisible) && filters.every(f => f(r)));
   if (action === 'insert') { const row = { id: `00000000-0000-4000-8000-${String(nextId++).padStart(12,'0')}`, status: 'ready', created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...values }; db[table].push(row); found = [row]; }
   if (action === 'update') for (const r of found) Object.assign(r, values);
   if (action === 'upsert' && !db[table].some(r => r.product_id === values.product_id && r.post_id === values.post_id)) { db[table].push(values); found = [values]; }
   if (action === 'delete') db[table] = db[table].filter(r => !found.includes(r));
   return { data: one ? found[0] || null : found, error: null };
  }).then(resolve, reject); }
 }; return q;
}
mock.module('npm:@supabase/supabase-js@2', () => ({ createClient: (_url: string, _key: string, options?: any) => ({ auth: { getUser: async (token: string) => ({ data: { user: token === 'test-session' ? { id: userId } : null }, error: null }) }, from: (table: string) => {
 const scoped = !!options;
 if (scoped) expect(options.global.headers.Authorization).toBe('Bearer test-session');
 return query(table, scoped);
} }) }));
mock.module('npm:@supabase/supabase-js@2/cors', () => ({ corsHeaders: { 'Access-Control-Allow-Origin': '*' } }));
mock.module('npm:zod@3', () => ({ z: require('zod').z }));
let liveAvailable = true;
mock.module('../_shared/amazon-creators.ts', () => ({ creatorsGetItems: async () => liveAvailable ? [{ asin: product.asin, title: product.title, imageUrl: product.image_url, detailPageUrl: product.affiliate_url, features: product.features, available: true }] : [] }));
let handler: (r: Request) => Promise<Response>;
(globalThis as any).Deno = { env: { get: () => 'test-only' }, serve: (h: any) => { handler = h; } };
const wpWrites: any[] = [];
let lookupEmpty = false; let wpReads = 0; let lookupStatus = 200;
let readTimeouts = 0; let writeTimeoutAfterSave = false; let writeTimeoutBeforeSave = false;
(globalThis as any).fetch = async (url: string, init: any) => {
 wpReads++;
 expect(url.startsWith('https://browensgifts.com/wp-json/wp/v2/posts')).toBe(true);
 if (init.method !== 'POST' && readTimeouts > 0) { readTimeouts--; throw new DOMException('Signal timed out.', 'TimeoutError'); }
 if (lookupStatus !== 200) return Response.json({ error: 'test response' }, { status: lookupStatus });
 if (init.method === 'POST' && writeTimeoutBeforeSave) { wpWrites.push(JSON.parse(init.body)); throw new DOMException('Signal timed out.', 'TimeoutError'); }
 if (init.method === 'POST') { const body = JSON.parse(init.body); wpWrites.push(body); wpPost.content.raw = body.content; if (writeTimeoutAfterSave) throw new DOMException('Signal timed out.', 'TimeoutError'); }
 return Response.json(url.includes('posts?') ? (lookupEmpty ? [] : [wpPost]) : wpPost);
};
await import('./index.ts');
async function call(body: any, token = 'test-session') { const r = await handler(new Request('https://local.test', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })); return { status: r.status, body: await r.json() }; }
test('complete scan, approved prepend, retry and restore preserve originals and record one appearance', async () => {
 const scan = await call({ action: 'scan', url: wpPost.link }); expect(scan.status).toBe(200); expect(wpWrites).toHaveLength(0); expect(scan.body.product.commission).toBe(50);
 const applied = await call({ action: 'apply', id: scan.body.id }); expect(applied.body.status).toBe('applied'); expect(wpWrites).toHaveLength(1); expect(Object.keys(wpWrites[0])).toEqual(['content']); expect(wpPost.content.raw).toContain('Keep existing product'); expect(db.creator_product_uses).toHaveLength(1);
 const repeat = await call({ action: 'apply', id: scan.body.id }); expect(repeat.body.status).toBe('applied'); expect(wpWrites).toHaveLength(1); expect(db.creator_product_uses).toHaveLength(1);
 const restored = await call({ action: 'restore', id: scan.body.id }); expect(restored.body.status).toBe('restored'); expect(wpPost.content.raw).toBe(original); expect(db.creator_product_uses).toHaveLength(0); expect(wpPost.slug).toBe('gifts-for-men'); expect(wpPost.featured_media).toBe(80); expect(wpPost.author).toBe(5);
});
test('an unuploaded ID and an invalid session cannot write posts', async () => { const before = wpWrites.length; expect((await call({ action: 'apply', id: '00000000-0000-4000-8000-000000000099' }, 'wrong')).status).toBe(401); expect(wpWrites).toHaveLength(before); });
test('scan recovers a temporary read timeout and an exhausted timeout creates no backup', async () => {
 const before = wpWrites.length;
 readTimeouts = 1;
 expect((await call({ action: 'scan', url: wpPost.link })).body.status).toBe('ready');
 const backups = db.creator_post_insertions.length;
 readTimeouts = 2;
 const failed = await call({ action: 'scan', url: wpPost.link });
 expect(failed.status).toBe(504); expect(db.creator_post_insertions).toHaveLength(backups); expect(wpWrites).toHaveLength(before);
});
test('an update WordPress saved but confirmed late completes in the same request without a second insertion', async () => {
 const scan = await call({ action: 'scan', url: wpPost.link }); const before = wpWrites.length;
 writeTimeoutAfterSave = true;
 try {
  const result = await call({ action: 'apply', id: scan.body.id });
  expect(result.status).toBe(200); expect(result.body.status).toBe('applied'); expect(wpWrites).toHaveLength(before + 1);
 } finally { writeTimeoutAfterSave = false; }
 expect((await call({ action: 'apply', id: scan.body.id })).body.status).toBe('applied');
 expect(wpWrites).toHaveLength(before + 1); expect(db.creator_product_uses).toHaveLength(1);
 expect((await call({ action: 'restore', id: scan.body.id })).body.status).toBe('restored');
});
test('an update WordPress never saved stays retryable and retry adds exactly one pick', async () => {
 const scan = await call({ action: 'scan', url: wpPost.link }); const before = wpWrites.length;
 writeTimeoutBeforeSave = true;
 try {
  const result = await call({ action: 'apply', id: scan.body.id });
  expect(result.status).toBe(504); expect(wpPost.content.raw).toBe(original);
  expect(db.creator_post_insertions.find(r => r.id === scan.body.id).status).toBe('failed');
 } finally { writeTimeoutBeforeSave = false; }
 expect((await call({ action: 'apply', id: scan.body.id })).body.status).toBe('applied');
 expect(wpWrites).toHaveLength(before + 2); expect(wpPost.content.raw.split('creator-featured:').length).toBe(2);
 expect((await call({ action: 'restore', id: scan.body.id })).body.status).toBe('restored');
});
test('watch saved by another session matches the 50-year-old man post and applies only after approval', async () => {
 const title = wpPost.title.raw, link = wpPost.link, owner = campaign.user_id;
 wpPost.title.raw = 'Gift Ideas For 50 Year Old Man'; wpPost.link = 'https://browensgifts.com/gift-ideas-for-50-year-old-man/';
 campaign.user_id = '00000000-0000-4000-8000-000000000020';
 const before = wpWrites.length;
 try {
  const scanned = await call({ action: 'scan', url: wpPost.link });
  expect(scanned.body.status).toBe('ready'); expect(scanned.body.product.asin).toBe('B0DRV8Q9NF'); expect(scanned.body.product.commission).toBe(50);
  expect(wpWrites).toHaveLength(before);
  expect((await call({ action: 'apply', id: scanned.body.id })).body.status).toBe('applied');
  expect((await call({ action: 'restore', id: scanned.body.id })).body.status).toBe('restored');
 } finally { wpPost.title.raw = title; wpPost.link = link; campaign.user_id = owner; }
});
test('campaign hidden by caller policies is never matched', async () => {
 const before = wpWrites.length; campaignVisible = false;
 try {
  const result = await call({ action: 'scan', url: wpPost.link });
  expect(result.body.status).toBe('skipped'); expect(wpWrites).toHaveLength(before);
 } finally { campaignVisible = true; }
});
test('uploaded Browens homepage skips without an empty-slug lookup or backup', async () => {
 const reads = wpReads; const backups = db.creator_post_insertions.length;
 const result = await call({ action: 'scan', url: 'https://browensgifts.com/' });
 expect(result.status).toBe(200); expect(result.body.status).toBe('skipped'); expect(result.body.message).toContain('Homepage');
 expect(wpReads).toBe(reads); expect(db.creator_post_insertions).toHaveLength(backups);
});
test('Browens blog archive or missing post skips without creating an insertion', async () => {
 const backups = db.creator_post_insertions.length; const writes = wpWrites.length; lookupEmpty = true;
 try {
  const result = await call({ action: 'scan', url: 'https://browensgifts.com/browens-gifts-blog/' });
  expect(result.status).toBe(200); expect(result.body.status).toBe('skipped'); expect(result.body.message).toContain('No published post');
  expect(db.creator_post_insertions).toHaveLength(backups); expect(wpWrites).toHaveLength(writes);
 } finally { lookupEmpty = false; }
});
test('a mismatched permalink never authorizes a different post and the next valid scan still works', async () => {
 const backups = db.creator_post_insertions.length; const writes = wpWrites.length;
 const result = await call({ action: 'scan', url: 'https://browensgifts.com/old-path/gifts-for-men/' });
 expect(result.status).toBe(200); expect(result.body.status).toBe('skipped'); expect(result.body.message).toContain('current post permalink');
 expect(db.creator_post_insertions).toHaveLength(backups); expect(wpWrites).toHaveLength(writes);
 const valid = await call({ action: 'scan', url: wpPost.link }); expect(valid.status).toBe(200); expect(valid.body.status).toBe('ready');
});
test('an authenticated shared-site scan works even when another user originally connected Browens', async () => {
 const owner = db.wordpress_sites[0].user_id; const before = wpWrites.length;
 db.wordpress_sites[0].user_id = '00000000-0000-4000-8000-000000000020';
 try {
  const result = await call({ action: 'scan', url: wpPost.link });
  expect(result.status).toBe(200); expect(result.body.site).toBe('Browens'); expect(wpWrites).toHaveLength(before);
 } finally { db.wordpress_sites[0].user_id = owner; }
});
test('missing uploaded post IDs skip but refused access remains a visible failure', async () => {
 const backups = db.creator_post_insertions.length; const writes = wpWrites.length;
 try {
  lookupStatus = 404;
  const missing = await call({ action: 'scan', url: 'https://browensgifts.com/?p=999' });
  expect(missing.status).toBe(200); expect(missing.body.status).toBe('skipped');
  for (const status of [401,403,429,500]) {
   lookupStatus = status;
   const refused = await call({ action: 'scan', url: 'https://browensgifts.com/?p=999' });
   expect(refused.status).toBe(400); expect(refused.body.error).toContain(`(${status})`);
  }
  expect(db.creator_post_insertions).toHaveLength(backups); expect(wpWrites).toHaveLength(writes);
 } finally { lookupStatus = 200; }
});
test('a site hidden by caller database policies cannot be scanned or used for apply or restore', async () => {
 const before = wpWrites.length; siteVisible = false;
 try {
  const scan = await call({ action: 'scan', url: wpPost.link });
  expect(scan.status).toBe(400); expect(scan.body.error).toContain('connected websites');
  for (const action of ['apply','restore']) {
   const result = await call({ action, id: db.creator_post_insertions[0].id });
   expect(result.status).toBe(400); expect(result.body.error).toContain('connected websites');
  }
  expect(wpWrites).toHaveLength(before);
 } finally { siteVisible = true; }
});
test('an unavailable ASIN never updates the approved post', async () => {
 const scan = await call({ action: 'scan', url: wpPost.link }); liveAvailable = false; const before = wpWrites.length; const applied = await call({ action: 'apply', id: scan.body.id }); expect(applied.status).toBe(400); expect(applied.body.error).toContain('no longer available'); expect(wpWrites).toHaveLength(before); liveAvailable = true;
});
test('changed post metadata cancels an approved update before any WordPress write', async () => {
 const row = db.creator_post_insertions.find(r => r.status === 'failed'); const before = wpWrites.length;
 wpPost.slug = 'changed-slug'; const result = await call({ action: 'apply', id: row.id }); expect(result.status).toBe(400); expect(result.body.error).toContain('details changed'); expect(wpWrites).toHaveLength(before); wpPost.slug = 'gifts-for-men';
});
test('restoring never overwrites manual edits made after the featured-pick update', async () => {
 const row = db.creator_post_insertions.find(r => r.status === 'failed'); expect((await call({ action: 'apply', id: row.id })).body.status).toBe('applied');
 const inserted = wpPost.content.raw; wpPost.content.raw += '<p>New manual content</p>'; const edited = wpPost.content.raw; const before = wpWrites.length;
 const result = await call({ action: 'restore', id: row.id }); expect(result.status).toBe(400); expect(result.body.error).toContain('changed since insertion'); expect(wpWrites).toHaveLength(before); expect(wpPost.content.raw).toBe(edited);
 wpPost.content.raw = inserted; expect((await call({ action: 'restore', id: row.id })).body.status).toBe('restored');
});
