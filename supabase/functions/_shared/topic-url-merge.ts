import { pluralTopicVariants, preferredTopicSlug } from './plural-topics.ts';
import { correctTopicUrl, slugRequest } from './topic-url-correction.ts';

const FIELDS = 'id,slug,link,status,title,content,featured_media';
const ALL = 'publish,future,draft,pending,private';
type WpPost = { id: number; slug: string; link: string; status: string; title?: { raw?: string }; content?: { raw?: string }; featured_media?: number };

// The post that stays: already at the plural URL, else closest to it, else the oldest.
export function pickKeeper<T extends { id: number; slug: string }>(posts: T[], canonical: string): T {
  const want = canonical.split('-');
  const score = (slug: string) => {
    if (slug === canonical) return 4;
    const t = slug.split('-');
    return (t[t.length - 1] === want[want.length - 1] ? 2 : 0) + (t.length === want.length && t.every((x, i) => i === t.length - 1 || x === want[i]) ? 1 : 0);
  };
  return [...posts].sort((a, b) => score(b.slug) - score(a.slug) || a.id - b.id)[0];
}
function sameArticle(before: WpPost, after: WpPost) {
  if (typeof before?.title?.raw !== 'string' || typeof before?.content?.raw !== 'string' || after?.id !== before.id || after.title?.raw !== before.title?.raw || after.content?.raw !== before.content?.raw || after.featured_media !== before.featured_media) throw new Error('WordPress update could not be verified without article changes');
}
function swapSlug(link: string, from: string, to: string) {
  const url = new URL(link), parts = url.pathname.split('/');
  let last = parts.length - 1;
  while (last >= 0 && !parts[last]) last--;
  if (decodeURIComponent(parts[last] || '') !== from) throw new Error('Site permalink is not slug-based; no URL changed');
  parts[last] = to; url.pathname = parts.join('/');
  return url.href;
}

// Several published posts for one keyword: one stays at the plural URL; one other post per call is
// set to private (never deleted) and its old URL is handed to the kept post, so WordPress redirects it.
export async function consolidateTopicUrls(db: any, site: any, topic: string, source: 'topics' | 'bulk') {
  const canonical = preferredTopicSlug(topic), variants = pluralTopicVariants(topic);
  const base = site.site_url.startsWith('http') ? site.site_url : `https://${site.site_url}`;
  if (new URL(base).protocol !== 'https:') throw new Error('URL corrections require a secure connected website');
  const auth = `Basic ${btoa(`${site.username}:${site.application_password}`)}`;
  const deadline = Date.now() + 43000;
  const request = (path: string, body?: unknown) => slugRequest(base, auth, path, body, deadline);
  const write = async (id: number, body: unknown) => {
    if (deadline - Date.now() < 9000) throw new Error('Not enough time to safely finish; retry');
    try { await slugRequest(base, auth, `posts/${id}`, body, deadline - 7500); } catch { /* confirmed by read-back */ }
    return await request(`posts/${id}?context=edit&_fields=${FIELDS}`) as WpPost;
  };
  const found = await request(`posts?slug=${encodeURIComponent(variants.join(','))}&status=${ALL}&context=edit&_fields=${FIELDS}&per_page=50`);
  if (!Array.isArray(found)) throw new Error('Existing posts could not be read from WordPress; no URL changed');
  const published: WpPost[] = found.filter((p: WpPost) => p.status === 'publish' && variants.includes(p.slug));
  const open = await db.from('topic_url_changes').select('id,wp_post_id,old_slug,original_snapshot').eq('site_id', site.id).eq('new_slug', canonical).eq('kind', 'merge').in('status', ['pending', 'failed']);
  if (open.error) throw new Error(open.error.message);
  const unfinished: any[] = open.data ?? [];
  if (!published.length) return { changed: false };
  const keeper = pickKeeper(published.filter(p => !unfinished.some(u => u.wp_post_id === p.id)).length ? published.filter(p => !unfinished.some(u => u.wp_post_id === p.id)) : published, canonical);
  const losers = published.filter(p => p.id !== keeper.id);
  if (!losers.length && !unfinished.length) return correctTopicUrl(db, site, keeper.slug, topic, source);
  if (found.some((p: WpPost) => p.slug === canonical && p.id !== keeper.id && p.status !== 'publish')) return { changed: false, collision: true };

  const loser: WpPost = losers[0] ?? unfinished[0].original_snapshot;
  const oldSlug: string = losers[0]?.slug ?? unfinished[0].old_slug;
  const keptUrl = swapSlug(keeper.link, keeper.slug, canonical);
  let id = unfinished.find(u => u.wp_post_id === loser.id)?.id;
  if (!id) {
    const inserted = await db.from('topic_url_changes').insert({ site_id: site.id, wp_post_id: loser.id, old_slug: oldSlug, new_slug: canonical, old_url: loser.link, new_url: keptUrl, topic_name: topic, source, status: 'pending', kind: 'merge', original_snapshot: loser }).select('id').maybeSingle();
    if (inserted.error) {
      if (inserted.error.code !== '23505') throw new Error(inserted.error.message);
      const previous = await db.from('topic_url_changes').update({ status: 'pending', kind: 'merge', old_slug: oldSlug, old_url: loser.link, new_url: keptUrl, original_snapshot: loser, error: null, updated_at: new Date().toISOString() }).eq('site_id', site.id).eq('wp_post_id', loser.id).eq('new_slug', canonical).select('id').maybeSingle();
      if (previous.error || !previous.data) throw new Error('This post already has a URL change in progress; retry shortly');
      id = previous.data.id;
    } else id = inserted.data?.id;
  }
  try {
    // 1. Park the other post: private first, so WordPress records no redirect towards it.
    let parked = await request(`posts/${loser.id}?context=edit&_fields=${FIELDS}`) as WpPost;
    if (parked.status === 'publish') {
      if (parked.slug !== oldSlug) throw new Error('WordPress URL changed since the duplicate check');
      sameArticle(loser, parked);
      parked = await write(loser.id, { status: 'private' });
      if (parked.status !== 'private') throw new Error('WordPress did not set the duplicate post to private');
    }
    if (parked.slug === oldSlug) parked = await write(loser.id, { slug: `${oldSlug}-merged` });
    if (parked.status !== 'private' || parked.slug === oldSlug) throw new Error('The duplicate post could not be moved aside; nothing else changed');
    sameArticle(loser, parked);
    // 2. The kept post takes over the old URL, then moves to the plural URL; WordPress redirects every URL it held.
    let kept = await request(`posts/${keeper.id}?context=edit&_fields=${FIELDS}`) as WpPost;
    if (kept.slug !== oldSlug) { kept = await write(keeper.id, { slug: oldSlug }); if (kept.slug !== oldSlug) throw new Error('The kept post could not take over the old URL; retry'); }
    if (kept.slug !== canonical) { kept = await write(keeper.id, { slug: canonical }); if (kept.slug !== canonical) throw new Error('The kept post could not be moved to the plural URL; retry'); }
    sameArticle(keeper, kept);
    if (kept.status !== 'publish') throw new Error('The kept post is no longer published');
    let redirectVerified = false;
    try {
      const r = await fetch(loser.link, { redirect: 'manual', signal: AbortSignal.timeout(3000) });
      const location = r.headers.get('location');
      redirectVerified = [301, 308].includes(r.status) && !!location && new URL(location, loser.link).pathname === new URL(kept.link).pathname;
      await r.body?.cancel();
    } catch { /* a cache may serve the old page for a while; never claim it was confirmed */ }
    const now = new Date().toISOString();
    const cache = await db.from('wp_slug_cache').upsert({ site_id: site.id, slug: canonical, wp_post_id: keeper.id, status: kept.status, synced_at: now }, { onConflict: 'site_id,slug' });
    if (cache.error) throw new Error(cache.error.message);
    for (const stale of new Set([oldSlug, keeper.slug])) if (stale !== canonical) await db.from('wp_slug_cache').delete().eq('site_id', site.id).eq('slug', stale);
    const saved = await db.from('topic_url_changes').update({ status: 'applied', new_url: kept.link, redirect_verified: redirectVerified, error: null, updated_at: now }).eq('id', id);
    if (saved.error) throw new Error(saved.error.message);
    return { changed: true, merged: true, slug: canonical, url: kept.link, redirectVerified, more: losers.length + unfinished.filter(u => u.wp_post_id !== loser.id && !losers.some(l => l.id === u.wp_post_id)).length > 1 };
  } catch (error) {
    await db.from('topic_url_changes').update({ status: 'failed', error: error instanceof Error ? error.message : 'URL correction failed', updated_at: new Date().toISOString() }).eq('id', id);
    throw error;
  }
}

