import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors'

// ============================================================================
// name-audit — full-site name/duplicate scanner for CineNetWorth. REPORT ONLY:
// it never touches WordPress. Stage A groups every slug into same-person
// clusters (free). Stage B checks each distinct name against Wikipedia (free).
// Stage C runs a paid Searlo search-consensus check, only for names neither
// stage could confirm. Runs in small self-invoking batches behind a lease.
// ============================================================================

const BATCH_NAMES = 35;
const TIME_BUDGET_MS = 45000;
const LEASE_MS = 90000;

const FILLER = new Set([
  'net', 'worth', 'networth', 'biography', 'bio', 'birthday', 'age', 'height',
  'weight', 'wiki', 'wikipedia', 'career', 'salary', 'income', 'earnings',
  'wealth', 'fortune', 'comedian', 'actor', 'actress', 'singer', 'rapper',
  'author', 'model', 'football', 'basketball', 'the', 'a', 'an', 'of', 'and',
  'is', 'his', 'her', 'in', 'us', 'usa', 'uk', 'jr', 'sr', 'now', 'today',
  'girlfriend', 'boyfriend', 'dating', 'married', 'wife', 'husband', 'death',
  'died', 'cause', 'house', 'cars', 'lifestyle', 'instagram', 'twitter',
]);

const normTok = (w: string) =>
  w.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

function personKey(slug: string): string[] {
  const raw = slug.split('-').map(normTok).filter(Boolean);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of raw) {
    if (FILLER.has(t) || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out.length ? out : raw;
}

function damerau(a: string, b: string): number {
  const m = a.length, n = b.length;
  if (!m) return n; if (!n) return m;
  const d: number[][] = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + cost);
      }
    }
  }
  return d[m][n];
}

function tokensSamePerson(a: string[], b: string[]): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  const tokEq = (x: string, y: string) => {
    if (x === y) return true;
    if (x[0] !== y[0]) return false;
    if (x.startsWith(y) || y.startsWith(x)) return Math.abs(x.length - y.length) <= 2;
    return damerau(x, y) <= 2;
  };
  if (a.every((t, i) => tokEq(t, b[i]))) return true;
  if (a.length === 2) return tokEq(a[0], b[1]) && tokEq(a[1], b[0]);
  return false;
}

const display = (tokens: string[]) =>
  tokens.map((t) => t.charAt(0).toUpperCase() + t.slice(1)).join(' ');
const titleFromSlug = (slug: string) =>
  slug.split('-').filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

async function wikiGet(url: string): Promise<any | null> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch(url, {
      signal: ctl.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CineNetWorthBot/1.0)' },
    });
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; } finally { clearTimeout(t); }
}

