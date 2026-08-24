// blockify-posts
// Converts existing WordPress posts whose body is ONE giant HTML string into
// paragraph-level Gutenberg blocks so Mediavine (and any in-content ad injector)
// finds many valid top-level ad slots.
//
// Zero layout change: every tag keeps its classes and inline styles. The only
// structural change is (a) unwrapping a single full-body wrapper <div> and
// (b) surrounding each top-level node with Gutenberg block comments.
//
// Supports dry_run (report only, nothing written) and is idempotent.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

import { MARKER, blockifyContent, countTopLevelBlocks, assertLossless, stripBlockComments } from "./blockify.ts";

const BUILD_TAG = 'blockify-v3-section-groups';
const PER_PAGE = 20;
const MAX_PAGES_PER_RUN = 1;   // blockify parsing is CPU-heavy; 1 page/run avoids "CPU Time exceeded"
const MAX_RUN_MS = 20_000;


const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

function normalizeWpUrl(raw: string): string {
  let u = (raw || '').trim();
  if (!u.startsWith('http://') && !u.startsWith('https://')) u = 'https://' + u;
  if (!u.endsWith('/')) u += '/';
  return u;
}

async function fetchWithRetry(url: string, init: RequestInit, retries = 2): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const resp = await fetch(url, init);
      if (resp.status >= 500 && attempt < retries) {
        await new Promise(r => setTimeout(r, 2500));
        continue;
      }
      return resp;
    } catch (e) {
      lastErr = e;
      if (attempt < retries) await new Promise(r => setTimeout(r, 2500));
    }
  }
  throw lastErr ?? new Error('fetch failed');
}

// ===================== Job runner =====================

async function setActivity(jobId: string, line: string) {
  await supabase.from('blockify_jobs').update({ current_activity: line }).eq('id', jobId);
}

