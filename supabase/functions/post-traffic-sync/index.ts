import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors'

// ============================================================================
// post-traffic-sync — caches 90-day per-post traffic for a WordPress site so
// the name-audit CSV can show how much traffic each post gets. READ ONLY on
// WordPress. Two sources:
//   1. Independent Analytics, through a small reader endpoint on the site
//      (wp-snippet.php in this folder) — views + visitors.
//   2. Google Analytics 4, through the Site Kit report datapoint — views.
// Whatever is unavailable is recorded as unavailable with a reason. Numbers
// are never estimated or invented.
// ============================================================================

const TIME_BUDGET_MS = 32000;
const IA_PER_PAGE = 2000;
const GA_LIMIT = 5000;

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

interface Site { id: string; site_url: string; username: string; application_password: string }

const authHeaders = (s: Site) => ({
  Authorization: `Basic ${btoa(`${s.username}:${s.application_password}`)}`,
  Accept: 'application/json',
});

const base = (s: Site) => s.site_url.replace(/\/+$/, '');

const slugFromPath = (path: string): { slug: string | null; postId: number | null } => {
  const clean = (path || '').split('#')[0];
  const pMatch = clean.match(/[?&]p=(\d+)/);
  const pathOnly = clean.split('?')[0].replace(/\/+$/, '');
  const seg = pathOnly.split('/').filter(Boolean).pop() || null;
  return { slug: seg ? decodeURIComponent(seg).toLowerCase() : null, postId: pMatch ? Number(pMatch[1]) : null };
};

async function slugsForPostIds(siteId: string, ids: number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  for (let i = 0; i < ids.length; i += 400) {
    const { data } = await supabase.from('wp_slug_cache')
      .select('slug, wp_post_id').eq('site_id', siteId).in('wp_post_id', ids.slice(i, i + 400));
    for (const r of data || []) if (r.wp_post_id) out.set(r.wp_post_id, r.slug);
  }
  return out;
}

async function postIdsForSlugs(siteId: string, slugs: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (let i = 0; i < slugs.length; i += 400) {
    const { data } = await supabase.from('wp_slug_cache')
      .select('slug, wp_post_id').eq('site_id', siteId).in('slug', slugs.slice(i, i + 400));
    for (const r of data || []) if (r.wp_post_id) out.set(r.slug, r.wp_post_id);
  }
  return out;
}

async function upsertChunks(rows: Record<string, unknown>[]) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase.from('post_traffic_stats')
      .upsert(rows.slice(i, i + 500), { onConflict: 'site_id,slug' });
    if (error) throw new Error(`upsert: ${error.message}`);
  }
}