// Brings a merged duplicate back: published again at its original URL. The kept post is untouched.
export async function restoreMergedUrl(db: any, site: any, changeId: string) {
  const row = await db.from('topic_url_changes').select('id,wp_post_id,old_slug,kind,status,original_snapshot').eq('id', changeId).eq('site_id', site.id).maybeSingle();
  if (row.error || !row.data || row.data.kind !== 'merge' || row.data.status !== 'applied') throw new Error('This change cannot be restored');
  const base = site.site_url.startsWith('http') ? site.site_url : `https://${site.site_url}`;
  const auth = `Basic ${btoa(`${site.username}:${site.application_password}`)}`;
  const deadline = Date.now() + 43000;
  const request = (path: string, body?: unknown) => slugRequest(base, auth, path, body, deadline);
  const { wp_post_id: postId, old_slug: oldSlug, original_snapshot: before } = row.data;
  const current = await request(`posts/${postId}?context=edit&_fields=${FIELDS}`) as WpPost;
  if (current.status !== 'private') throw new Error('The post is no longer private; nothing changed');
  const taken = await request(`posts?slug=${encodeURIComponent(oldSlug)}&status=${ALL}&_fields=id,slug&per_page=2`);
  if (!Array.isArray(taken) || taken.some((p: any) => p.id !== postId)) throw new Error('Another post now uses the original URL; nothing changed');
  try { await slugRequest(base, auth, `posts/${postId}`, { slug: oldSlug, status: 'publish' }, deadline - 7500); } catch { /* confirmed by read-back */ }
  const after = await request(`posts/${postId}?context=edit&_fields=${FIELDS}`) as WpPost;
  if (after.slug !== oldSlug || after.status !== 'publish') throw new Error('WordPress did not restore the post; retry');
  sameArticle(before, after);
  await db.from('wp_slug_cache').upsert({ site_id: site.id, slug: oldSlug, wp_post_id: postId, status: 'publish', synced_at: new Date().toISOString() }, { onConflict: 'site_id,slug' });
  const saved = await db.from('topic_url_changes').update({ status: 'restored', updated_at: new Date().toISOString() }).eq('id', changeId);
  if (saved.error) throw new Error(saved.error.message);
  return { restored: true, url: after.link };
}
