// Rewrites existing WordPress posts in place with the 3-best-products listicle.
// Only `content` is sent to WordPress: title, slug, featured image and date stay.
// One post per invocation (bounded), DB lease (single-flight), resumable items,
// pauses after `stop_after` completed posts, chained hops with a cooldown.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { fixMoreHeading } from "./more-heading.ts";
import { reorderTopLast } from "./reorder-top-last.ts";
import { extractInternalLinks, reinsertLinks, missingLinks, linkKey, type InternalLink } from "./internal-links.ts";

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const URL_ = Deno.env.get('SUPABASE_URL')!;
const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const sb = createClient(URL_, KEY);
const MAX_ATTEMPTS = 2;

async function wpCtx(siteId: string) {
  const { data: s } = await sb.from('wordpress_sites').select('site_url, username, application_password, amazon_affiliate_tag').eq('id', siteId).single();
  if (!s) throw new Error('site not found');
  let base = s.site_url.trim(); if (!/^https?:\/\//.test(base)) base = 'https://' + base; base = base.replace(/\/+$/, '');
  return { base, host: new URL(base).hostname, tag: s.amazon_affiliate_tag || '', auth: { Authorization: `Basic ${btoa(`${s.username}:${s.application_password}`)}` } };
}

async function linkAlive(href: string): Promise<{ ok: boolean; title?: string }> {
  try {
    const r = await fetch(href, { redirect: 'follow', signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (r.status === 404 || r.status === 410) return { ok: false };
    const t = (await r.text()).match(/<title>([^<]*)<\/title>/i)?.[1]?.replace(/\s*[-|–].*$/, '').replace(/&#8217;/g, "'").replace(/&amp;/g, '&').trim();
    return { ok: true, title: t };
  } catch { return { ok: true }; } // network hiccup: keep the link
}

import { extractExistingProducts } from './existing-products.ts';

async function processOne(jobId: string) {
  const { data: job } = await sb.from('rewrite_jobs').select('*').eq('id', jobId).single();
  if (!job || job.status !== 'running') return;
  if (job.done_count >= job.stop_after) { await sb.from('rewrite_jobs').update({ status: 'paused', lease_until: null }).eq('id', jobId); return; }
  const { data: item } = await sb.from('rewrite_items').select('*').eq('job_id', jobId).in('status', ['pending', 'retry']).order('position').limit(1).maybeSingle();
  if (!item) { await sb.from('rewrite_jobs').update({ status: 'completed', lease_until: null }).eq('id', jobId); return; }
  const wp = await wpCtx(job.site_id);
  const upd = (p: Record<string, unknown>) => sb.from('rewrite_items').update({ ...p, updated_at: new Date().toISOString() }).eq('id', item.id);
  try {
    // 1) Backup (once).
    let it = item;
    if (!it.wp_post_id) {
      const r = await fetch(`${wp.base}/wp-json/wp/v2/posts?slug=${encodeURIComponent(it.slug)}&status=publish&context=edit&_fields=id,title,link,featured_media,author,content`, { headers: wp.auth });
      if (!r.ok) throw new Error(`wp lookup ${r.status}: ${(await r.text()).slice(0, 200)}`);
      const arr = await r.json();
      if (!Array.isArray(arr) || !arr[0]) { await upd({ status: 'missing', error: 'no published post with this slug' }); return; }
      const p = arr[0];
      const raw: string = p.content?.raw || '';
      const found = extractInternalLinks(raw, wp.host, p.link);
      const checked = await Promise.all(found.map(async (l) => ({ l, s: await linkAlive(l.href) })));
      const links = checked.filter((c) => c.s.ok).map((c) => ({ ...c.l, title: c.s.title || c.l.anchor }));
      const dead = checked.filter((c) => !c.s.ok).map((c) => c.l.href);
      const patch = { wp_post_id: p.id, orig_title: p.title?.raw || '', orig_link: p.link, orig_featured_media: p.featured_media || 0, check_result: { dead_links: dead, orig_author: p.author }, orig_content: raw, internal_links: links };
      await upd(patch);
      it = { ...it, ...patch };
    }
    // 2) Generate with the job's template.
    const { data: t } = await sb.from('content_templates').select('*').eq('id', job.template_id).single();
    if (!t) throw new Error('template not found');
    const topic = String(it.orig_title).replace(/&#8217;/g, "'").replace(/&amp;/g, '&').replace(/<[^>]+>/g, '').trim();
    const g = await fetch(`${URL_}/functions/v1/generate-post`, {
      method: 'POST', signal: AbortSignal.timeout(330_000),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}`, 'x-bulk-keepalive': '1' },
      body: JSON.stringify({
        topic, keywords: [], itemCount: t.item_count || 10, introPrompt: t.intro_prompt || '', productPrompt: t.product_prompt || '',
        contentPrompt: t.content_prompt || '', themeColor: job.style_color || t.theme_color || '', fontFamily: job.style_font || t.font_family || '',
        templateType: 'listicle_top3', tone: t.tone || 'friendly', includeImages: t.include_images ?? true, includeAffiliateLinks: t.include_affiliate_links ?? true,
        existingProducts: job.reuse_products ? extractExistingProducts(String(it.orig_content || '')) : undefined,
        amazonAffiliateTag: wp.tag, aiProvider: 'deepinfra', aiModel: job.ai_model || 'llama-only',
      }),
    });
    const gr = JSON.parse((await g.text()).trim() || '{}');
    if (!gr.success || !gr.content) throw new Error(`generate failed: ${String(gr.error || g.status).slice(0, 200)}`);
    // 3) Carry internal links over.
    const links = (it.internal_links || []) as (InternalLink & { title?: string })[];
    const rl = reinsertLinks(gr.content, links, (l: any) => l.title || l.anchor);
    // 4) Update body only.
    const u = await fetch(`${wp.base}/wp-json/wp/v2/posts/${it.wp_post_id}`, { method: 'POST', headers: { ...wp.auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ content: rl.html }) });
    if (!u.ok) throw new Error(`wp update ${u.status}: ${(await u.text()).slice(0, 200)}`);
    // 5) Verify against backup.
    const v = await (await fetch(`${wp.base}/wp-json/wp/v2/posts/${it.wp_post_id}?context=edit&_fields=title,link,featured_media,author,content,status`, { headers: wp.auth })).json();
    const body: string = v.content?.raw || '';
    const productCount = (body.match(/amazon\.com\/dp\//gi) || []).length;
    const check = {
      ...(it.check_result || {}),
      title_same: v.title?.raw === it.orig_title, link_same: linkKey(v.link) === linkKey(it.orig_link),
      featured_same: (v.featured_media || 0) === (it.orig_featured_media || 0), status: v.status, author_same: (it.check_result as any)?.orig_author == null || v.author === (it.check_result as any).orig_author,
      has_top3: /Our Top 3 Picks/i.test(body), amazon_links: productCount,
      links_saved: links.length, links_inline: rl.inline, links_listed: rl.listed, links_missing: missingLinks(body, links).map((l) => l.href),
      stray_dash_lines: (body.match(/[—–-]{1,3}[^<\n]{10,200}[—–-]{1,3}\s*<\/p>/g) || []).length, usage: gr.usage || null,
    };
    // Restore any field WordPress changed (should never happen; defensive).
    if (!check.title_same || !check.featured_same) {
      await fetch(`${wp.base}/wp-json/wp/v2/posts/${it.wp_post_id}`, { method: 'POST', headers: { ...wp.auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ title: it.orig_title, featured_media: it.orig_featured_media }) });
      (check as any).restored = true;
    }
    const ok = check.link_same && (check as any).author_same && check.has_top3 && check.links_missing.length === 0;
    await upd({ status: ok ? 'done' : 'check_failed', check_result: check, error: null });
    await sb.from('rewrite_jobs').update({ done_count: job.done_count + 1, updated_at: new Date().toISOString() }).eq('id', jobId);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const attempts = (item.attempts || 0) + 1;
    await upd({ status: attempts >= MAX_ATTEMPTS ? 'failed' : 'retry', attempts, error: msg.slice(0, 500) });
    // A paid-account problem must stop the whole run.
    if (/\b(402|403)\b|insufficient|balance/i.test(msg)) await sb.from('rewrite_jobs').update({ status: 'paused', last_error: msg.slice(0, 500) }).eq('id', jobId);
  }
}

async function hop(jobId: string) {
  // Single-flight lease.
  const now = new Date();
  const { data: got } = await sb.from('rewrite_jobs').update({ lease_until: new Date(now.getTime() + 6 * 60_000).toISOString() })
    .eq('id', jobId).eq('status', 'running').or(`lease_until.is.null,lease_until.lt.${now.toISOString()}`).select('id');
  if (!got?.length) return;
  try { await processOne(jobId); } finally { await sb.from('rewrite_jobs').update({ lease_until: null }).eq('id', jobId); }
  const { data: j } = await sb.from('rewrite_jobs').select('status').eq('id', jobId).single();
  const { count } = await sb.from('rewrite_items').select('id', { count: 'exact', head: true }).eq('job_id', jobId).in('status', ['pending', 'retry']);
  if (j?.status === 'running' && (count || 0) > 0) {
    await new Promise((r) => setTimeout(r, 3000));
    await fetch(`${URL_}/functions/v1/rewrite-in-place`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` }, body: JSON.stringify({ action: 'run', jobId }) }).catch(async (e) => {
      await sb.from('rewrite_jobs').update({ last_error: `hop failed: ${e}` }).eq('id', jobId);
    });
  }
}

// Heading-only fix on already rewritten posts: swaps "Top 10 Best X" -> "10 More X". No AI.
async function fixHeadings(jobIds: string[]) {
  const { data: items } = await sb.from('rewrite_items').select('id, job_id, wp_post_id, check_result').in('job_id', jobIds).eq('status', 'done').is('check_result->reorder_fix', null).limit(20);
  if (!items?.length) return;
  const ctx: Record<string, Awaited<ReturnType<typeof wpCtx>>> = {};
  for (const it of items) {
    const cr: any = it.check_result || {};
    try {
      const { data: j } = await sb.from('rewrite_jobs').select('site_id').eq('id', it.job_id).single();
      const wp = ctx[j!.site_id] ||= await wpCtx(j!.site_id);
      const p = await (await fetch(`${wp.base}/wp-json/wp/v2/posts/${it.wp_post_id}?context=edit&_fields=title,featured_media,content`, { headers: wp.auth })).json();
      let html = p.content?.raw || '';
      const f = fixMoreHeading(html);
      if (!f) cr.heading_fix = 'not_found';
      else if (f.old.trim() === f.neu) cr.heading_fix = 'already';
      else { html = f.html; cr.heading_fix = 'fixed'; cr.heading_old = f.old; cr.heading_new = f.neu; }
      const r = reorderTopLast(html);
      if ('skip' in r) cr.reorder_fix = r.skip; else { html = r.html; cr.reorder_fix = 'fixed'; }
      if (html !== (p.content?.raw || '')) {
        cr.pre_reorder_backup = p.content?.raw;
        await sb.from('rewrite_items').update({ check_result: cr }).eq('id', it.id);
        const u = await fetch(`${wp.base}/wp-json/wp/v2/posts/${it.wp_post_id}`, { method: 'POST', headers: { ...wp.auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ content: html }) });
        if (!u.ok) throw new Error(`wp update ${u.status}`);
        const v = await u.json();
        cr.heading_fix_meta_same = v.title?.raw === p.title?.raw && (v.featured_media || 0) === (p.featured_media || 0);
      }
    } catch (e) { cr.reorder_fix = 'error'; cr.heading_fix_error = String(e).slice(0, 200); }
    await sb.from('rewrite_items').update({ check_result: cr }).eq('id', it.id);
  }
  await fetch(`${URL_}/functions/v1/rewrite-in-place`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` }, body: JSON.stringify({ action: 'fix_headings', jobIds }) }).catch(() => {});
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  try {
    const b = await req.json();
    if (b.action === 'stage') {
      const slugs: string[] = [...new Set((b.slugs || []).map((s: string) => String(s).replace(/^\/+|\/+$/g, '').toLowerCase()).filter(Boolean))] as string[];
      const { data: job, error } = await sb.from('rewrite_jobs').insert({ site_id: b.siteId, template_id: b.templateId, stop_after: b.stopAfter || 5, ai_model: b.aiModel || 'llama-only' }).select('id').single();
      if (error) return json({ error: error.message }, 400);
      for (let i = 0; i < slugs.length; i += 200) {
        const { error: e } = await sb.from('rewrite_items').insert(slugs.slice(i, i + 200).map((slug, k) => ({ job_id: job.id, position: i + k, slug })));
        if (e) return json({ error: e.message }, 400);
      }
      return json({ jobId: job.id, items: slugs.length });
    }
    if (b.action === 'start') {
      const patch: Record<string, unknown> = { status: 'running', last_error: null };
      if (Number.isInteger(b.stopAfter)) patch.stop_after = b.stopAfter;
      await sb.from('rewrite_jobs').update(patch).eq('id', b.jobId);
      EdgeRuntime.waitUntil(hop(b.jobId));
      return json({ started: true });
    }
    if (b.action === 'pause') { await sb.from('rewrite_jobs').update({ status: 'paused' }).eq('id', b.jobId); return json({ paused: true }); }
    if (b.action === 'fix_headings') { EdgeRuntime.waitUntil(fixHeadings(b.jobIds || [])); return json({ ok: true }); }
    if (b.action === 'run') { EdgeRuntime.waitUntil(hop(b.jobId)); return json({ ok: true }); }
    return json({ error: 'unknown action' }, 400);
  } catch (e) { return json({ error: e instanceof Error ? e.message : String(e) }, 500); }
});
