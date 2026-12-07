import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3';
import { matchCreatorProducts } from './matching.ts';
import { shortProductName } from './product-name.ts';
import { publicUrl, siteBase, sameSite, snapshot, metadataUnchanged, alreadyHasProduct, prependPick } from './content.ts';
import { creatorsGetItems } from '../_shared/amazon-creators.ts';
import { wordpressRequest, WordPressResponseError, WordPressTimeoutError } from './wordpress.ts';
const schema = z.discriminatedUnion('action', [z.object({ action: z.literal('scan'), url: z.string().url().max(2048) }), z.object({ action: z.literal('apply'), id: z.string().uuid() }), z.object({ action: z.literal('restore'), id: z.string().uuid() }), z.object({ action: z.literal('reposition'), id: z.string().uuid() })]);
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
const check = (r: { error: any }) => { if (r.error) throw new Error(r.error.message); };
Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'POST required' }, 405);
  try {
    const operationDeadline = Date.now() + 45000;
    const wp = (base: URL, auth: string, path: string, body?: unknown) => wordpressRequest(base, auth, path, body, operationDeadline);
    const url = Deno.env.get('SUPABASE_URL'), anon = Deno.env.get('SUPABASE_ANON_KEY'), key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !anon || !key) throw new Error('Service configuration unavailable');
    const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
    if (!token) return json({ error: 'Sign in required' }, 401);
    const userClient = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } } });
    const { data: auth, error: ae } = await userClient.auth.getUser(token);
    if (ae || !auth.user) return json({ error: 'Sign in required' }, 401);
    const userId = auth.user.id;
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json({ error: 'Invalid action, URL, or insertion ID' }, 400);
    const sb = createClient(url, key); const body = parsed.data;
    let item: any;
    if (body.action !== 'scan') {
      const r = await sb.from('creator_post_insertions').select('*').eq('id', body.id).eq('user_id', userId).single(); check(r); item = r.data;
    }
    // Connected websites are shared by the app's authenticated RLS policies, not scoped to their original creator.
    // Use the caller's JWT so database access rules, rather than a service-role ownership guess, authorize the site.
    const sr = await userClient.from('wordpress_sites').select('id,user_id,site_url,name,username,application_password,amazon_affiliate_tag'); check(sr);
    const sites = sr.data || [];
    const site = body.action === 'scan' ? sites.find(s => sameSite(body.url, s.site_url)) : sites.find(s => s.id === item.site_id);
    if (!site) throw new Error('URL must belong to one of your connected websites');
    const base = siteBase(site.site_url); const wpAuth = `Basic ${btoa(`${site.username}:${site.application_password}`)}`;
    const fields = 'id,title,slug,link,featured_media,date,date_gmt,author,status,content';
    if (body.action === 'scan') {
      const supplied = publicUrl(body.url); const postId = supplied.searchParams.get('p');
      const slug = decodeURIComponent(supplied.pathname.replace(/\/$/, '').split('/').pop() || '');
      const skip = (message: string) => json({ url: body.url, site: site.name, status: 'skipped', message });
      // Analytics reports include the homepage. Never send an empty slug (WP returns unrelated posts).
      if (!postId && supplied.pathname.replace(/\/$/, '') === base.pathname.replace(/\/$/, '')) return skip('Homepage skipped — featured picks are added to published posts only');
      if (postId && !/^\d+$/.test(postId)) return skip('Invalid WordPress post ID');
      let found: unknown;
      try {
        found = postId ? [await wp(base, wpAuth, `posts/${postId}?context=edit&_fields=${fields}`)] : await wp(base, wpAuth, `posts?context=edit&slug=${encodeURIComponent(slug)}&status=publish&_fields=${fields}`);
      } catch (error) {
        if (postId && error instanceof WordPressResponseError && error.status === 404) return skip('No published post at this WordPress ID');
        throw error;
      }
      if (!Array.isArray(found)) throw new Error('WordPress returned an invalid post lookup response');
      const post = Array.isArray(found) ? found[0] : null;
      if (!post || post.status !== 'publish') return skip('No published post at this URL — it may be a page, archive, removed post or unpublished post');
      if (!sameSite(post.link, site.site_url)) throw new Error('WordPress returned a post outside the connected website');
      // Slug lookup must resolve to the uploaded path, not an unrelated same-slug post.
      const canonical = publicUrl(post.link);
      if (!postId && canonical.pathname.replace(/\/$/, '') !== supplied.pathname.replace(/\/$/, '')) return skip('URL does not match the current post permalink — upload the current post URL');
      const original = post.content?.raw; if (typeof original !== 'string') throw new Error('WordPress did not return editable content');
      const existing = await sb.from('creator_post_insertions').select('id,user_id,title,post_url,status,product_id').eq('site_id', site.id).eq('wp_post_id', post.id).in('status', ['ready','applying','applied','restoring','failed']).order('created_at', { ascending: false }).limit(1).maybeSingle(); check(existing);
      if (existing.data) {
        if (existing.data.user_id && existing.data.user_id !== userId) throw new Error('Post has an update in progress');
        const pr = await userClient.from('creator_campaign_products').select('title,asin,commission_pct,campaign:creator_campaigns(commission_pct)').eq('id', existing.data.product_id).single(); check(pr);
        const p = pr.data;
        return json({ id: existing.data.id, title: existing.data.title, post_url: existing.data.post_url, status: existing.data.status, site: site.name, product: p ? { title: p.title, asin: p.asin, commission: p.commission_pct ?? p.campaign.commission_pct } : undefined, message: 'Already scanned or updated' });
      }
      const cr = await userClient.from('creator_campaign_products').select('*,campaign:creator_campaigns!inner(*)').eq('active', true).order('id'); check(cr);
      // Inventory reads are bounded explicitly rather than silently treating truncated data as complete.
      if ((cr.data || []).length >= 1000) throw new Error('Campaign inventory is too large for one scan; narrow active campaigns first');
      const matched = matchCreatorProducts(post.title.raw.replace(/<[^>]*>/g, ''), cr.data || [], Date.now(), site.id).filter(p => !alreadyHasProduct(original, p.asin));
      const product = matched[0];
      if (!product || original.includes('<!-- creator-featured:')) return json({ url: post.link, title: post.title.raw, site: site.name, status: 'skipped', message: 'No eligible new product match' });
      if (!site.amazon_affiliate_tag) throw new Error('Save this website’s Amazon affiliate tag first');
      const row = { user_id: userId, site_id: site.id, product_id: product.id, wp_post_id: post.id, post_url: post.link, title: post.title.raw, original_content: original, original_meta: snapshot(post) };
      const saved = await sb.from('creator_post_insertions').insert(row).select('id,title,post_url,status,product_id').single(); check(saved);
      return json({ ...saved.data, site: site.name, product: { title: product.title, asin: product.asin, commission: product.commission_pct ?? product.campaign.commission_pct }, message: 'Ready for approval' });
    }
    if (body.action === 'apply' && item.status === 'applied') return json({ id: item.id, status: 'applied', post_url: item.post_url });
    if (body.action === 'restore' && item.status === 'restored') return json({ id: item.id, status: 'restored', post_url: item.post_url });
    const allowed = body.action === 'apply' ? ['ready','failed','applying'] : body.action === 'reposition' ? ['applied'] : ['applied','failed','restoring'];
    const phase = body.action === 'restore' ? 'restoring' : 'applying';
    const previous = body.action === 'reposition' ? item.updated_content : null;
    if (!allowed.includes(item.status)) throw new Error('Post is not eligible');
    if (item.status === phase && Date.parse(item.updated_at) > Date.now() - 180000) throw new Error('Post is still being processed; retry after three minutes');
    const claim = await sb.from('creator_post_insertions').update({ status: phase, error: null, updated_at: new Date().toISOString() }).eq('id', item.id).eq('user_id', userId).eq('status', item.status).eq('updated_at', item.updated_at).select('id').maybeSingle(); check(claim);
    if (!claim.data) throw new Error('Post is already being processed or is not eligible');
    let wrote = false;
    try {
      const current = await wp(base, wpAuth, `posts/${item.wp_post_id}?context=edit&_fields=${fields}`);
      if (!metadataUnchanged(item.original_meta, snapshot(current))) throw new Error('Post details changed after preview; update cancelled');
      let content: string;
      if (body.action === 'restore') {
        if (!item.updated_content || (current.content.raw !== item.updated_content && current.content.raw !== item.original_content)) throw new Error('Post content changed since insertion; automatic restore cancelled');
        content = item.original_content;
      } else {
        const pr = await userClient.from('creator_campaign_products').select('*,campaign:creator_campaigns!inner(*)').eq('id', item.product_id).single(); check(pr);
        const p = pr.data;
        if (!p || !matchCreatorProducts(current.title.raw.replace(/<[^>]*>/g, ''), [p], Date.now(), site.id).length) throw new Error('Campaign expired or product no longer matches');
        const inventory = await creatorsGetItems([p.asin], site.amazon_affiliate_tag || '').catch(error => {
          if (error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name)) throw new Error('Amazon took too long to check this product. Nothing new was written in this attempt; use Retry update.');
          throw error;
        });
        const live = inventory.find(x => x.asin === p.asin && x.available !== false && x.imageUrl && x.detailPageUrl);
        if (!live) throw new Error('Product is no longer available from Amazon');
        content = (body.action === 'apply' && item.updated_content) || prependPick(item.original_content, { ...p, title: await shortProductName(live.title, current.title.raw.replace(/<[^>]*>/g, '')), image_url: live.imageUrl, features: live.features }, site.amazon_affiliate_tag || '');
        if (current.content.raw !== item.original_content && current.content.raw !== content && !(previous && current.content.raw === previous)) throw new Error('Post content changed after preview; update cancelled');
        check(await sb.from('creator_post_insertions').update({ updated_content: content }).eq('id', item.id));
      }
      let writeTimedOut = false;
      if (current.content.raw !== content) {
        wrote = true;
        // Slow sites often save the post but answer late. Reserve time for a read-back so a late save still completes here.
        try { await wordpressRequest(base, wpAuth, `posts/${item.wp_post_id}`, { content }, operationDeadline - 15000, 25000); }
        catch (error) { if (!(error instanceof WordPressTimeoutError)) throw error; writeTimedOut = true; }
      }
      const verified = await wp(base, wpAuth, `posts/${item.wp_post_id}?context=edit&_fields=${fields}`);
      if (writeTimedOut && verified.content.raw !== content) throw new WordPressTimeoutError(true);
      if (!metadataUnchanged(item.original_meta, snapshot(verified)) || verified.content.raw !== content) throw new Error('WordPress verification failed; backup retained for review');
      let localId = item.post_id;
      if (!localId) {
        const r = await sb.from('posts').select('id').eq('site_id', site.id).eq('wordpress_post_id', item.wp_post_id).eq('user_id', userId).order('created_at').limit(1).maybeSingle(); check(r); localId = r.data?.id;
        if (!localId) { const r = await sb.from('posts').insert({ user_id: userId, site_id: site.id, title: item.title, content, status: 'published', ai_provider: 'lovable-ai', ai_model: 'creator-insertion', wordpress_post_id: item.wp_post_id, published_at: item.original_meta.date_gmt + 'Z' }).select('id').single(); check(r); localId = r.data.id; }
      }
      check(await sb.from('posts').update({ content }).eq('id', localId).eq('user_id', userId));
      if (body.action !== 'restore') check(await sb.from('creator_product_uses').upsert({ product_id: item.product_id, post_id: localId }, { onConflict: 'product_id,post_id', ignoreDuplicates: true }));
      else check(await sb.from('creator_product_uses').delete().eq('product_id', item.product_id).eq('post_id', localId));
      const status = body.action === 'restore' ? 'restored' : 'applied';
      check(await sb.from('creator_post_insertions').update({ status, post_id: localId, updated_at: new Date().toISOString() }).eq('id', item.id));
      return json({ id: item.id, status, post_url: item.post_url });
    } catch(e) {
      // Keep the exact intended content so retry can recognize a successful remote write after an interrupted response.
      await sb.from('creator_post_insertions').update({ status: 'failed', error: (wrote ? 'Remote write attempted; retry verifies before writing. ' : '') + String((e as Error).message), updated_at: new Date().toISOString() }).eq('id', item.id);
      throw e;
    }
  } catch(e) { return json({ error: (e as Error).message }, e instanceof WordPressTimeoutError ? 504 : 400); }
});