async function processBatch(jobId: string) {
  const { data: job, error: jobErr } = await supabase
    .from('blockify_jobs').select('*').eq('id', jobId).maybeSingle();
  if (jobErr || !job) throw new Error(`job not found: ${jobErr?.message}`);
  if (job.status === 'completed' || job.status === 'cancelled') return;

  const { data: site } = await supabase
    .from('wordpress_sites').select('*').eq('id', job.site_id).maybeSingle();
  if (!site) throw new Error('site not found');

  const wpUrl = normalizeWpUrl(site.site_url);
  const credentials = btoa(`${site.username}:${site.application_password}`);
  const authHeaders = { 'Authorization': `Basic ${credentials}` };

  await supabase.from('blockify_jobs').update({ status: 'running' }).eq('id', jobId);

  const start = Date.now();
  let page = job.current_page || 1;
  let processed = job.processed_count || 0;
  let converted = job.converted_count || 0;
  let skipped = job.skipped_count || 0;
  let failed = job.failed_count || 0;
  let blocksBefore = Number(job.blocks_before || 0);
  let blocksAfter = Number(job.blocks_after || 0);
  let total = job.total_count || 0;
  const dryRun = !!job.dry_run;
  const failedPosts: unknown[] = Array.isArray(job.failed_posts) ? [...job.failed_posts] : [];

  const finish = async (status: 'completed' | 'running') => {
    await supabase.from('blockify_jobs').update({
      status,
      processed_count: processed, converted_count: converted, skipped_count: skipped,
      failed_count: failed, blocks_before: blocksBefore, blocks_after: blocksAfter,
      current_page: page, failed_posts: failedPosts.slice(-200),
      current_activity: status === 'completed'
        ? `${dryRun ? 'Preview' : 'Conversion'} finished — ${converted} ${dryRun ? 'would be converted' : 'converted'}, ${skipped} skipped, ${failed} failed`
        : job.current_activity,
    }).eq('id', jobId);
  };

  if (!total) {
    const headResp = await fetchWithRetry(`${wpUrl}wp-json/wp/v2/posts?per_page=1&_fields=id&status=publish,draft,future,private`, { headers: authHeaders });
    total = parseInt(headResp.headers.get('X-WP-Total') || '0', 10);
    await supabase.from('blockify_jobs').update({ total_count: total }).eq('id', jobId);
  }

  const scheduleContinue = () => {
    const url = `${Deno.env.get('SUPABASE_URL')}/functions/v1/blockify-posts`;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    EdgeRuntime.waitUntil(
      fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': serviceKey,
          'Authorization': `Bearer ${serviceKey}`,
        },
        body: JSON.stringify({ job_id: jobId, _continue: true }),
      }).catch(e => console.error('self-continue failed:', e))
    );
  };

  let pagesDone = 0;

  while (pagesDone < MAX_PAGES_PER_RUN && Date.now() - start < MAX_RUN_MS) {
    await setActivity(jobId, `Fetching posts page ${page} (${processed}/${total} processed)…`);

    const listUrl = `${wpUrl}wp-json/wp/v2/posts?per_page=${PER_PAGE}&page=${page}&context=edit&status=publish,draft,future,private&_fields=id,link,title,content`;
    const listResp = await fetchWithRetry(listUrl, { headers: authHeaders });

    if (!listResp.ok) {
      if (listResp.status === 400) { await finish('completed'); return; }
      const body = (await listResp.text().catch(() => '')).slice(0, 500);
      throw new Error(`list posts failed: ${listResp.status} ${body}`);
    }

    const posts: any[] = await listResp.json();
    if (!posts.length) { await finish('completed'); return; }

    for (const post of posts) {
      processed++;
      const slug = (post.link || '').replace(/\/$/, '').split('/').pop() || String(post.id);
      try {
        const raw: string = post?.content?.raw ?? post?.content?.rendered ?? '';
        if (!raw.trim()) { skipped++; continue; }
        if (raw.includes(MARKER) || /^\s*<!--\s*wp:/.test(raw)) { skipped++; continue; }

        const before = countTopLevelBlocks(raw);
        const { content, blockCount } = blockifyContent(raw);
        assertLossless(raw, content);

        if (blockCount <= before) { skipped++; continue; }

        blocksBefore += before;
        blocksAfter += blockCount;

        await setActivity(jobId, `${dryRun ? 'Preview' : 'Converting'}: ${slug} — ${before} → ${blockCount} blocks (${processed}/${total})`);

        if (!dryRun) {
          const putResp = await fetchWithRetry(`${wpUrl}wp-json/wp/v2/posts/${post.id}`, {
            method: 'POST',
            headers: { ...authHeaders, 'Content-Type': 'application/json' },
            body: JSON.stringify({ content }),
          });
          if (!putResp.ok) {
            const body = (await putResp.text().catch(() => '')).slice(0, 300);
            throw new Error(`update failed: ${putResp.status} ${body}`);
          }
          await supabase.from('posts')
            .update({ content })
            .eq('site_id', job.site_id)
            .eq('wordpress_post_id', post.id);
        }

        converted++;
      } catch (e) {
        failed++;
        failedPosts.push({ post_id: post.id, slug, error: e instanceof Error ? e.message : String(e) });
        console.error(`blockify failed for post ${post.id} (${slug}):`, e);
      }
    }

    page++;
    pagesDone++;
    await finish('running');

    if (posts.length < PER_PAGE) { await finish('completed'); return; }
  }

  // Hand off to a fresh invocation well before the CPU/wall limits.
  scheduleContinue();
}

// ===================== Single post =====================

