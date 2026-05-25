// cleanup-wp-media
// Migrates WordPress-hosted featured images to Lovable Cloud (post-images bucket),
// rewrites the post to hot-link the Cloud URL via FIFU meta (with inline-<img>
// fallback when FIFU isn't installed), and deletes the original WP media to
// reclaim disk space. Processes in pages so it stays under the edge runtime limit
// and self-continues until done.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const BUCKET = 'post-images';
const PER_PAGE = 10;          // WP posts per page (small to ease server load)
const MAX_RUN_MS = 110_000;   // self-continue before edge cap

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

function isCloudUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return /supabase\.co\/storage\/v1\/object\/public\/post-images\//.test(url);
}

function extFromContentType(ct: string | null): string {
  if (!ct) return 'jpg';
  if (ct.includes('png')) return 'png';
  if (ct.includes('webp')) return 'webp';
  if (ct.includes('gif')) return 'gif';
  if (ct.includes('jpeg') || ct.includes('jpg')) return 'jpg';
  return 'jpg';
}

async function uploadToCloud(siteId: string, postId: number, bytes: Uint8Array, contentType: string): Promise<string> {
  const ext = extFromContentType(contentType);
  const path = `${siteId}/wp-${postId}-${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, bytes, {
    contentType: contentType || 'image/jpeg',
    upsert: true,
  });
  if (error) throw new Error(`storage upload: ${error.message}`);
  const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

// FIFU-first; falls back to inline <img> prepended to content.
// Returns { method: 'fifu' | 'inline' }.
async function setFeaturedImageHotlink(
  wpUrl: string,
  credentials: string,
  postId: number,
  imageUrl: string,
  alt: string,
  currentContent: string,
): Promise<'fifu' | 'inline'> {
  // 1) Try FIFU meta. WP only honors meta keys registered as REST-exposed,
  //    but Featured Image from URL plugin registers fifu_image_url itself.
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
      // Verify the meta actually stuck
      const verify = await fetch(`${wpUrl}wp-json/wp/v2/posts/${postId}?_fields=meta`, {
        headers: { 'Authorization': `Basic ${credentials}` },
      });
      if (verify.ok) {
        const j = await verify.json();
        if (j?.meta?.fifu_image_url === imageUrl) return 'fifu';
      }
    }
  } catch (_) { /* fall through */ }

  // 2) Inline fallback — prepend <img> if not already present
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

  // Get total on first run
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
        // past last page
        await supabase.from('cleanup_jobs').update({
          status: 'completed',
          processed_count: processed,
          migrated_count: migrated,
          skipped_count: skipped,
          failed_count: failed,
          freed_bytes: freedBytes,
          current_page: page,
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
        processed_count: processed,
        migrated_count: migrated,
        skipped_count: skipped,
        failed_count: failed,
        freed_bytes: freedBytes,
        current_page: page,
        failed_posts: failedPosts,
      }).eq('id', jobId);
      return;
    }

    // Batch-fetch media records for posts with featured_media > 0
    const mediaIds = posts.map(p => p.featured_media).filter((id: number) => id && id > 0);
    const mediaMap: Record<number, string> = {};
    if (mediaIds.length) {
      const mResp = await fetchWithRetry(
        `${wpUrl}wp-json/wp/v2/media?include=${mediaIds.join(',')}&per_page=${mediaIds.length}&_fields=id,source_url`,
        { headers: { 'Authorization': `Basic ${credentials}` } }
      );
      if (mResp.ok) {
        const arr: any[] = await mResp.json();
        for (const m of arr) if (m?.id && m?.source_url) mediaMap[m.id] = m.source_url;
      }
    }

    for (const post of posts) {
      processed++;
      try {
        const mediaId = post.featured_media;
        const mediaUrl: string | undefined = mediaId ? mediaMap[mediaId] : undefined;

        if (!mediaId || !mediaUrl) { skipped++; continue; }
        if (isCloudUrl(mediaUrl)) { skipped++; continue; }

        // 1) download
        const imgResp = await fetchWithRetry(mediaUrl, {});
        if (!imgResp.ok) throw new Error(`download ${mediaUrl}: ${imgResp.status}`);
        const buf = new Uint8Array(await imgResp.arrayBuffer());
        const contentType = imgResp.headers.get('content-type') || 'image/jpeg';
        const sizeBytes = buf.byteLength;

        // 2) upload to cloud
        const cloudUrl = await uploadToCloud(job.site_id, post.id, buf, contentType);

        // 3) swap on WP (FIFU first, inline fallback)
        const title = typeof post.title === 'string' ? post.title : (post.title?.rendered || '');
        const content = typeof post.content === 'string' ? post.content : (post.content?.rendered || '');
        await setFeaturedImageHotlink(wpUrl, credentials, post.id, cloudUrl, title, content);

        // 4) delete original WP media
        const delResp = await fetch(`${wpUrl}wp-json/wp/v2/media/${mediaId}?force=true`, {
          method: 'DELETE',
          headers: { 'Authorization': `Basic ${credentials}` },
        });
        if (delResp.ok) freedBytes += sizeBytes;

        // 5) update local posts row if it exists
        await supabase.from('posts')
          .update({ featured_image_url: cloudUrl })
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
      processed_count: processed,
      migrated_count: migrated,
      skipped_count: skipped,
      failed_count: failed,
      freed_bytes: freedBytes,
      current_page: page,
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

    // Run in background; reply immediately so UI can poll.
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
