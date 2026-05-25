// cleanup-wp-media
// For each WordPress post with a WP-hosted featured image:
//   1. Search Google/Bing Images for a fresh image using the post title
//   2. Hot-link that external URL via FIFU meta (inline <img> fallback)
//   3. Delete the original WP media attachment to free disk space
// Posts where no image is found are left alone and counted as failed.
// No images are uploaded to Lovable Cloud.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const PER_PAGE = 10;
const MAX_RUN_MS = 110_000;

async function fetchWithRetry(url: string, init: RequestInit, retries = 2): Promise<Response> {
  let lastErr: any;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const resp = await fetch(url, init);
      if (resp.status >= 500 && attempt < retries) {
        await new Promise(r => setTimeout(r, 3000));
        continue;
      }
      return resp;
    } catch (e) {
      lastErr = e;
      if (attempt < retries) await new Promise(r => setTimeout(r, 3000));
    }
  }
  throw lastErr ?? new Error('fetch failed');
}

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

function normalizeWpUrl(raw: string): string {
  let u = raw.trim();
  if (!u.startsWith('http://') && !u.startsWith('https://')) u = 'https://' + u;
  if (!u.endsWith('/')) u += '/';
  return u;
}

// ===== Image search (copied from generate-post) =====
function stripTopicSuffixes(topic: string): string {
  const suffixes = ['net worth', 'biography', 'bio', 'salary', 'wiki', 'age', 'height', 'weight', 'income', 'career', 'lifestyle', 'family', 'house', 'cars', 'awards'];
  let cleaned = topic;
  for (const suffix of suffixes) {
    const regex = new RegExp(`\\s+${suffix}\\s*$`, 'i');
    cleaned = cleaned.replace(regex, '');
  }
  return cleaned.trim() || topic;
}

