import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors'

// ============================================================================
// post-merge — applies the duplicate-merge decisions staged by the app.
// For every "loser" post in a group it sets the WordPress status to `private`
// (never deletes). The 301 rules themselves are exported by the app as a
// Redirection-plugin import file. Runs in batches behind a lease, so it
// survives the 50s function limit and a closed browser tab.
// ============================================================================

const LEASE_MS = 90000;
const TIME_BUDGET_MS = 34000;
const CONC = 5;                 // parallel WordPress writes
const BATCH_PAUSE_MS = 1500;    // breather between batches, keeps the site fast

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false } },
  );

  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || 'work');

    if (action === 'pause' || action === 'resume') {
      const jobId = String(body?.jobId || '');
      if (!jobId) return json({ error: 'jobId required' }, 400);
      if (action === 'pause') {
        await supabase.from('post_merge_jobs')
          .update({ status: 'paused', worker_token: null, lease_expires_at: null, updated_at: new Date().toISOString() })
          .eq('id', jobId);
        return json({ ok: true });
      }
      await supabase.from('post_merge_jobs')
        .update({ status: 'pending', error: null, worker_token: null, lease_expires_at: null, updated_at: new Date().toISOString() })
        .eq('id', jobId);
      await invokeWorker(jobId);
      return json({ ok: true });
    }

    if (action === 'start') {
      const jobId = String(body?.jobId || '');
      if (!jobId) return json({ error: 'jobId required' }, 400);
      await supabase.from('post_merge_jobs')
        .update({ status: 'pending', stage: 'applying', error: null, worker_token: null, lease_expires_at: null })
        .eq('id', jobId);
      await invokeWorker(jobId);
      return json({ ok: true });
    }

    if (action !== 'work') return json({ error: `Unknown action "${action}"` }, 400);

    // ---- worker ------------------------------------------------------------
    const jobId = String(body?.jobId || '');
    if (!jobId) return json({ error: 'jobId required' }, 400);

    const { data: job } = await supabase.from('post_merge_jobs').select('*').eq('id', jobId).maybeSingle();
    if (!job) return json({ error: 'Job not found' }, 404);
    if (job.status === 'paused' || job.status === 'done') return json({ ok: true, status: job.status });

    const now = Date.now();
    const leaseActive = job.lease_expires_at && new Date(job.lease_expires_at).getTime() > now;
    if (leaseActive && job.worker_token && job.worker_token !== body?.token) {
      return json({ ok: true, skipped: 'another worker holds the lease' });
    }
    const token = crypto.randomUUID();
    await supabase.from('post_merge_jobs').update({
      status: 'running',
      stage: 'applying',
      worker_token: token,
      heartbeat_at: new Date().toISOString(),
      lease_expires_at: new Date(now + LEASE_MS).toISOString(),
      updated_at: new Date().toISOString(),
    }).eq('id', job.id);

    const { data: site } = await supabase.from('wordpress_sites').select('*').eq('id', job.site_id).maybeSingle();
    if (!site) {
      await supabase.from('post_merge_jobs').update({ status: 'failed', error: 'Site not found' }).eq('id', job.id);
      return json({ error: 'Site not found' }, 404);
    }
    const base = String(site.site_url || '').replace(/\/+$/, '').replace(/^(?!https?:\/\/)/, 'https://');
    const auth = 'Basic ' + btoa(`${site.username}:${site.application_password}`);

    const isRevert = String(job.mode || '') === 'revert';

    const setStatus = async (id: number, status: string): Promise<{ ok: boolean; status: number; err?: string }> => {
      for (const type of ['posts', 'pages']) {
        const r = await fetch(`${base}/wp-json/wp/v2/${type}/${id}`, {
          method: 'POST',
          headers: { Authorization: auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ status }),
        });
        if (r.ok) return { ok: true, status: r.status };
        const txt = await r.text();
        if (r.status === 404 && type === 'posts') continue;   // maybe a page
        return { ok: false, status: r.status, err: txt.slice(0, 200) };
      }
      return { ok: false, status: 404, err: 'Post not found on WordPress' };
    };

    const started = Date.now();
    let processed = 0, redirected = 0, failed = 0, batches = 0;

    while (Date.now() - started < TIME_BUDGET_MS) {
      const { data: fresh } = await supabase.from('post_merge_jobs').select('status').eq('id', job.id).maybeSingle();
      if (fresh?.status === 'paused') return json({ ok: true, paused: true });

      const { data: pending } = await supabase.from('post_merge_actions')
        .select('id, wp_post_id, slug, post_status')
        .eq('job_id', job.id)
        .eq('role', 'loser')
        .eq('action', 'pending')
        .order('group_index', { ascending: true })
        .limit(job.batch_size || 100);


      if (!pending || pending.length === 0) {
        await supabase.from('post_merge_jobs').update({
          status: 'done', stage: 'done', worker_token: null, lease_expires_at: null,
          heartbeat_at: new Date().toISOString(), updated_at: new Date().toISOString(),
        }).eq('id', job.id);
        return json({ ok: true, done: true });
      }

      for (let i = 0; i < pending.length; i += CONC) {
        const slice = pending.slice(i, i + CONC);
        await Promise.all(slice.map(async (a) => {
          if (!a.wp_post_id) {
            failed++;
            await supabase.from('post_merge_actions')
              .update({ action: 'failed', error: 'No WordPress post id', applied_at: new Date().toISOString() })
              .eq('id', a.id);
            return;
          }
          try {
            const target = isRevert ? String(a.post_status || 'publish') : 'private';
            const r = await setStatus(a.wp_post_id, target);
            processed++;
            if (r.ok) redirected++; else failed++;
            await supabase.from('post_merge_actions').update({
              action: r.ok ? (isRevert ? 'reverted' : 'redirected') : 'failed',
              http_status: r.status,
              error: r.ok ? null : r.err || `HTTP ${r.status}`,
              applied_at: new Date().toISOString(),
            }).eq('id', a.id);

          } catch (e) {
            processed++; failed++;
            await supabase.from('post_merge_actions').update({
              action: 'failed', error: (e as Error)?.message || String(e), applied_at: new Date().toISOString(),
            }).eq('id', a.id);
          }
        }));
        await supabase.from('post_merge_jobs').update({
          heartbeat_at: new Date().toISOString(),
          lease_expires_at: new Date(Date.now() + LEASE_MS).toISOString(),
          processed_posts: (job.processed_posts || 0) + processed,
          redirected_count: (job.redirected_count || 0) + redirected,
          failed_count: (job.failed_count || 0) + failed,
          updated_at: new Date().toISOString(),
        }).eq('id', job.id).eq('worker_token', token);
      }

      batches++;
      await supabase.from('post_merge_jobs')
        .update({ batches_done: (job.batches_done || 0) + batches })
        .eq('id', job.id).eq('worker_token', token);
      await new Promise((r) => setTimeout(r, BATCH_PAUSE_MS));
    }

    // Out of time: hand over to a fresh worker with the same lease.
    await invokeWorker(job.id, token);
    return json({ ok: true, processed, redirected, failed, handoff: true });
  } catch (e) {
    console.error('post-merge error:', e);
    return json({ error: (e as Error)?.message || String(e) }, 500);
  }
});

async function invokeWorker(jobId: string, leaseToken?: string) {
  const url = `${Deno.env.get('SUPABASE_URL')}/functions/v1/post-merge`;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 1500);
  try {
    await fetch(url, {
      method: 'POST',
      signal: ctl.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
        apikey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      },
      body: JSON.stringify({ action: 'work', jobId, token: leaseToken }),
    });
  } catch { /* expected: we abort before the worker finishes */ } finally { clearTimeout(t); }
}