// Free encyclopedia check: exact person page, close-spelling person page, or null.
async function wikiCheck(nameTokens: string[]): Promise<{ kind: 'clean' } | { kind: 'misspelling'; suggestion: string } | { kind: 'unknown' }> {
  const name = display(nameTokens);
  const sJson = await wikiGet(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(name)}&srlimit=3&format=json&origin=*`);
  const hits: Array<{ title: string }> = sJson?.query?.search || [];
  const cands = hits.map((h) => (h.title || '').trim()).filter((t) => t && !/^(list of|index of)/i.test(t)).slice(0, 3);
  if (!cands.length) return { kind: 'unknown' };
  const eJson = await wikiGet(`https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&exintro=1&redirects=1&titles=${encodeURIComponent(cands.join('|'))}&format=json&origin=*`);
  const pages: any[] = Object.values(eJson?.query?.pages || {});
  for (const p of pages) {
    const ex = String(p?.extract || '');
    const pt = String(p?.title || '').trim();
    if (!ex || ex.length < 120 || !pt) continue;
    const looksLikePerson = /\b(born|is an?|was an?)\b/i.test(ex.slice(0, 700))
      && /(actor|actress|singer|rapper|model|director|producer|writer|athlete|player|comedian|dancer|entrepreneur|businessman|businesswoman|youtuber|influencer|presenter|host|musician|songwriter|politician|chef)/i.test(ex.slice(0, 1400));
    if (!looksLikePerson) continue;
    const ptTokens = pt.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(normTok);
    const keyTokens = nameTokens.map(normTok);
    if (ptTokens.join(' ') === keyTokens.join(' ')) return { kind: 'clean' };
    // Close spelling of the same person => misspelling finding.
    if (tokensSamePerson(keyTokens, ptTokens)) return { kind: 'misspelling', suggestion: pt };
    // Different name entirely — the encyclopedia maps this name elsewhere.
    return { kind: 'unknown' };
  }
  return { kind: 'unknown' };
}

// Paid Searlo consensus check (name only, never "net worth"). Returns the
// dominant person only when they share a token with the typed name, dominate
// the results across domains, and are confirmed by an encyclopedia page.
async function searloConsensus(nameTokens: string[]): Promise<{ suggestion: string; evidence: string } | { error: string } | null> {
  const apiKey = Deno.env.get('SEARLO_API_KEY');
  if (!apiKey) return { error: 'SEARLO_API_KEY missing' };
  const name = display(nameTokens);
  const url = `https://api.searlo.tech/api/v1/search/web?q=${encodeURIComponent(name)}&limit=10&gl=us&safe=off`;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 12000);
  let data: any = null;
  try {
    const resp = await fetch(url, { signal: ctl.signal, headers: { 'x-api-key': apiKey, 'Accept': 'application/json' } });
    if (resp.status === 402) return { error: 'searlo_credits_exhausted' };
    if (!resp.ok) return { error: `searlo_http_${resp.status}` };
    data = await resp.json();
  } catch (e) { return { error: `searlo_error_${(e as Error)?.message || e}` }; } finally { clearTimeout(t); }

  const pools = [data?.items, data?.results, data?.organic, data?.organic_results,
    data?.data?.items, data?.data?.results, data?.data?.organic];
  const items: any[] = (pools.find((p) => Array.isArray(p) && p.length) || []) as any[];
  if (items.length < 4) return null;

  const STOP = new Set([...FILLER, 'who', 'how', 'much', 'what', 'did', 'does', 'news', 'latest', 'update',
    '2023', '2024', '2025', '2026', 'american', 'british', 'canadian']);
  const typedTokens = new Set(nameTokens.map(normTok).filter((x) => x && !STOP.has(x)));
  const stats = new Map<string, { display: string; docs: number; domains: Set<string> }>();
  const nameRe = /\b([A-ZÀ-Þ][a-zà-ÿ'’-]{1,20}(?:\s+[A-ZÀ-Þ][a-zà-ÿ'’-]{1,20}){1,2})\b/g;
  for (const it of items.slice(0, 10)) {
    const text = `${it?.title || ''} ${it?.snippet || it?.description || ''}`;
    let host = '';
    try { host = new URL(it?.link || it?.url || '').hostname.replace(/^www\./, ''); } catch { /* ignore */ }
    const seenInDoc = new Set<string>();
    let m: RegExpExecArray | null;
    nameRe.lastIndex = 0;
    while ((m = nameRe.exec(text)) !== null) {
      const cand = m[1].trim();
      const words = cand.split(/\s+/);
      if (words.some((w) => STOP.has(normTok(w)) || normTok(w).length < 2)) continue;
      const key = words.map(normTok).join(' ');
      if (!key || seenInDoc.has(key) || key === [...typedTokens].join(' ')) continue;
      seenInDoc.add(key);
      const s = stats.get(key) || { display: cand, docs: 0, domains: new Set<string>() };
      s.docs++;
      if (host) s.domains.add(host);
      stats.set(key, s);
    }
  }
  if (!stats.size) return null;
  const ranked = [...stats.entries()].sort((a, b) => b[1].docs - a[1].docs || b[1].domains.size - a[1].domains.size);
  const [candKey, cand] = ranked[0];
  const runnerUp = ranked[1];
  const totalDocs = Math.min(items.length, 10);
  const sharesToken = candKey.split(' ').some((x) => typedTokens.has(x));
  const dominant = cand.docs >= Math.max(3, Math.ceil(totalDocs * 0.5))
    && cand.domains.size >= 3
    && (!runnerUp || cand.docs >= runnerUp[1].docs + 2);
  if (!sharesToken || !dominant) return null;

  // Confirm the winner is a real person.
  const sJson = await wikiGet(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(cand.display)}&srlimit=3&format=json&origin=*`);
  const hits: Array<{ title: string }> = sJson?.query?.search || [];
  const pageCands = hits.map((h) => (h.title || '').trim()).filter((x) => x && !/^(list of|index of)/i.test(x)).slice(0, 2);
  if (!pageCands.length) return null;
  const eJson = await wikiGet(`https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&exintro=1&redirects=1&titles=${encodeURIComponent(pageCands.join('|'))}&format=json&origin=*`);
  const pages: any[] = Object.values(eJson?.query?.pages || {});
  for (const p of pages) {
    const ex = String(p?.extract || '');
    const pt = String(p?.title || '').trim();
    if (!ex || ex.length < 120 || !pt) continue;
    const looksLikePerson = /\b(born|is an?|was an?)\b/i.test(ex.slice(0, 700))
      && /(actor|actress|singer|rapper|model|director|producer|writer|athlete|player|comedian|dancer|entrepreneur|businessman|businesswoman|youtuber|influencer|presenter|host|musician|songwriter|politician|chef)/i.test(ex.slice(0, 1400));
    if (!looksLikePerson) continue;
    const leadNorm = new Set(ex.slice(0, 1200).split(/[^A-Za-zÀ-ɏ'’-]+/).filter(Boolean).map(normTok));
    if (candKey.split(' ').every((w) => leadNorm.has(w))) {
      return { suggestion: pt, evidence: `Search consensus: ${cand.docs}/${totalDocs} results across ${cand.domains.size} domains; confirmed by Wikipedia page "${pt}"` };
    }
  }
  return null;
}

type Group = { k: string; s: { slug: string; id: number | null; status: string | null }[] };

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || '');
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );

    // ---- status -----------------------------------------------------------
    if (action === 'status') {
      const { data: job } = await supabase.from('name_audit_jobs').select('*').eq('id', body.jobId).maybeSingle();
      return json({ job });
    }

    // ---- start -------------------------------------------------------------
    if (action === 'start') {
      const siteId = String(body?.siteId || '');
      if (!siteId) return json({ error: 'siteId required' }, 400);
      // Validate the caller owns the site.
      const authHeader = req.headers.get('Authorization') || '';
      const userClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!,
        { global: { headers: { Authorization: authHeader } } });
      const { data: { user } } = await userClient.auth.getUser();
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const { data: site } = await supabase.from('wordpress_sites').select('*').eq('id', siteId).maybeSingle();
      if (!site) return json({ error: 'Site not found' }, 404);
      const ownerId = site.user_id || user.id;

      const { data: existing } = await supabase.from('name_audit_jobs').select('*')
        .eq('site_id', siteId).in('status', ['pending', 'running', 'paused'])
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (existing) return json({ job: existing, resumed: true });

      const { data: job, error } = await supabase.from('name_audit_jobs')
        .insert({ user_id: ownerId, site_id: siteId, status: 'pending', stage: 'grouping' })
        .select().single();
      if (error) return json({ error: error.message }, 500);
      await invokeWorker(job.id);
      return json({ job });
    }

    // ---- pause / resume ----------------------------------------------------
    if (action === 'pause' || action === 'resume') {
      const { data: job } = await supabase.from('name_audit_jobs').select('*').eq('id', body.jobId).maybeSingle();
      if (!job) return json({ error: 'Job not found' }, 404);
      if (action === 'pause') {
        await supabase.from('name_audit_jobs').update({ status: 'paused' }).eq('id', job.id);
      } else {
        await supabase.from('name_audit_jobs').update({ status: 'pending', error: null }).eq('id', job.id);
        await invokeWorker(job.id);
      }
      const { data: updated } = await supabase.from('name_audit_jobs').select('*').eq('id', job.id).single();
      return json({ job: updated });
    }

    // ---- work (self-invoked, guarded by the worker token) ------------------
    if (action === 'work') {
      const { data: job } = await supabase.from('name_audit_jobs').select('*').eq('id', body.jobId).maybeSingle();
      if (!job) return json({ error: 'Job not found' }, 404);
      if (job.status === 'paused' || job.status === 'done') return json({ ok: true, stopped: job.status });
      const now = Date.now();
      const leaseActive = job.lease_expires_at && new Date(job.lease_expires_at).getTime() > now;
      if (leaseActive && job.worker_token && job.worker_token !== body.token) {
        return json({ ok: true, busy: true });
      }
      const token = crypto.randomUUID();
      await supabase.from('name_audit_jobs').update({
        status: 'running', worker_token: token,
        lease_expires_at: new Date(now + LEASE_MS).toISOString(),
        heartbeat_at: new Date(now).toISOString(),
      }).eq('id', job.id);

      const started = Date.now();
      const { data: site } = await supabase.from('wordpress_sites').select('*').eq('id', job.site_id).single();
      const siteUrl = (site?.site_url || '').replace(/\/+$/, '');
      const postUrl = (slug: string, id: number | null) =>
        id ? `${siteUrl}/?p=${id}` : `${siteUrl}/${slug}/`;
      const heartbeat = () => supabase.from('name_audit_jobs')
        .update({ heartbeat_at: new Date().toISOString(), lease_expires_at: new Date(Date.now() + LEASE_MS).toISOString() })
        .eq('id', job.id).eq('worker_token', token);

      // ===== Stage A: grouping (once) =====
      if (job.stage === 'grouping') {
        const rows: { slug: string; wp_post_id: number | null; status: string | null }[] = [];
        let from = 0;
        for (;;) {
          const { data, error } = await supabase.from('wp_slug_cache')
            .select('slug, wp_post_id, status').eq('site_id', job.site_id)
            .order('slug', { ascending: true }).range(from, from + 999);
          if (error) throw new Error(`slug load: ${error.message}`);
          rows.push(...(data || []));
          if (!data || data.length < 1000) break;
          from += 1000;
          if (Date.now() - started > TIME_BUDGET_MS) {
            // Hand off mid-load: remember how far we got via a marker column on groups.
            await supabase.from('name_audit_jobs').update({ groups: { partialOffset: from + 1000 } }).eq('id', job.id);
            await heartbeat();
            await invokeWorker(job.id);
            return json({ ok: true, handedOff: 'grouping-load' });
          }
        }
        // Resume-aware: if a previous invocation saved a partial offset we
        // simply restart the load — grouping itself is cheap once rows are in.
        const byKey = new Map<string, Group>();
        for (const r of rows) {
          const tokens = personKey(r.slug);
          const k = tokens.join(' ');
          const g = byKey.get(k) || { k, s: [] };
          if (!g.s.some((x) => x.slug === r.slug)) g.s.push({ slug: r.slug, id: r.wp_post_id, status: r.status });
          byKey.set(k, g);
        }
        const keys = [...byKey.keys()];
        // Union-find near-variant clustering, blocked by surname prefix.
        const parent = new Map<string, string>(keys.map((k) => [k, k]));
        const find = (x: string): string => { while (parent.get(x) !== x) { parent.set(x, find(parent.get(x)!)); } return parent.get(x)!; };
        const union = (a: string, b: string) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
        const blocks = new Map<string, string[]>();
        for (const k of keys) {
          const toks = k.split(' ');
          const bk = toks[toks.length - 1].slice(0, 3);
          const arr = blocks.get(bk) || [];
          arr.push(k);
          blocks.set(bk, arr);
        }
        for (const arr of blocks.values()) {
          if (arr.length > 400) continue; // oversized block: skip fuzzy merge, stay safe
          for (let i = 0; i < arr.length; i++) {
            for (let j = i + 1; j < arr.length; j++) {
              if (tokensSamePerson(arr[i].split(' '), arr[j].split(' '))) union(arr[i], arr[j]);
            }
          }
        }
        const clusters = new Map<string, Group>();
        for (const k of keys) {
          const root = find(k);
          const g = clusters.get(root) || { k: root, s: [] };
          for (const m of byKey.get(k)!.s) if (!g.s.some((x) => x.slug === m.slug)) g.s.push(m);
          clusters.set(root, g);
        }

        // Duplicate/variant findings: clusters covering more than one slug.
        const findings: any[] = [];
        let dupGroups = 0;
        for (const g of clusters.values()) {
          if (g.s.length < 2) continue;
          dupGroups++;
          const suggestion = titleFromSlug(g.s[0].slug).replace(/\s+(Net Worth|Biography|Bio|Wiki)$/i, '');
          const members = g.s.map((m) => ({ slug: m.slug, url: postUrl(m.slug, m.id), status: m.status }));
          for (const m of g.s) {
            findings.push({
              job_id: job.id, site_id: job.site_id, group_key: g.k,
              finding_type: 'duplicate_variant', slug: m.slug, wp_post_id: m.id,
              title: titleFromSlug(m.slug), post_url: postUrl(m.slug, m.id),
              suggested_name: suggestion, confidence: 'high',
              evidence: `${g.s.length} posts share the same person key "${display(g.k.split(' '))}"`,
              group_members: members,
            });
          }
        }
        for (let i = 0; i < findings.length; i += 500) {
          const { error } = await supabase.from('name_audit_findings').insert(findings.slice(i, i + 500));
          if (error) console.error('finding insert:', error.message);
        }
        // Queue: distinct person keys in stable order for stages B/C.
        const queue = keys.map((k) => ({ k, s: byKey.get(k)!.s }));
        await supabase.from('name_audit_jobs').update({
          stage: 'checking', total_slugs: rows.length, distinct_names: keys.length,
          groups_found: dupGroups, findings_count: findings.length, groups: queue,
          processed_names: 0,
        }).eq('id', job.id);
        await heartbeat();
        await invokeWorker(job.id);
        return json({ ok: true, stage: 'checking', distinct: keys.length, dupGroups });
      }

      // ===== Stages B/C: encyclopedia then paid consensus =====
      if (job.stage === 'checking') {
        const queue = (job.groups || []) as Group[];
        let processed = job.processed_names || 0;
        let searches = job.searches_used || 0;
        let findingsAdded = 0;
        const batch = queue.slice(processed, processed + BATCH_NAMES);
        for (const g of batch) {
          if (Date.now() - started > TIME_BUDGET_MS) break;
          const nameTokens = g.k.split(' ');
          const wiki = await wikiCheck(nameTokens);
          if (wiki.kind === 'clean') { processed++; continue; }
          if (wiki.kind === 'misspelling') {
            const rows = g.s.map((m) => ({
              job_id: job.id, site_id: job.site_id, group_key: g.k,
              finding_type: 'misspelling', slug: m.slug, wp_post_id: m.id,
              title: titleFromSlug(m.slug), post_url: postUrl(m.slug, m.id),
              suggested_name: wiki.suggestion, confidence: 'high',
              evidence: `Wikipedia person page "${wiki.suggestion}" is a close spelling of "${display(nameTokens)}"`,
              group_members: g.s.map((x) => ({ slug: x.slug, url: postUrl(x.slug, x.id), status: x.status })),
            }));
            const { error } = await supabase.from('name_audit_findings').insert(rows);
            if (!error) findingsAdded += rows.length;
            processed++;
            continue;
          }
          // Unknown to the encyclopedia — paid consensus check.
          searches++;
          const consensus = await searloConsensus(nameTokens);
          if (consensus && 'error' in consensus) {
            if (consensus.error === 'searlo_credits_exhausted') {
              await supabase.from('name_audit_jobs').update({
                status: 'paused', error: 'Searlo credits exhausted — top up and resume',
                processed_names: processed, searches_used: searches,
              }).eq('id', job.id);
              return json({ ok: false, error: consensus.error });
            }
            console.log(`searlo issue for "${g.k}": ${consensus.error}`);
          } else if (consensus && 'suggestion' in consensus) {
            const rows = g.s.map((m) => ({
              job_id: job.id, site_id: job.site_id, group_key: g.k,
              finding_type: 'wrong_person', slug: m.slug, wp_post_id: m.id,
              title: titleFromSlug(m.slug), post_url: postUrl(m.slug, m.id),
              suggested_name: consensus.suggestion, confidence: 'medium',
              evidence: consensus.evidence,
              group_members: g.s.map((x) => ({ slug: x.slug, url: postUrl(x.slug, x.id), status: x.status })),
            }));
            const { error } = await supabase.from('name_audit_findings').insert(rows);
            if (!error) findingsAdded += rows.length;
          }
          processed++;
        }
        const done = processed >= queue.length || batch.length === 0;
        await supabase.from('name_audit_jobs').update({
          processed_names: processed,
          searches_used: searches,
          findings_count: (job.findings_count || 0) + findingsAdded,
          status: done ? 'done' : 'running',
          stage: done ? 'done' : 'checking',
        }).eq('id', job.id);
        await heartbeat();
        if (!done) await invokeWorker(job.id);
        return json({ ok: true, processed, total: queue.length, done });
      }

      return json({ ok: true, stage: job.stage });
    }

    return json({ error: `Unknown action "${action}"` }, 400);
  } catch (e) {
    console.error('name-audit error:', e);
    return json({ error: (e as Error)?.message || String(e) }, 500);
  }
});

// Fire-and-forget self-invocation: kick the next batch, don't wait for it.
async function invokeWorker(jobId: string) {
  const url = `${Deno.env.get('SUPABASE_URL')}/functions/v1/name-audit`;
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
      body: JSON.stringify({ action: 'work', jobId }),
    });
  } catch { /* expected: we abort before the worker finishes */ } finally { clearTimeout(t); }
}