async function blockifyOnePost(siteId: string, slugOrUrl: string, force = true) {
  const { data: site } = await supabase
    .from('wordpress_sites').select('*').eq('id', siteId).maybeSingle();
  if (!site) throw new Error('site not found');

  const wpUrl = normalizeWpUrl(site.site_url);
  const authHeaders = { 'Authorization': `Basic ${btoa(`${site.username}:${site.application_password}`)}` };

  let slug = (slugOrUrl || '').trim();
  if (/^https?:\/\//i.test(slug)) {
    try { slug = new URL(slug).pathname.replace(/\/+$/, '').split('/').filter(Boolean).pop() || ''; }
    catch { /* keep as-is */ }
  }
  slug = slug.replace(/^\/+|\/+$/g, '');
  if (!slug) throw new Error('Could not determine post slug');

  const lookup = `${wpUrl}wp-json/wp/v2/posts?slug=${encodeURIComponent(slug)}&context=edit&status=publish,draft,future,private&_fields=id,link,title,content`;
  const resp = await fetchWithRetry(lookup, { headers: authHeaders });
  if (!resp.ok) {
    const body = (await resp.text().catch(() => '')).slice(0, 300);
    throw new Error(`lookup failed: ${resp.status} ${body}`);
  }
  const posts: any[] = await resp.json();
  const post = posts?.[0];
  if (!post) throw new Error(`No post found for slug "${slug}"`);

  const raw: string = post?.content?.raw ?? post?.content?.rendered ?? '';
  if (!raw.trim()) return { slug, post_id: post.id, written: false, skipped_reason: 'post content is empty' };

  const alreadyBlocks = raw.includes(MARKER) || /^\s*<!--\s*wp:/.test(raw);
  if (alreadyBlocks && !force) {
    return { slug, post_id: post.id, written: false, skipped_reason: 'already uses blocks' };
  }

  // Force path: strip previous block comments and rebuild from the plain HTML.
  const source = alreadyBlocks ? stripBlockComments(raw) : raw;

  const before = countTopLevelBlocks(source);
  const { content, blockCount } = blockifyContent(source);
  assertLossless(source, content);

  // On a forced re-run the stored content already carries blocks, so a rebuild
  // that yields the same or fewer blocks is still a legitimate correction.
  if (blockCount <= before && !alreadyBlocks) {
    return { slug, post_id: post.id, blocks_before: before, blocks_after: blockCount, written: false, skipped_reason: 'nothing to split' };
  }



  const putResp = await fetchWithRetry(`${wpUrl}wp-json/wp/v2/posts/${post.id}`, {
    method: 'POST',
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ content }),
  });
  if (!putResp.ok) {
    const body = (await putResp.text().catch(() => '')).slice(0, 300);
    throw new Error(`update failed: ${putResp.status} ${body}`);
  }

  await supabase.from('posts').update({ content })
    .eq('site_id', siteId).eq('wordpress_post_id', post.id);

  return { slug, post_id: post.id, link: post.link, blocks_before: before, blocks_after: blockCount, written: true };
}


serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const body = await req.json().catch(() => ({}));
    const isContinue = !!body?._continue;
    let jobId: string | undefined = body?.job_id;
    const siteId: string | undefined = body?.site_id;
    const dryRun = !!body?.dry_run;

    let userId: string | null = null;

    if (!isContinue) {
      // Real auth guard: caller must present a valid user JWT.
      const authHeader = req.headers.get('Authorization') || '';
      const token = authHeader.replace(/^Bearer\s+/i, '');
      if (!token) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const { data: userData, error: userErr } = await supabase.auth.getUser(token);
      if (userErr || !userData?.user) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      userId = userData.user.id;
    }

    // Single-post mode: synchronous, no job row.
    const single: string | undefined = body?.post_url || body?.slug;
    if (single && !jobId) {
      if (!siteId) {
        return new Response(JSON.stringify({ error: 'site_id required' }), {
          status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const result = await blockifyOnePost(siteId, single, body?.force !== false);
      return new Response(JSON.stringify({ ...result, build: BUILD_TAG }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }


    if (!jobId) {
      if (!siteId || !userId) {
        return new Response(JSON.stringify({ error: 'site_id required' }), {
          status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const { data: existing } = await supabase.from('blockify_jobs')
        .select('id').eq('site_id', siteId).in('status', ['pending', 'running'])
        .limit(1).maybeSingle();
      if (existing) {
        jobId = existing.id;
      } else {
        const { data: created, error } = await supabase.from('blockify_jobs').insert({
          user_id: userId, site_id: siteId, dry_run: dryRun, status: 'pending',
          current_activity: dryRun ? 'Starting preview…' : 'Starting conversion…',
        }).select('id').single();
        if (error) throw error;
        jobId = created.id;
      }
    }

    const runId = jobId;
    EdgeRuntime.waitUntil(processBatch(runId).catch(async (e) => {
      console.error(`blockify error [${BUILD_TAG}]:`, e);
      await supabase.from('blockify_jobs').update({
        status: 'failed', error: e instanceof Error ? e.message : String(e),
      }).eq('id', runId);
    }));

    return new Response(JSON.stringify({ job_id: runId, started: true, build: BUILD_TAG }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