async function searchBingImage(query: string): Promise<string> {
  try {
    const searchUrl = `https://www.bing.com/images/async?q=${encodeURIComponent(query)}&first=1&mmasync=1`;
    const response = await fetch(searchUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (!response.ok) return '';
    const html = await response.text();
    const mAttrMatches = html.match(/m="({[^"]*murl[^"]*})"/gi);
    if (mAttrMatches && mAttrMatches.length > 0) {
      for (const match of mAttrMatches.slice(0, 5)) {
        try {
          const jsonStr = match.slice(3, -1).replace(/&quot;/g, '"').replace(/&amp;/g, '&');
          const data = JSON.parse(jsonStr);
          if (data.murl && /\.(jpg|jpeg|png|webp)/i.test(data.murl)) return data.murl;
        } catch { continue; }
      }
    }
    const murlMatch = html.match(/"murl"\s*:\s*"(https?:\/\/[^"]+\.(?:jpg|jpeg|png|webp)[^"]*)"/i);
    if (murlMatch) return murlMatch[1].replace(/\\u002f/gi, '/').replace(/\\\//g, '/');
    return '';
  } catch { return ''; }
}

async function searchGoogleImage(query: string): Promise<string> {
  try {
    const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(query)}&tbm=isch`;
    const response = await fetch(searchUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (!response.ok) return '';
    const html = await response.text();
    const patterns = [
      /\["(https?:\/\/[^"]+\.(?:jpg|jpeg|png|webp))",\d+,\d+\]/gi,
      /"ou":"(https?:\/\/[^"]+\.(?:jpg|jpeg|png|webp)[^"]*)"/i,
      /\["(https?:\/\/encrypted-tbn[^"]+)"/gi,
    ];
    for (const pattern of patterns) {
      const matches = html.match(pattern);
      if (matches && matches.length > 0) {
        const urlMatch = matches[0].match(/(https?:\/\/[^"]+)/);
        if (urlMatch && !urlMatch[1].includes('encrypted-tbn0')) return urlMatch[1];
      }
    }
    return '';
  } catch { return ''; }
}

async function searchFeaturedImage(title: string): Promise<string> {
  const clean = stripTopicSuffixes(title);
  const g = await searchGoogleImage(clean);
  if (g) return g;
  const b = await searchBingImage(clean);
  if (b) return b;
  if (clean !== title) {
    const g2 = await searchGoogleImage(title);
    if (g2) return g2;
    const b2 = await searchBingImage(title);
    if (b2) return b2;
  }
  return '';
}

// FIFU-first; inline-<img> fallback. Returns 'fifu' | 'inline'.
async function setFeaturedImageHotlink(
  wpUrl: string,
  credentials: string,
  postId: number,
  imageUrl: string,
  alt: string,
  currentContent: string,
): Promise<'fifu' | 'inline'> {
  try {
    const resp = await fetch(`${wpUrl}wp-json/wp/v2/posts/${postId}`, {
      method: 'POST',
      headers: {
        'Authorization': `Basic ${credentials}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        featured_media: 0,
        meta: { fifu_image_url: imageUrl, fifu_image_alt: alt },
      }),
    });
    if (resp.ok) {
      const verify = await fetch(`${wpUrl}wp-json/wp/v2/posts/${postId}?_fields=meta`, {
        headers: { 'Authorization': `Basic ${credentials}` },
      });
      if (verify.ok) {
        const j = await verify.json();
        if (j?.meta?.fifu_image_url === imageUrl) return 'fifu';
      }
    }
  } catch (_) { /* fall through */ }

  const marker = `class="hotlinked-featured"`;
  const newContent = currentContent.includes(imageUrl) || currentContent.includes(marker)
    ? currentContent
    : `<img src="${imageUrl}" alt="${alt.replace(/"/g, '&quot;')}" class="hotlinked-featured" style="width:100%;height:auto;display:block;margin-bottom:1rem;" />\n${currentContent}`;
  const resp2 = await fetch(`${wpUrl}wp-json/wp/v2/posts/${postId}`, {
    method: 'POST',
    headers: {
      'Authorization': `Basic ${credentials}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ content: newContent, featured_media: 0 }),
  });
  if (!resp2.ok) throw new Error(`inline fallback update failed: ${resp2.status} ${await resp2.text()}`);
  return 'inline';
}

async function processBatch(jobId: string) {
  const { data: job, error: jobErr } = await supabase
    .from('cleanup_jobs').select('*').eq('id', jobId).maybeSingle();
  if (jobErr || !job) throw new Error(`job not found: ${jobErr?.message}`);
  if (job.status === 'completed' || job.status === 'cancelled') return;

  const { data: site } = await supabase
    .from('wordpress_sites').select('*').eq('id', job.site_id).maybeSingle();
  if (!site) throw new Error('site not found');

  const wpUrl = normalizeWpUrl(site.site_url);
  const credentials = btoa(`${site.username}:${site.application_password}`);

  await supabase.from('cleanup_jobs').update({ status: 'running' }).eq('id', jobId);

  const start = Date.now();
  let page = job.current_page || 1;
  let processed = job.processed_count || 0;
  let migrated = job.migrated_count || 0;
  let skipped = job.skipped_count || 0;
  let failed = job.failed_count || 0;
  let freedBytes = Number(job.freed_bytes || 0);
  let total = job.total_count || 0;
  const failedPosts: any[] = Array.isArray(job.failed_posts) ? [...job.failed_posts] : [];

  if (!total) {
    const headResp = await fetch(`${wpUrl}wp-json/wp/v2/posts?per_page=1&_fields=id`, {
      headers: { 'Authorization': `Basic ${credentials}` },
    });
    total = parseInt(headResp.headers.get('X-WP-Total') || '0', 10);
    await supabase.from('cleanup_jobs').update({ total_count: total }).eq('id', jobId);
  }

  while (Date.now() - start < MAX_RUN_MS) {
    const listResp = await fetchWithRetry(
      `${wpUrl}wp-json/wp/v2/posts?per_page=${PER_PAGE}&page=${page}&_fields=id,title,content,featured_media`,
      { headers: { 'Authorization': `Basic ${credentials}` } }
    );
    if (!listResp.ok) {
      if (listResp.status === 400) {
        await supabase.from('cleanup_jobs').update({
          status: 'completed',
          processed_count: processed, migrated_count: migrated, skipped_count: skipped,
          failed_count: failed, freed_bytes: freedBytes, current_page: page,
          failed_posts: failedPosts,
        }).eq('id', jobId);
        return;
      }
      const body = (await listResp.text().catch(() => '')).slice(0, 500);
      throw new Error(`list posts failed: ${listResp.status} ${body}`);
    }
    const posts: any[] = await listResp.json();
    if (!posts.length) {
      await supabase.from('cleanup_jobs').update({
        status: 'completed',
        processed_count: processed, migrated_count: migrated, skipped_count: skipped,
        failed_count: failed, freed_bytes: freedBytes, current_page: page,
        failed_posts: failedPosts,
      }).eq('id', jobId);
      return;
    }

    // Pre-fetch media records to know file sizes (best-effort) and confirm attachments exist
    const mediaIds = posts.map(p => p.featured_media).filter((id: number) => id && id > 0);
    const mediaSizes: Record<number, number> = {};
    if (mediaIds.length) {
      const mResp = await fetchWithRetry(
        `${wpUrl}wp-json/wp/v2/media?include=${mediaIds.join(',')}&per_page=${mediaIds.length}&_fields=id,source_url,media_details`,
        { headers: { 'Authorization': `Basic ${credentials}` } }
      );
      if (mResp.ok) {
        const arr: any[] = await mResp.json();
        for (const m of arr) {
          if (m?.id) mediaSizes[m.id] = Number(m?.media_details?.filesize || 0);
        }
      }
    }

    for (const post of posts) {
      processed++;
      try {
        const mediaId = post.featured_media;
        if (!mediaId || mediaId <= 0) { skipped++; continue; }

        const title = typeof post.title === 'string' ? post.title : (post.title?.rendered || '');
        const content = typeof post.content === 'string' ? post.content : (post.content?.rendered || '');

        // 1) Find a fresh image via Google/Bing using the post title
        const newImageUrl = await searchFeaturedImage(title);
        if (!newImageUrl) {
          failed++;
          failedPosts.push({ post_id: post.id, error: 'no image found via Google/Bing' });
          continue;
        }

        // 2) Hot-link on WP (FIFU first, inline fallback)
        await setFeaturedImageHotlink(wpUrl, credentials, post.id, newImageUrl, title, content);

        // 3) Delete the original WP media
        const delResp = await fetch(`${wpUrl}wp-json/wp/v2/media/${mediaId}?force=true`, {
          method: 'DELETE',
          headers: { 'Authorization': `Basic ${credentials}` },
        });
        if (delResp.ok) freedBytes += mediaSizes[mediaId] || 0;

        // 4) Update local posts row
        await supabase.from('posts')
          .update({ featured_image_url: newImageUrl })
          .eq('site_id', job.site_id)
          .eq('wordpress_post_id', post.id);

        migrated++;
      } catch (e) {
        failed++;
        failedPosts.push({ post_id: post.id, error: e instanceof Error ? e.message : String(e) });
        console.error(`cleanup failed for post ${post.id}:`, e);
      }
    }

    page++;
    await supabase.from('cleanup_jobs').update({
      status: 'running',
      processed_count: processed, migrated_count: migrated, skipped_count: skipped,
      failed_count: failed, freed_bytes: freedBytes, current_page: page,
      failed_posts: failedPosts.slice(-200),
    }).eq('id', jobId);

    if (posts.length < PER_PAGE) {
      await supabase.from('cleanup_jobs').update({ status: 'completed' }).eq('id', jobId);
      return;
    }
  }

  // Self-continue
  await supabase.from('cleanup_jobs').update({ status: 'running' }).eq('id', jobId);
  const url = `${Deno.env.get('SUPABASE_URL')}/functions/v1/cleanup-wp-media`;
  EdgeRuntime.waitUntil(
    fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
      },
      body: JSON.stringify({ job_id: jobId, _continue: true }),
    }).catch(e => console.error('self-continue failed:', e))
  );
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const body = await req.json().catch(() => ({}));
    let { job_id, site_id, user_id } = body || {};

    if (!job_id) {
      if (!site_id || !user_id) {
        return new Response(JSON.stringify({ error: 'site_id and user_id required' }), {
          status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const { data: existing } = await supabase.from('cleanup_jobs')
        .select('id').eq('site_id', site_id).in('status', ['pending', 'running'])
        .maybeSingle();
      if (existing) {
        job_id = existing.id;
      } else {
        const { data: created, error } = await supabase.from('cleanup_jobs').insert({
          user_id, site_id, status: 'pending',
        }).select('id').single();
        if (error) throw error;
        job_id = created.id;
      }
    }

    EdgeRuntime.waitUntil(processBatch(job_id).catch(async (e) => {
      console.error('cleanup error:', e);
      await supabase.from('cleanup_jobs').update({
        status: 'failed', error: e instanceof Error ? e.message : String(e),
      }).eq('id', job_id);
    }));

    return new Response(JSON.stringify({ job_id, started: true }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