async function invokeWorker(jobId: string) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 1500);
  try {
    await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/post-traffic-sync`, {
      method: 'POST',
      signal: ctl.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
        apikey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      },
      body: JSON.stringify({ action: 'work', jobId }),
    });
  } catch { /* fire and forget */ } finally { clearTimeout(t); }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || '');

    if (action === 'start') {
      const siteId = String(body?.siteId || '');
      if (!siteId) return json({ error: 'siteId required' }, 400);
      const windowDays = Math.min(365, Math.max(1, Number(body?.windowDays) || 90));
      const { data: site } = await supabase.from('wordpress_sites').select('*').eq('id', siteId).maybeSingle();
      if (!site) return json({ error: 'Site not found' }, 404);

      const { data: active } = await supabase.from('post_traffic_sync_jobs').select('*')
        .eq('site_id', siteId).in('status', ['pending', 'running'])
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (active) {
        await invokeWorker(active.id);
        return json({ job: active, resumed: true });
      }

      const end = new Date();
      const start = new Date(end.getTime() - windowDays * 86400000);
      const { data: job, error } = await supabase.from('post_traffic_sync_jobs').insert({
        site_id: siteId,
        status: 'pending',
        stage: 'independent_analytics',
        window_days: windowDays,
        start_date: start.toISOString().slice(0, 10),
        end_date: end.toISOString().slice(0, 10),
      }).select().single();
      if (error) return json({ error: error.message }, 500);
      await invokeWorker(job.id);
      return json({ job });
    }

    if (action === 'work') {
      const { data: job } = await supabase.from('post_traffic_sync_jobs').select('*').eq('id', body.jobId).maybeSingle();
      if (!job) return json({ error: 'Job not found' }, 404);
      if (job.status === 'done' || job.status === 'failed') return json({ ok: true, stopped: job.status });

      const { data: siteRow } = await supabase.from('wordpress_sites').select('*').eq('id', job.site_id).single();
      const site = siteRow as unknown as Site;
      const started = Date.now();
      const patch = (p: Record<string, unknown>) =>
        supabase.from('post_traffic_sync_jobs')
          .update({ ...p, heartbeat_at: new Date().toISOString() }).eq('id', job.id);
      await patch({ status: 'running', error: null });

      // ---- Stage 1: Independent Analytics via the site reader endpoint -----
      if (job.stage === 'independent_analytics') {
        let page = job.ia_page || 1;
        let total = job.ia_rows || 0;
        for (;;) {
          const url = `${base(site)}/wp-json/cnw-traffic/v1/views?start=${job.start_date}&end=${job.end_date}`
            + `&page=${page}&per_page=${IA_PER_PAGE}`;
          const res = await fetch(url, { headers: authHeaders(site) });
          if (res.status === 404) {
            await patch({
              stage: 'google_analytics',
              ia_available: false,
              ia_note: 'Independent Analytics reader endpoint not installed on the site',
            });
            break;
          }
          const text = await res.text();
          if (!res.ok) {
            await patch({
              stage: 'google_analytics',
              ia_available: false,
              ia_note: `Independent Analytics request failed [${res.status}]: ${text.slice(0, 300)}`,
            });
            break;
          }
          let payload: { rows?: { post_id: number; views: number; visitors: number }[]; error?: string };
          try { payload = JSON.parse(text); } catch { payload = { error: text.slice(0, 300) }; }
          if (payload.error || !Array.isArray(payload.rows)) {
            await patch({
              stage: 'google_analytics',
              ia_available: false,
              ia_note: `Independent Analytics reader error: ${payload.error || 'unexpected response'}`,
            });
            break;
          }

          const rows = payload.rows.filter((r) => Number(r.post_id) > 0);
          if (rows.length) {
            const map = await slugsForPostIds(job.site_id, rows.map((r) => Number(r.post_id)));
            const upserts = rows
              .filter((r) => map.has(Number(r.post_id)))
              .map((r) => ({
                site_id: job.site_id,
                slug: map.get(Number(r.post_id))!,
                wp_post_id: Number(r.post_id),
                ia_views: Number(r.views) || 0,
                ia_visitors: Number(r.visitors) || 0,
                window_days: job.window_days,
                fetched_at: new Date().toISOString(),
              }));
            await upsertChunks(upserts);
            total += upserts.length;
          }

          page += 1;
          await patch({ ia_page: page, ia_rows: total, ia_available: true, ia_note: null });
          if (rows.length < IA_PER_PAGE) {
            await patch({ stage: 'google_analytics' });
            break;
          }
          if (Date.now() - started > TIME_BUDGET_MS) {
            await invokeWorker(job.id);
            return json({ ok: true, handedOff: 'independent_analytics', rows: total });
          }
        }
      }

      // ---- Stage 2: Google Analytics 4 via Site Kit ------------------------
      const { data: fresh } = await supabase.from('post_traffic_sync_jobs').select('*').eq('id', job.id).single();
      if (fresh?.stage === 'google_analytics') {
        let offset = fresh.ga_offset || 0;
        let total = fresh.ga_rows || 0;
        for (;;) {
          const url = `${base(site)}/wp-json/google-site-kit/v1/modules/analytics-4/data/report`
            + `?startDate=${fresh.start_date}&endDate=${fresh.end_date}`
            + `&metrics[0][name]=screenPageViews&dimensions[0][name]=pagePath`
            + `&limit=${GA_LIMIT}&offset=${offset}`;
          const res = await fetch(url, { headers: authHeaders(site) });
          const text = await res.text();
          if (!res.ok) {
            let note = `Google Analytics request failed [${res.status}]: ${text.slice(0, 300)}`;
            if (text.includes('missing_required_scopes')) {
              note = 'Google Analytics access not granted — reconnect Google in Site Kit and allow the Analytics permission';
            }
            await patch({ status: 'done', ga_available: false, ga_note: note });
            return json({ ok: true, done: true, gaAvailable: false });
          }
          let payload: { rows?: { dimensionValues?: { value: string }[]; metricValues?: { value: string }[] }[] };
          try { payload = JSON.parse(text); } catch { payload = {}; }
          const rows = payload.rows || [];

          const byslug = new Map<string, number>();
          for (const r of rows) {
            const path = r.dimensionValues?.[0]?.value || '';
            const views = Number(r.metricValues?.[0]?.value) || 0;
            const { slug } = slugFromPath(path);
            if (!slug) continue;
            byslug.set(slug, (byslug.get(slug) || 0) + views);
          }
          if (byslug.size) {
            const slugs = [...byslug.keys()];
            const idMap = await postIdsForSlugs(job.site_id, slugs);
            const upserts = slugs.filter((s) => idMap.has(s)).map((s) => ({
              site_id: job.site_id,
              slug: s,
              wp_post_id: idMap.get(s)!,
              ga_views: byslug.get(s)!,
              window_days: fresh.window_days,
              fetched_at: new Date().toISOString(),
            }));
            await upsertChunks(upserts);
            total += upserts.length;
          }

          offset += rows.length || GA_LIMIT;
          await patch({ ga_offset: offset, ga_rows: total, ga_available: true, ga_note: null });
          if (rows.length < GA_LIMIT) break;
          if (Date.now() - started > TIME_BUDGET_MS) {
            await invokeWorker(job.id);
            return json({ ok: true, handedOff: 'google_analytics', rows: total });
          }
        }
        await patch({ status: 'done' });
        return json({ ok: true, done: true });
      }

      await patch({ status: 'done' });
      return json({ ok: true, done: true });
    }

    return json({ error: `Unknown action "${action}"` }, 400);
  } catch (e) {
    console.error('post-traffic-sync error:', e);
    return json({ error: (e as Error)?.message || String(e) }, 500);
  }
});
