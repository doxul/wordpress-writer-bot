// sync-wp-slugs
// Mirrors every WordPress post slug for a given site into public.wp_slug_cache
// so bulk-generate can do instant local duplicate checks instead of hitting
// the WordPress REST API. Long-running jobs self-continue under the 50s budget.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const PER_PAGE = 100;
const PARALLEL_PAGES = 5;
const MAX_RUN_MS = 45_000;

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

async function fetchPage(
  wpUrl: string,
  credentials: string,
  page: number,
): Promise<{ posts: any[]; totalEstimated: number; status: number }> {
  const url = `${wpUrl}wp-json/wp/v2/posts?status=publish,future,draft,pending,private&_fields=id,slug,status&per_page=${PER_PAGE}&page=${page}`;
  const resp = await fetch(url, { headers: { 'Authorization': `Basic ${credentials}` } });
  if (resp.status === 400) {
    // WP returns 400 when paging past the end
    return { posts: [], totalEstimated: 0, status: 400 };
  }
  if (!resp.ok) {
    throw new Error(`page ${page} failed: ${resp.status} ${(await resp.text()).slice(0, 200)}`);
  }
  const posts = await resp.json();
  const totalEstimated = parseInt(resp.headers.get('X-WP-Total') || '0', 10);
  return { posts: Array.isArray(posts) ? posts : [], totalEstimated, status: resp.status };
}

async function processJob(jobId: string) {
  const { data: job, error: jobErr } = await supabase
    .from('wp_slug_sync_jobs').select('*').eq('id', jobId).maybeSingle();
  if (jobErr || !job) throw new Error(`job not found: ${jobErr?.message}`);
  if (job.status === 'completed' || job.status === 'failed') return;

  const { data: site } = await supabase
    .from('wordpress_sites').select('*').eq('id', job.site_id).maybeSingle();
  if (!site) throw new Error('site not found');

  const wpUrl = normalizeWpUrl(site.site_url);
  const credentials = btoa(`${site.username}:${site.application_password}`);

  await supabase.from('wp_slug_sync_jobs').update({ status: 'running' }).eq('id', jobId);

  const start = Date.now();
  let page = job.current_page || 1;
  let totalSynced = job.total_synced || 0;
  let totalEstimated = job.total_estimated || 0;

  while (Date.now() - start < MAX_RUN_MS) {
    const pageNums = Array.from({ length: PARALLEL_PAGES }, (_, i) => page + i);
    // A failed page (timeout / 5xx / rate limit) must never be treated as "end of
    // posts" — that silently stopped earlier syncs ~2,000 posts short. Retry each
    // failed page up to 3 times with backoff.
    const fetchWithRetry = async (p: number) => {
      for (let attempt = 0; attempt < 3; attempt++) {
        try { return await fetchPage(wpUrl, credentials, p); }
        catch (e) {
          console.error(`page ${p} attempt ${attempt + 1} error:`, e);
          await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        }
      }
      return { posts: [], totalEstimated: 0, status: 0 };
    };
    const results = await Promise.all(pageNums.map(fetchWithRetry));

    // Still-failed pages: stop this run and resume from the first failed page.
    const firstFailed = results.findIndex((r) => r.status === 0);
    if (firstFailed !== -1) {
      const okSlice = results.slice(0, firstFailed);
      results.length = 0;
      results.push(...okSlice);
    }

    let allEmpty = firstFailed === -1;
    const rowsToUpsert: any[] = [];
    for (const r of results) {
      if (r.totalEstimated && !totalEstimated) totalEstimated = r.totalEstimated;
      if (r.posts.length > 0) {
        if (firstFailed !== -1 || r.posts.length >= PER_PAGE) allEmpty = false;
        for (const p of r.posts) {
          if (!p?.slug) continue;
          rowsToUpsert.push({
            site_id: job.site_id,
            slug: String(p.slug).toLowerCase(),
            wp_post_id: p.id || null,
            status: p.status || null,
            synced_at: new Date().toISOString(),
          });
        }
      }
    }

    // WordPress can return the same slug twice (draft + published copies, or a
    // page shift mid-sync). One repeated slug made Postgres reject the whole
    // 500-row chunk, which is why ~2,000 posts were missing. Keep one per slug.
    {
      const bySlug = new Map<string, any>();
      for (const r of rowsToUpsert) {
        const prev = bySlug.get(r.slug);
        if (!prev || r.status === 'publish') bySlug.set(r.slug, r);
      }
      rowsToUpsert.length = 0;
      rowsToUpsert.push(...bySlug.values());
    }
    if (rowsToUpsert.length > 0) {
      // Chunk upserts to keep payloads small
      for (let i = 0; i < rowsToUpsert.length; i += 500) {
        const chunk = rowsToUpsert.slice(i, i + 500);
        const { error: upErr } = await supabase
          .from('wp_slug_cache')
          .upsert(chunk, { onConflict: 'site_id,slug' });
        if (upErr) {
          console.error('upsert error:', upErr);
        } else {
          totalSynced += chunk.length;
        }
      }
    }

    page += firstFailed === -1 ? PARALLEL_PAGES : firstFailed;
    if (firstFailed !== -1) await new Promise((r) => setTimeout(r, 3000));

    await supabase.from('wp_slug_sync_jobs').update({
      current_page: page,
      total_synced: totalSynced,
      total_estimated: totalEstimated,
    }).eq('id', jobId);

    if (allEmpty) {
      await supabase.from('wp_slug_sync_jobs').update({ status: 'completed' }).eq('id', jobId);
      return;
    }
  }

  // Self-continue
  const url = `${Deno.env.get('SUPABASE_URL')}/functions/v1/sync-wp-slugs`;
  EdgeRuntime.waitUntil(
    fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
      },
      body: JSON.stringify({ job_id: jobId, _continue: true }),
    }).catch((e) => console.error('self-continue failed:', e))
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
      const { data: existing } = await supabase.from('wp_slug_sync_jobs')
        .select('id').eq('site_id', site_id).in('status', ['pending', 'running'])
        .maybeSingle();
      if (existing) {
        job_id = existing.id;
      } else {
        const { data: created, error } = await supabase.from('wp_slug_sync_jobs').insert({
          user_id, site_id, status: 'pending',
        }).select('id').single();
        if (error) throw error;
        job_id = created.id;
      }
    }

    EdgeRuntime.waitUntil(processJob(job_id).catch(async (e) => {
      console.error('sync-wp-slugs error:', e);
      await supabase.from('wp_slug_sync_jobs').update({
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
