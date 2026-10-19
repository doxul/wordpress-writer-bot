import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { isSiteStrained, STRAIN_PAUSE_MS } from './site-strain.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors'
import { stripHtml, extractClaims, HEDGE_PHRASES, fold } from '../_shared/grounding.ts'
import { fetchActivePage, isActivePost } from '../_shared/active-audit.ts'
import { inspectQuality } from './quality.ts'

// ============================================================================
// content-audit — site-wide, REPORT ONLY scan of published/scheduled articles
// looking for invented or useless content. It never edits or deletes anything
// on WordPress. Free only: the article body comes from the WordPress REST API
// and the subject check uses Wikipedia. Runs in small self-invoking batches
// behind a lease, exactly like name-audit.
// ============================================================================

const BATCH_POSTS = 40;        // posts claimed per worker batch
const WP_PAGE = 20;            // posts per WordPress REST request
const WIKI_CONC = 10;
const TIME_BUDGET_MS = 34000;
const LEASE_MS = 90000;
const WORKER_FANOUT = 4;

const FILLER = new Set([
  'net', 'worth', 'networth', 'biography', 'bio', 'birthday', 'age', 'height',
  'weight', 'wiki', 'wikipedia', 'career', 'salary', 'income', 'earnings',
  'wealth', 'fortune', 'the', 'a', 'an', 'of', 'and', 'is', 'his', 'her', 'in',
  'us', 'usa', 'uk', 'now', 'today', 'girlfriend', 'boyfriend', 'dating',
  'married', 'wife', 'husband', 'death', 'died', 'cause', 'house', 'cars',
  'lifestyle', 'instagram', 'twitter', 'how', 'much', 'what', 'who', 'when',
]);

function subjectFromSlug(slug: string): string {
  const toks = slug.split('-')
    .map((t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, ''))
    .filter((t) => t && !FILLER.has(t));
  return toks.map((t) => t.charAt(0).toUpperCase() + t.slice(1)).join(' ');
}

async function pool<T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += limit) {
    out.push(...await Promise.all(items.slice(i, i + limit).map(fn)));
  }
  return out;
}

