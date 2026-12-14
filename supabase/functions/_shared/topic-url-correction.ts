import { renameTarget } from './plural-topics.ts';

// Requests never forward credentials off the connected site's canonical REST path.
export async function slugRequest(base: string, auth: string, path: string, body?: unknown, deadline = Infinity) {
  let url = new URL(`${base.replace(/\/$/, '')}/wp-json/wp/v2/${path}`);
  for (let hop = 0; hop < 3; hop++) {
    const response = await fetch(url, { method: body === undefined ? 'GET' : 'POST', redirect: 'manual', signal: AbortSignal.timeout(Math.max(1, Math.min(body === undefined ? 7000 : 12000, deadline - Date.now()))), headers: { Authorization: auth, 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    if ([301,302,303,307,308].includes(response.status)) {
      const location = response.headers.get('location'); await response.body?.cancel();
      if (!location) throw new Error('WordPress redirect has no destination');
      const next = new URL(location, url);
      if (next.protocol !== 'https:' || next.hostname.replace(/^www\./, '') !== url.hostname.replace(/^www\./, '') || next.pathname !== url.pathname || next.search !== url.search) throw new Error('Unsafe WordPress redirect refused');
      url = next; continue;
    }
    if (!response.ok) { await response.body?.cancel(); throw new Error(`WordPress refused URL check (${response.status})`); }
    return response.json();
  }
  throw new Error('WordPress redirect limit exceeded');
}
export function assertSlugOnlyUpdate(before: any, after: any, desired: string) {
  if (typeof before?.title?.raw !== 'string' || typeof before?.content?.raw !== 'string' || after?.id !== before.id || after.slug !== desired || after.status !== before.status || after.title?.raw !== before.title?.raw || after.content?.raw !== before.content?.raw || after.featured_media !== before.featured_media) throw new Error('WordPress URL update could not be verified without article changes');
}
export async function correctTopicUrl(db: any, site: any, oldSlug: string, topic: string, source: 'topics' | 'bulk') {
  const desired = renameTarget(oldSlug, topic);
  if (!desired) return { changed: false };
  const base = site.site_url.startsWith('http') ? site.site_url : `https://${site.site_url}`;
  if (new URL(base).protocol !== 'https:') throw new Error('URL corrections require a secure connected website');
  const auth = `Basic ${btoa(`${site.username}:${site.application_password}`)}`;
  const fields = 'id,slug,link,status,title,content,featured_media';
  const deadline = Date.now() + 43000;
  const request = (path: string, body?: unknown) => slugRequest(base, auth, path, body, deadline);
  const matches = await request(`posts?slug=${encodeURIComponent(oldSlug)}&status=publish,future,draft,pending,private&context=edit&_fields=${fields}&per_page=2`);
  if (!Array.isArray(matches) || matches.length > 1) throw new Error('The existing post could not be uniquely confirmed on WordPress; no URL changed');
  let before = matches[0];
  if (!before) {
    // A prior write may have succeeded before its response or cache update failed.
    const prior = await db.from('topic_url_changes').select('wp_post_id,original_snapshot').eq('site_id', site.id).eq('old_slug', oldSlug).eq('new_slug', desired).maybeSingle();
    if (prior.error || !prior.data?.original_snapshot) throw new Error('The existing post was not found on WordPress; refresh the duplicate check');
    before = prior.data.original_snapshot;
    const current = await request(`posts/${prior.data.wp_post_id}?context=edit&_fields=${fields}`);
    assertSlugOnlyUpdate(before, current, desired);
  }
  const collisions = await request(`posts?slug=${encodeURIComponent(desired)}&status=publish,future,draft,pending,private&_fields=id,slug&per_page=2`);
  if (!Array.isArray(collisions)) throw new Error('New URL availability could not be confirmed');
  if (collisions.some((p: any) => p.id !== before.id)) return { changed: false, collision: true };
  // Derive the intended permalink from the actual WP link, preserving subdirectories.
  const intended = new URL(before.link); const parts = intended.pathname.split('/');
  let last = parts.length - 1;
  while (last >= 0 && !parts[last]) last--;
  if (decodeURIComponent(parts[last] || '') !== oldSlug) throw new Error('Site permalink is not slug-based; no URL changed');
  parts[last] = desired; intended.pathname = parts.join('/');
  const record = { site_id: site.id, wp_post_id: before.id, old_slug: oldSlug, new_slug: desired, old_url: before.link, new_url: intended.href, topic_name: topic, source, status: 'pending', original_snapshot: before };
  const inserted = await db.from('topic_url_changes').insert(record).select('id').maybeSingle();
  let id = inserted.data?.id;
  if (inserted.error) {
    if (inserted.error.code !== '23505') throw new Error(inserted.error.message);
    const previous = await db.from('topic_url_changes').select('id,status,updated_at').eq('site_id', site.id).eq('wp_post_id', before.id).eq('new_slug', desired).single();
    if (previous.error) throw new Error(previous.error.message);
    if (previous.data.status === 'pending' && Date.now() - Date.parse(previous.data.updated_at) < 60000) throw new Error('This URL correction is already in progress; retry shortly');
    const claim = await db.from('topic_url_changes').update({ status: 'pending', error: null, updated_at: new Date().toISOString() }).eq('id', previous.data.id).eq('updated_at', previous.data.updated_at).select('id').maybeSingle();
    if (claim.error || !claim.data) throw new Error('Another URL correction owns this post; retry shortly');
    id = claim.data.id;
  }
  try {
    // Re-read immediately before the only write. A retry never blindly rewrites a saved URL.
    const current = await request(`posts/${before.id}?context=edit&_fields=${fields}`);
    if (current.slug !== oldSlug && current.slug !== desired) throw new Error('WordPress URL changed since the duplicate check');
    let writeError: unknown;
    if (current.slug === oldSlug) {
      if (deadline - Date.now() < 8500) throw new Error('Not enough time to safely verify a URL update; retry');
      assertSlugOnlyUpdate(before, current, oldSlug);
      try { await slugRequest(base, auth, `posts/${before.id}`, { slug: desired }, deadline - 7500); } catch (error) { writeError = error; }
    }
    const after = await request(`posts/${before.id}?context=edit&_fields=${fields}`);
    if (after.slug !== desired && writeError) throw writeError;
    assertSlugOnlyUpdate(before, after, desired);
    let redirectVerified = false;
    try {
      const r = await fetch(before.link, { redirect: 'manual', signal: AbortSignal.timeout(3000) });
      const location = r.headers.get('location');
      const target = location ? new URL(location, before.link) : null;
      const live = new URL(after.link);
      redirectVerified = [301,308].includes(r.status) && target?.protocol === 'https:' && target.hostname.replace(/^www\./, '') === live.hostname.replace(/^www\./, '') && target.pathname === live.pathname && target.search === live.search;
      await r.body?.cancel();
    } catch { /* RankMath/cache may install the redirect later; never claim it was confirmed. */ }
    const cache = await db.from('wp_slug_cache').upsert({ site_id: site.id, slug: desired, wp_post_id: before.id, status: after.status, synced_at: new Date().toISOString() }, { onConflict: 'site_id,slug' });
    if (cache.error) throw new Error(cache.error.message);
    const prune = await db.from('wp_slug_cache').delete().eq('site_id', site.id).eq('slug', oldSlug).eq('wp_post_id', before.id);
    if (prune.error) throw new Error(prune.error.message);
    const saved = await db.from('topic_url_changes').update({ status: 'applied', new_url: after.link, redirect_verified: redirectVerified, error: null, updated_at: new Date().toISOString() }).eq('id', id);
    if (saved.error) throw new Error(saved.error.message);
    return { changed: true, slug: desired, url: after.link, redirectVerified };
  } catch (error) {
    await db.from('topic_url_changes').update({ status: 'failed', error: error instanceof Error ? error.message : 'URL correction failed', updated_at: new Date().toISOString() }).eq('id', id);
    throw error;
  }
}