// Free subject check: does an encyclopedia page exist for this person, and
// what does its opening say? Used as the evidence baseline for grounding.
async function wikiEvidence(name: string): Promise<{ found: boolean; text: string }> {
  if (!name || name.split(' ').length < 2) return { found: false, text: '' };
  try {
    const s = await fetch(
      `https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&list=search&srlimit=3&srsearch=${encodeURIComponent(name)}`,
      { headers: { 'User-Agent': 'cnw-content-audit/1.0' }, signal: AbortSignal.timeout(3500) },
    );
    if (!s.ok) return { found: false, text: '' };
    const sd = await s.json();
    const hits: any[] = sd?.query?.search || [];
    const nameToks = fold(name).split(' ').filter(Boolean);
    const hit = hits.find((h) => {
      const t = fold(h.title).split(' ');
      return nameToks.every((tok) => t.includes(tok));
    });
    if (!hit) return { found: false, text: '' };
    const e = await fetch(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(hit.title)}`,
      { headers: { 'User-Agent': 'cnw-content-audit/1.0' }, signal: AbortSignal.timeout(3500) },
    );
    if (!e.ok) return { found: true, text: String(hit.snippet || '') };
    const ed = await e.json();
    return { found: true, text: `${ed?.title || ''} ${ed?.description || ''} ${ed?.extract || ''}` };
  } catch {
    return { found: false, text: '' };
  }
}

interface Verdict {
  verdict: string;
  confidence: string;
  missing: string;
  evidence: string;
  groundingRatio: number;
  bodyChars: number;
}

const FICTIONAL_HINT = /\b(fictional character|fictional|character (?:in|from|on) the (?:film|movie|series|show|book|novel|game)|portrayed by|played by [A-Z])\b/i;

function judgeArticle(title: string, html: string, subject: string, wiki: { found: boolean; text: string }): Verdict {
  const text = stripHtml(html);
  const bodyChars = text.length;
  const claims = extractClaims(text, subject);
  const hedgeCount = (text.match(HEDGE_PHRASES) || []).length;
  const words = text.split(/\s+/).length || 1;
  const hedgeRatio = hedgeCount / (words / 1000);

  const ev = fold(wiki.text);
  const checkable = [...claims.names.slice(0, 40), ...claims.years.slice(0, 20)];
  let ungrounded = 0;
  const examples: string[] = [];
  for (const c of checkable) {
    const present = ev && fold(c).split(' ').every((t) => ev.includes(t));
    if (!present) {
      ungrounded++;
      if (examples.length < 5) examples.push(c);
    }
  }
  const ratio = checkable.length ? ungrounded / checkable.length : 0;

  const moneyCounts = new Map<string, number>();
  for (const m of text.match(/\$\s?[\d.,]+\s?(?:thousand|million|billion)?/gi) || []) {
    const k = m.replace(/\s+/g, '').toLowerCase();
    moneyCounts.set(k, (moneyCounts.get(k) || 0) + 1);
  }
  const repeatedMoney = moneyCounts.size <= 1 && Math.max(0, ...moneyCounts.values()) >= 6;
  const hasMoney = moneyCounts.size > 0;
  const fictionalTalk = FICTIONAL_HINT.test(text);

  const missing: string[] = [];
  if (!/\b(born|birth)\b/i.test(text)) missing.push('date of birth');
  if (claims.names.length < 3) missing.push('named people/works');
  if (!claims.years.length) missing.push('dates');
  if (!wiki.found) missing.push('no encyclopedia record for subject');

  // Fictional character written as a real person with real finances.
  if (fictionalTalk && hasMoney && bodyChars > 6000) {
    return {
      verdict: 'fictional_money_claim', confidence: 'high',
      missing: missing.join(', '),
      evidence: `article describes a fictional character yet states net-worth figures over ${bodyChars} characters`,
      groundingRatio: ratio, bodyChars,
    };
  }

  // Long article, no encyclopedia record and almost nothing checkable lines up.
  if (bodyChars > 8000 && !wiki.found && (missing.length >= 3 || claims.names.length < 4)) {
    return {
      verdict: 'unverified_content', confidence: 'low',
      missing: missing.join(', '),
      evidence: `full-length article about an unverifiable subject (no encyclopedia page; ${claims.names.length} named entities, ${claims.years.length} dates)${examples.length ? `; unsupported: ${examples.join(', ')}` : ''}`,
      groundingRatio: ratio, bodyChars,
    };
  }

  // Ratio comparisons are only meaningful against a substantial reference text.
  // An encyclopedia one-paragraph summary mentions almost nothing, so a high
  // ratio there says nothing about the article being invented.
  if (bodyChars > 8000 && wiki.text.length >= 2000 && checkable.length >= 12 && ratio >= 0.9) {
    return {
      verdict: 'unverified_content', confidence: 'low',
      missing: missing.join(', '),
      evidence: `${ungrounded}/${checkable.length} specifics appear in no source (e.g. ${examples.join(', ')})`,
      groundingRatio: ratio, bodyChars,
    };
  }

  if (repeatedMoney && !wiki.found) {
    return {
      verdict: 'unverified_content', confidence: 'low',
      missing: missing.join(', '),
      evidence: 'the same money figure is repeated throughout and the subject has no encyclopedia record',
      groundingRatio: ratio, bodyChars,
    };
  }

  if (hedgeRatio > 4 || (hedgeCount >= 6 && bodyChars < 9000)) {
    return {
      verdict: 'padding', confidence: 'medium',
      missing: missing.join(', '),
      evidence: `${hedgeCount} "no information available" style phrases — mostly filler`,
      groundingRatio: ratio, bodyChars,
    };
  }

  if (bodyChars < 2500) {
    return {
      verdict: 'thin_no_sources', confidence: 'high',
      missing: missing.join(', '),
      evidence: `article body only ${bodyChars} characters`,
      groundingRatio: ratio, bodyChars,
    };
  }

  return { verdict: 'ok', confidence: 'high', missing: missing.join(', '), evidence: '', groundingRatio: ratio, bodyChars };
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

  let currentJobId: string | null = null;
  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || '');
    currentJobId = typeof body.jobId === 'string' ? body.jobId : null;
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    if (action === 'status') {
      const { data: job } = await supabase.from('content_audit_jobs').select('*').eq('id', body.jobId).maybeSingle();
      return json({ job });
    }

    if (action === 'start' || action === 'active_start') {
      const siteId = String(body?.siteId || '');
      if (!siteId) return json({ error: 'siteId required' }, 400);
      const authHeader = req.headers.get('Authorization') || '';
      const userClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!,
        { global: { headers: { Authorization: authHeader } } });
      const { data: { user } } = await userClient.auth.getUser();
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const { data: site } = await supabase.from('wordpress_sites').select('*').eq('id', siteId).maybeSingle();
      if (!site) return json({ error: 'Site not found' }, 404);

      const { data: existing } = await supabase.from('content_audit_jobs').select('*')
        .eq('site_id', siteId).in('status', ['pending', 'running', 'paused'])
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (existing) return json({ job: existing, resumed: true });

      const { data: job, error } = await supabase.from('content_audit_jobs')
        .insert({ user_id: site.user_id || user.id, site_id: siteId, status: 'pending', stage: action === 'active_start' ? 'active_staging' : 'staging' })
        .select().single();
      if (error) return json({ error: error.message }, 500);
      await invokeWorker(job.id);
      return json({ job });
    }

    if (action === 'pause' || action === 'resume') {
      const { data: job } = await supabase.from('content_audit_jobs').select('*').eq('id', body.jobId).maybeSingle();
      if (!job) return json({ error: 'Job not found' }, 404);
      if (action === 'pause') {
        await supabase.from('content_audit_jobs').update({ status: 'paused' }).eq('id', job.id);
      } else {
        await supabase.from('content_audit_jobs').update({ status: 'pending', error: null, worker_token: null, lease_expires_at: null }).eq('id', job.id);
        const fan = job.stage === 'scanning' ? WORKER_FANOUT : 1;
        for (let i = 0; i < fan; i++) await invokeWorker(job.id);
      }
      const { data: updated } = await supabase.from('content_audit_jobs').select('*').eq('id', job.id).single();
      return json({ job: updated });
    }

    if (action === 'work') {
      const { data: job } = await supabase.from('content_audit_jobs').select('*').eq('id', body.jobId).maybeSingle();
      if (!job) return json({ error: 'Job not found' }, 404);
      if (job.status === 'paused' || job.status === 'done') return json({ ok: true, stopped: job.status });

      const now = Date.now();
      const parallelStage = job.stage === 'scanning';
      if (!parallelStage) {
        const leaseActive = job.lease_expires_at && new Date(job.lease_expires_at).getTime() > now;
        if (leaseActive && job.worker_token && job.worker_token !== body.token) return json({ ok: true, busy: true });
      }
      const token = crypto.randomUUID();
      await supabase.from('content_audit_jobs').update({
        status: 'running',
        ...(parallelStage ? {} : { worker_token: token }),
        lease_expires_at: new Date(now + LEASE_MS).toISOString(),
        heartbeat_at: new Date(now).toISOString(),
      }).eq('id', job.id);

      const started = Date.now();
      const { data: site } = await supabase.from('wordpress_sites').select('*').eq('id', job.site_id).single();
      const siteUrl = (site?.site_url || '').replace(/\/+$/, '');
      const auth = 'Basic ' + btoa(`${site?.username}:${site?.application_password}`);

      if (job.stage === 'active_staging') {
        let page = Number(job.last_slug || '1'), idx = job.total_posts || 0;
        let done = false;
        while (Date.now() - started < 20000) {
          const inventory = await fetchActivePage(siteUrl, auth, page);
          const rows = inventory.posts.map((p, offset) => ({ job_id: job.id, idx: idx + offset, slug: p.slug, wp_post_id: p.id, status: p.status }));
          if (rows.length) {
            const { error } = await supabase.from('content_audit_posts').upsert(rows, { onConflict: 'job_id,idx' });
            if (error) throw error;
          }
          idx += rows.length; page++; done = inventory.done;
          const { error } = await supabase.from('content_audit_jobs').update({ last_slug: String(page), total_posts: idx, heartbeat_at: new Date().toISOString(), stage: done ? 'scanning' : 'active_staging' }).eq('id', job.id);
          if (error) throw error;
          if (done) break;
        }
        await invokeWorker(job.id, token);
        return json({ ok: true, staged: idx, stage: done ? 'scanning' : 'active_staging' });
      }

      // ---- staging: copy the cached slug list into the work queue ----------
      if (job.stage === 'staging') {
        let after = job.last_slug || '';
        let idx = job.total_posts || 0;
        while (Date.now() - started < TIME_BUDGET_MS) {
          const { data: res, error } = await supabase.rpc('content_audit_stage_chunk', {
            p_job_id: job.id, p_site_id: job.site_id, p_after_slug: after, p_start_idx: idx, p_limit: 5000,
          });
          if (error) return json({ error: error.message }, 500);
          const inserted = Number((res as any)?.inserted || 0);
          const last = (res as any)?.last_slug as string | null;
          idx += inserted;
          if (!last || last === after) break;
          after = last;
          await supabase.from('content_audit_jobs').update({
            last_slug: after, total_posts: idx, heartbeat_at: new Date().toISOString(),
            lease_expires_at: new Date(Date.now() + LEASE_MS).toISOString(),
          }).eq('id', job.id);
          if (inserted === 0) break;
        }
        const { data: prog } = await supabase.rpc('content_audit_progress', { p_job_id: job.id });
        const remaining = Number((prog as any)?.[0]?.remaining || 0);
        const done = Number((prog as any)?.[0]?.done || 0);
        const cacheCount = (await supabase.from('wp_slug_cache').select('slug', { count: 'exact', head: true }).eq('site_id', job.site_id).gt('slug', after)).count ?? 0;
        const stillStaging = remaining + done < idx || cacheCount > 0;
        await supabase.from('content_audit_jobs').update({
          total_posts: idx, last_slug: after, stage: stillStaging ? 'staging' : 'scanning',
        }).eq('id', job.id);
        const fan = stillStaging ? 1 : WORKER_FANOUT;
        for (let i = 0; i < fan; i++) await invokeWorker(job.id, token);
        return json({ ok: true, stage: stillStaging ? 'staging' : 'scanning', staged: idx });
      }

      // ---- scanning: claim a block, fetch bodies, judge, record ------------
      let searches = 0;
      let processed = 0;
      let findings = 0;

      let strained = false;
      while (!strained && Date.now() - started < TIME_BUDGET_MS) {
        const { data: claimed, error: cErr } = await supabase.rpc('content_audit_claim_batch', {
          p_job_id: job.id, p_worker: token, p_limit: BATCH_POSTS, p_stale_seconds: 240,
        });
        if (cErr) return json({ error: cErr.message }, 500);
        const batch = (claimed as any[]) || [];
        if (!batch.length) break;

        // Fetch article bodies in bulk from WordPress.
        const withIds = batch.filter((b) => b.wp_post_id);
        const bodies = new Map<number, { title: string; content: string; status: string }>();
        for (let i = 0; i < withIds.length; i += WP_PAGE) {
          const ids = withIds.slice(i, i + WP_PAGE).map((b) => b.wp_post_id);
          try {
            const t0 = Date.now();
            const r = await fetch(
              `${siteUrl}/wp-json/wp/v2/posts?include=${ids.join(',')}&per_page=${WP_PAGE}&status=publish,future&_fields=id,slug,status,title,content`,
              { headers: { Authorization: auth, Accept: 'application/json' }, signal: AbortSignal.timeout(8000) },
            );
            if (isSiteStrained(r.status, Date.now() - t0)) strained = true;
            if (r.status === 429 || r.status === 503) break;
            if (!r.ok) throw new Error(`WordPress body fetch [${r.status}]: ${(await r.text()).slice(0, 250)}`);
            const rows = await r.json();
            if (!Array.isArray(rows)) throw new Error('WordPress body response is not a list');
            for (const p of rows) {
              if (!isActivePost(p.status)) continue;
              bodies.set(Number(p.id), {
                title: String(p?.title?.rendered || ''),
                content: String(p?.content?.rendered || ''),
                status: String(p?.status || ''),
              });
            }
          } catch (e) { throw e; }
        }

        // Site throttled: leave this batch unmarked (reclaimed later) and back off.
        if (strained && bodies.size < withIds.length) break;

        // Free encyclopedia evidence per subject.
        const subjects = batch.map((b) => subjectFromSlug(b.slug));
        const wikiResults = await pool(subjects, WIKI_CONC, (s) => wikiEvidence(s));
        searches += subjects.length;

        const rows: any[] = [];
        for (let i = 0; i < batch.length; i++) {
          const b = batch[i];
          const post = b.wp_post_id ? bodies.get(Number(b.wp_post_id)) : undefined;
          if (!post) {
            rows.push({ job_id: job.id, site_id: job.site_id, slug: b.slug, wp_post_id: b.wp_post_id, title: subjects[i], post_url: `${siteUrl}/${b.slug}/`, verdict: 'fetch_unavailable', confidence: 'low', missing: 'body unavailable', evidence: 'Post was not returned by the active-status request: it may have changed status or been removed. Not quality-checked.', grounding_ratio: 0, body_chars: null, post_status: b.status });
            continue;
          }
          const quality = inspectQuality(post.title, b.slug, post.content);
          const v = judgeArticle(post.title, post.content, subjects[i], wikiResults[i]);
          const verdicts = [...quality.map((q) => ({ ...q, missing: '', groundingRatio: 0, bodyChars: stripHtml(post.content).length })), ...(v.verdict === 'ok' ? [] : [v])];
          for (const v of verdicts) rows.push({
            job_id: job.id, site_id: job.site_id, slug: b.slug, wp_post_id: b.wp_post_id,
            title: post.title || subjects[i],
            post_url: b.wp_post_id ? `${siteUrl}/?p=${b.wp_post_id}` : `${siteUrl}/${b.slug}/`,
            verdict: v.verdict, confidence: v.confidence, missing: v.missing, evidence: v.evidence,
            grounding_ratio: Number(v.groundingRatio.toFixed(2)), body_chars: v.bodyChars,
            post_status: post.status || b.status,
          });
        }
        if (rows.length) {
          const { error } = await supabase.from('content_audit_findings').insert(rows);
          if (error) throw error;
          findings += rows.length;
        }
        await supabase.rpc('content_audit_mark_done', { p_job_id: job.id, p_idxs: batch.map((b) => b.idx) });
        processed += batch.length;
        await supabase.rpc('content_audit_bump', {
          p_job_id: job.id, p_searches: subjects.length, p_processed: batch.length, p_findings: rows.length,
        });
      }

      const { data: prog } = await supabase.rpc('content_audit_progress', { p_job_id: job.id });
      const remaining = Number((prog as any)?.[0]?.remaining || 0);
      const done = Number((prog as any)?.[0]?.done || 0);
      if (remaining === 0) {
        await supabase.from('content_audit_jobs').update({ status: 'done', stage: 'done' }).eq('id', job.id);
        return json({ ok: true, done: true, processed: done });
      }
      if (strained) {
        // Back off: this worker retires so concurrency drops; one survivor resumes after the pause.
        await supabase.from('content_audit_jobs').update({ heartbeat_at: new Date().toISOString() }).eq('id', job.id);
        if (Math.random() < 1 / WORKER_FANOUT) { await new Promise((r) => setTimeout(r, Math.min(STRAIN_PAUSE_MS, 8000))); await invokeWorker(job.id); }
        return json({ ok: true, backedOff: true, processed, remaining });
      }
      await invokeWorker(job.id);
      return json({ ok: true, processed, findings, searches, remaining });
    }

    return json({ error: `Unknown action "${action}"` }, 400);
  } catch (e) {
    console.error('content-audit error:', e);
    if (currentJobId) {
      const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
      await db.from('content_audit_jobs').update({ error: (e as Error)?.message || String(e), heartbeat_at: new Date().toISOString() }).eq('id', currentJobId);
    }
    return json({ error: (e as Error)?.message || String(e) }, 500);
  }
});

async function invokeWorker(jobId: string, token?: string) {
  const url = `${Deno.env.get('SUPABASE_URL')}/functions/v1/content-audit`;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 1500);
  try {
    await fetch(url, {
      method: 'POST',
      signal: ctl.signal,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
        'apikey': Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      },
      body: JSON.stringify({ action: 'work', jobId, token }),
    });
  } catch { /* expected */ } finally { clearTimeout(t); }
}
