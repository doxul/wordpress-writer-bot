import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { UserCheck, Loader2, Download, Pause, Play, RotateCw, BarChart3 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from '@/hooks/use-toast';

interface AuditJob {
  id: string;
  status: 'pending' | 'running' | 'paused' | 'done' | 'failed';
  stage: string;
  total_slugs: number;
  distinct_names: number;
  groups_found: number;
  processed_names: number;
  searches_used: number;
  findings_count: number;
  error: string | null;
  created_at: string;
  updated_at: string;
  heartbeat_at: string | null;
  groups: {
    aliasKey?: string | null;
    poolKey?: string | null;
    poolDone?: boolean;
    canonKey?: string | null;
    fuzzyKey?: string | null;
    collapsed?: boolean;
    verified?: boolean;
    unmerged?: number;
    verifyKey?: string | null;
    verifyMerged?: number;
    dupeKey?: string | null;
    paidChecks?: number;
    skippedNotMisspelled?: number;
    lookalikeKey?: string;
    lookalikeFound?: number;
    lookalikeTotal?: number;
    lookalikeDone?: number;
    lookalikeUpdatedAt?: string;

  } | null;

}

interface FindingRow {
  finding_type: string;
  title: string | null;
  post_url: string | null;
  wp_post_id: number | null;
  slug: string;
  suggested_name: string | null;
  confidence: string;
  evidence: string | null;
  group_key: string;
  group_members: { slug: string; url: string; status: string | null }[];
}

interface Props {
  siteId: string;
  siteName: string;
}

const csvEscape = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// ---- Reading an Independent Analytics export from the user's computer -------
const splitCsvLine = (line: string): string[] => {
  const out: string[] = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',' || c === ';' || c === '\t') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
};

const slugOf = (value: string): string | null => {
  const raw = (value || '').trim();
  if (!raw) return null;
  const path = raw.replace(/^https?:\/\/[^/]+/i, '').split('?')[0].split('#')[0].replace(/\/+$/, '');
  const seg = path.split('/').filter(Boolean).pop();
  if (!seg) return null;
  try { return decodeURIComponent(seg).toLowerCase(); } catch { return seg.toLowerCase(); }
};

const num = (v: string) => Number(String(v || '').replace(/[^0-9.-]/g, '')) || 0;

interface LocalTraffic { views: number; visitors: number }

/** Parses an Independent Analytics CSV export into slug -> views/visitors. */
const parseAnalyticsCsv = (text: string): Map<string, LocalTraffic> => {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const map = new Map<string, LocalTraffic>();
  if (!lines.length) return map;
  const head = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const find = (keys: string[]) => {
    for (const k of keys) {
      const i = head.findIndex((h) => h === k);
      if (i >= 0) return i;
    }
    for (const k of keys) {
      const i = head.findIndex((h) => h.includes(k));
      if (i >= 0) return i;
    }
    return -1;
  };
  const urlIdx = find(['url', 'permalink', 'link', 'path', 'slug', 'page', 'title']);
  const viewsIdx = find(['views', 'pageviews', 'view', 'hits', 'impressions']);
  const visIdx = find(['visitors', 'unique visitors', 'visitor', 'sessions']);

  if (urlIdx < 0 || viewsIdx < 0) return map;
  for (const line of lines.slice(1)) {
    const cells = splitCsvLine(line);
    const slug = slugOf(cells[urlIdx]);
    if (!slug) continue;
    const prev = map.get(slug);
    const views = num(cells[viewsIdx]);
    const visitors = visIdx >= 0 ? num(cells[visIdx]) : 0;
    map.set(slug, prev
      ? { views: prev.views + views, visitors: prev.visitors + visitors }
      : { views, visitors });
  }
  return map;
};


interface TrafficJob {
  id: string;
  status: string;
  stage: string;
  window_days: number;
  ia_rows: number;
  ia_available: boolean | null;
  ia_note: string | null;
  ga_rows: number;
  ga_available: boolean | null;
  ga_note: string | null;
  updated_at: string;
}

export const NameAuditButton = ({ siteId, siteName }: Props) => {
  const [job, setJob] = useState<AuditJob | null>(null);
  const [traffic, setTraffic] = useState<TrafficJob | null>(null);
  const [refreshingTraffic, setRefreshingTraffic] = useState(false);
  const [starting, setStarting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [autoRestarts, setAutoRestarts] = useState(0);
  const lastAutoRef = useRef(0);
  const samplesRef = useRef<{ t: number; n: number }[]>([]);
  const [rate, setRate] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [localTraffic, setLocalTraffic] = useState<Map<string, LocalTraffic> | null>(null);
  const [localFileName, setLocalFileName] = useState<string>('');

  const handlePickAnalyticsCsv = async (file: File | undefined) => {
    if (!file) return;
    try {
      const map = parseAnalyticsCsv(await file.text());
      if (!map.size) throw new Error('No page rows with views were found in that file.');
      setLocalTraffic(map);
      setLocalFileName(file.name);
      toast({ title: 'Analytics file loaded', description: `${map.size.toLocaleString()} pages ready to merge into the CSV.` });
    } catch (e) {
      toast({ title: 'Could not read that file', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
    }
  };


  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      const { data } = await supabase
        .from('name_audit_jobs')
        .select('id, status, stage, total_slugs, distinct_names, groups_found, processed_names, searches_used, findings_count, error, created_at, updated_at, heartbeat_at, groups')
        .eq('site_id', siteId)
        .order('created_at', { ascending: false })
        .limit(1);
      if (cancelled) return;
      const j = (data?.[0] as AuditJob) || null;
      setJob(j);

      // Live throughput over the last ~2 minutes, so the ETA reflects the
      // current parallel pace rather than the whole run's average.
      if (j && j.stage === 'checking') {
        const s = samplesRef.current;
        s.push({ t: Date.now(), n: j.processed_names });
        while (s.length > 2 && Date.now() - s[0].t > 120000) s.shift();
        const first = s[0], last = s[s.length - 1];
        const mins = (last.t - first.t) / 60000;
        setRate(mins > 0.3 ? Math.round((last.n - first.n) / mins) : null);
      }

      // Auto-restart a stalled scan so it keeps going without manual clicks.
      if (j && (j.status === 'running' || j.status === 'pending')) {
        const beat = j.heartbeat_at || j.updated_at;
        const stale = (Date.now() - new Date(beat).getTime()) / 1000;
        if (stale > 100 && Date.now() - lastAutoRef.current > 60000) {
          lastAutoRef.current = Date.now();
          try {
            await supabase.functions.invoke('name-audit', { body: { action: 'resume', jobId: j.id } });
            if (!cancelled) setAutoRestarts((n) => n + 1);
          } catch { /* retry on next poll */ }
        }
      }
      const { data: tj } = await supabase
        .from('post_traffic_sync_jobs')
        .select('id, status, stage, window_days, ia_rows, ia_available, ia_note, ga_rows, ga_available, ga_note, updated_at')
        .eq('site_id', siteId)
        .order('created_at', { ascending: false })
        .limit(1);
      if (!cancelled) setTraffic((tj?.[0] as TrafficJob) || null);
    };
    poll();
    const t = setInterval(poll, 3000);
    return () => { cancelled = true; clearInterval(t); };
  }, [siteId]);

  const handleRefreshTraffic = async () => {
    setRefreshingTraffic(true);
    try {
      const { data, error } = await supabase.functions.invoke('post-traffic-sync', {
        body: { action: 'start', siteId, windowDays: 90 },
      });
      if (error) throw error;
      if ((data as { error?: string })?.error) throw new Error((data as { error: string }).error);
      toast({ title: 'Collecting traffic numbers', description: 'Last 90 days per post. This runs in the background.' });
    } catch (e) {
      toast({ title: 'Could not collect traffic', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
    } finally {
      setRefreshingTraffic(false);
    }
  };


  const invoke = async (body: Record<string, unknown>) => {
    const { data, error } = await supabase.functions.invoke('name-audit', { body });
    if (error) throw error;
    if (data?.error) throw new Error(data.error);
    return data;
  };

  const handleStart = async () => {
    setStarting(true);
    try {
      await invoke({ action: 'start', siteId });
      toast({ title: 'Name audit started', description: `Scanning every post on ${siteName}. This runs in the background.` });
    } catch (e) {
      toast({ title: 'Failed to start audit', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
    } finally {
      setStarting(false);
    }
  };

  const handlePauseResume = async () => {
    if (!job) return;
    try {
      await invoke({ action: job.status === 'paused' ? 'resume' : 'pause', jobId: job.id });
    } catch (e) {
      toast({ title: 'Action failed', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
    }
  };

  const handleNudge = async () => {
    if (!job) return;
    try {
      await invoke({ action: 'resume', jobId: job.id });
      toast({ title: 'Scan restarted', description: 'It continues from where it stopped.' });
    } catch (e) {
      toast({ title: 'Restart failed', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
    }
  };

  const handleRegroup = async () => {
    setStarting(true);
    try {
      await invoke({ action: 'regroup', siteId });
      toast({
        title: 'Re-matching every post',
        description: 'Free pass over all posts with the new rules — no search credits are used for this.',
      });
    } catch (e) {
      toast({ title: 'Could not start re-match', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
    } finally {
      setStarting(false);
    }
  };



  const handleDownload = async () => {
    if (!job) return;
    setDownloading(true);
    try {
      const rows: FindingRow[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase
          .from('name_audit_findings')
          .select('finding_type, title, post_url, wp_post_id, slug, suggested_name, confidence, evidence, group_key, group_members')
          .eq('job_id', job.id)
          .order('group_key', { ascending: true })
          .range(from, from + 999);
        if (error) throw error;
        rows.push(...((data as FindingRow[]) || []));
        if (!data || data.length < 1000) break;
      }
      // Drop noisy suggestions: self-matches, surname-only/partial names and
      // film/show/game titles. Duplicate + misspelling rows are kept as-is.
      const keep = (r: FindingRow) => {
        if (r.finding_type !== 'wrong_person') return true;
        const s = (r.suggested_name || '').trim();
        if (!s) return false;
        if (/[()\[\]:!?"]|\b(film|movie|series|tv|season|episode|show|game|album|song|band|novel|book|franchise|character)\b/i.test(s)) return false;
        const sTok = s.toLowerCase().replace(/[^a-z\s'-]/g, ' ').split(/\s+/).filter(Boolean);
        if (sTok.length < 2 || sTok.length > 4) return false;
        const nTok = (r.group_key || '').split(/\s+/).filter(Boolean);
        const key = (a: string[]) => [...a].sort().join(' ');
        if (key(sTok) === key(nTok)) return false;
        if (sTok.length < nTok.length && sTok.every((t) => nTok.includes(t))) return false;
        if (!sTok.some((t) => nTok.includes(t))) return false;
        return true;
      };
      // Group the report into clear sections so amounts, couples and people
      // never get mixed up when you read it.
      const sectionOf = (r: FindingRow) => {
        if (r.finding_type === 'couple') return '1 Couples pages (left alone)';
        if (r.finding_type === 'misspelling' || r.finding_type === 'wrong_person') return '2 Wrong names';
        if (r.finding_type === 'amount_near') return '5 Money figures — same figure, different question (review only)';
        if ((r.group_key || '').startsWith('amount:')) return '4 Money figure duplicates';
        return '3 Person duplicate groups';
      };
      const order = ['1', '2', '3', '4', '5'];
      const filtered = rows.filter(keep).sort((a, b) => {
        const sa = sectionOf(a), sb = sectionOf(b);
        const d = order.indexOf(sa[0]) - order.indexOf(sb[0]);
        return d !== 0 ? d : (a.group_key || '').localeCompare(b.group_key || '');
      });


      // Cached 90-day traffic for this site, joined by slug (post id as backup).
      const bySlug = new Map<string, { ia_views: number; ia_visitors: number; ga_views: number }>();
      const byId = new Map<number, { ia_views: number; ia_visitors: number; ga_views: number }>();
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase
          .from('post_traffic_stats')
          .select('slug, wp_post_id, ia_views, ia_visitors, ga_views')
          .eq('site_id', siteId)
          .range(from, from + 999);
        if (error) break;
        for (const t of data || []) {
          const v = { ia_views: t.ia_views || 0, ia_visitors: t.ia_visitors || 0, ga_views: t.ga_views || 0 };
          bySlug.set(t.slug, v);
          if (t.wp_post_id) byId.set(t.wp_post_id, v);
        }
        if (!data || data.length < 1000) break;
      }
      const hasLocal = !!localTraffic && localTraffic.size > 0;
      const hasTraffic = hasLocal || bySlug.size > 0;
      const sourceNote = hasLocal
        ? `Independent Analytics export (${localFileName || 'uploaded file'})`
        : [
            traffic?.ia_available ? 'Independent Analytics' : traffic?.ia_note || 'Independent Analytics unavailable',
            traffic?.ga_available ? 'Google Analytics' : traffic?.ga_note || 'Google Analytics unavailable',
          ].join(' / ');

      const statusOf = (r: FindingRow) =>
        (r.group_members || []).find((m) => m.slug === r.slug)?.status || '';
      const header = ['Section', 'Title', 'URL', 'WP Post ID', 'Status', 'Finding Type', 'Suggested Name', 'Confidence', 'Evidence', 'Group', 'Group Person', 'Other Posts In Group',
        'Views (90 days)', 'Visitors (90 days)', 'Google views (90 days)', 'Traffic source'];
      const lines = [header.join(',')];
      const titleCase = (s: string) => s.split(' ').filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
      for (const r of filtered) {
        const others = (r.group_members || []).filter((m) => m.slug !== r.slug)
          .map((m) => `${(m as any).url || (m as any).post_url || m.slug} (${m.status || '?'})`).join(' | ');
        const local = hasLocal ? localTraffic!.get(r.slug) : undefined;
        const t = bySlug.get(r.slug) || (r.wp_post_id ? byId.get(r.wp_post_id) : undefined);
        const views = local ? local.views : t?.ia_views;
        const visitors = local ? local.visitors : t?.ia_visitors;
        const cell = (n: number | undefined) => (hasTraffic ? n ?? 0 : 'not available');
        lines.push([
          sectionOf(r).slice(2), r.title, r.post_url, r.wp_post_id, statusOf(r),
          r.finding_type, r.suggested_name, r.confidence, r.evidence, r.group_key,
          (r.suggested_name || '').trim() || titleCase(r.group_key || ''), others,
          cell(views), cell(visitors), hasLocal ? '' : cell(t?.ga_views),
          hasTraffic ? sourceNote : 'no traffic data collected yet',
        ].map(csvEscape).join(','));
      }



      const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `name-audit-${siteName.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
      toast({ title: 'CSV downloaded', description: `${filtered.length.toLocaleString()} findings exported (${(rows.length - filtered.length).toLocaleString()} noisy rows filtered out).` });
    } catch (e) {
      toast({ title: 'Download failed', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
    } finally {
      setDownloading(false);
    }
  };

  const isActive = job && (job.status === 'pending' || job.status === 'running');
  const isPaused = job?.status === 'paused';
  const isDone = job?.status === 'done';
  const pct = job && job.distinct_names > 0
    ? Math.min(100, Math.round((job.processed_names / job.distinct_names) * 100))
    : 0;

  const lastBeat = job ? new Date(job.heartbeat_at || job.updated_at).getTime() : 0;
  const secsSinceBeat = job ? Math.round((Date.now() - lastBeat) / 1000) : 0;
  const isStalled = !!isActive && secsSinceBeat > 150;

  const fmtDur = (ms: number) => {
    const s = Math.max(0, Math.round(ms / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return h ? `${h}h ${m}m` : m ? `${m}m ${s % 60}s` : `${s}s`;
  };
  const elapsed = job ? fmtDur((isDone ? new Date(job.updated_at).getTime() : Date.now()) - new Date(job.created_at).getTime()) : '';
  const left = job ? Math.max(0, job.distinct_names - job.processed_names) : 0;
  const remaining = job && job.stage === 'checking' && rate && rate > 0
    ? fmtDur((left / rate) * 60000)
    : job && job.stage === 'checking' && job.processed_names > 5
      ? fmtDur(((Date.now() - new Date(job.created_at).getTime()) / job.processed_names) * left)
      : null;

  // Which part of step 2 is running, taken from the saved cursors.
  const g = job?.groups || {};
  const lookalikeDone = Number(g.lookalikeDone || 0);
  const lookalikeTotal = Number(g.lookalikeTotal || 0);
  const lookalikePct = lookalikeTotal > 0 ? Math.min(100, Math.round((lookalikeDone / lookalikeTotal) * 100)) : 0;
  const sub = job?.stage !== 'linking' ? null
    : g.aliasKey !== 'done' ? { text: 'matching short and stage names to real names', cursor: g.aliasKey }
    : g.poolKey !== 'done' ? { text: 'indexing full names', cursor: g.poolKey }
    : g.canonKey !== 'done' ? { text: 'joining every spelling to one person', cursor: g.canonKey }
    : g.fuzzyKey !== 'done' ? { text: 'merging one-letter spelling variants', cursor: g.fuzzyKey }
    : !g.verified ? { text: 'double-checking that no name was left out', cursor: g.verifyKey }
    : { text: 'building the duplicate groups', cursor: g.dupeKey };


  // Rough position through the alphabet, so the bar moves during step 2.
  const alphaPct = (() => {
    const c = (sub?.cursor || '').toLowerCase().charCodeAt(0);
    if (!c || Number.isNaN(c)) return 0;
    if (c < 97 || c > 122) return 5;
    return Math.min(100, Math.round(((c - 97) / 26) * 100));
  })();

  const stageLabel = isDone ? 'Finished'
    : job?.stage === 'active_inventory' ? 'Listing published and scheduled posts'
    : job?.stage === 'grouping' ? 'Step 1 of 4 — grouping posts by person'
    : job?.stage === 'linking' ? `Step 2 of 4 — ${sub?.text || 'linking names'}`
    : job?.stage === 'lookalike' ? 'Step 3 of 4 — comparing names against each other (free)'
    : job?.stage === 'checking' ? 'Step 4 of 4 — checking each name'
    : job?.stage || '';


  const statusChip = isActive && job?.error ? { text: 'Retrying after error', cls: 'bg-destructive/10 text-destructive' }
    : isStalled ? { text: 'Auto-restarting…', cls: 'bg-amber-100 text-amber-800' }
    : isActive ? { text: 'Running', cls: 'bg-blue-100 text-blue-800' }
    : isPaused ? { text: 'Paused', cls: 'bg-muted text-muted-foreground' }
    : isDone ? { text: 'Complete', cls: 'bg-emerald-100 text-emerald-800' }
    : job?.status === 'failed' ? { text: 'Failed', cls: 'bg-destructive/10 text-destructive' }
    : null;

  const Stat = ({ label, value }: { label: string; value: string }) => (
    <div className="rounded-md border bg-background px-2 py-1.5">
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="text-sm font-medium text-foreground">{value}</div>
    </div>
  );

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 flex-wrap">
        <Button variant="outline" size="sm" onClick={handleStart} disabled={!!isActive || starting}>
          {isActive || starting ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <UserCheck className="w-3.5 h-3.5 mr-1.5" />}
          {isActive ? 'Auditing names…' : isDone ? 'Re-run name audit' : 'Name audit'}
        </Button>
        <Button variant="outline" size="sm" onClick={handleRegroup} disabled={starting}>
          <RotateCw className="w-3.5 h-3.5 mr-1.5" /> Re-match all posts (free)
        </Button>
        {(isActive || isPaused) && (
          <Button variant="ghost" size="sm" onClick={handlePauseResume}>
            {isPaused ? <Play className="w-3.5 h-3.5 mr-1" /> : <Pause className="w-3.5 h-3.5 mr-1" />}
            {isPaused ? 'Resume' : 'Pause'}
          </Button>
        )}
        {isStalled && (
          <Button variant="secondary" size="sm" onClick={handleNudge}>
            <RotateCw className="w-3.5 h-3.5 mr-1" /> Restart scan
          </Button>
        )}
        {job && (job.findings_count > 0 || isDone) && (
          <Button variant="ghost" size="sm" onClick={handleDownload} disabled={downloading}>
            {downloading ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Download className="w-3.5 h-3.5 mr-1" />}
            CSV ({job.findings_count.toLocaleString()})
          </Button>
        )}
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(e) => { handlePickAnalyticsCsv(e.target.files?.[0]); e.target.value = ''; }}
        />
        <Button variant="ghost" size="sm" onClick={() => fileRef.current?.click()}>
          <BarChart3 className="w-3.5 h-3.5 mr-1" />
          {localTraffic ? `Traffic file: ${localTraffic.size.toLocaleString()} pages` : 'Use my analytics file'}
        </Button>

      </div>

      {traffic && (
        <div className="rounded-lg border bg-muted/20 p-3 text-[11px] space-y-1">
          <div className="text-xs font-medium text-foreground">
            Traffic numbers — {traffic.status === 'done' ? 'ready' : 'collecting…'}
          </div>
          <div className="text-muted-foreground">
            Site analytics: {traffic.ia_available === false ? traffic.ia_note || 'not available' : `${traffic.ia_rows.toLocaleString()} posts`}
          </div>
          <div className="text-muted-foreground">
            Google Analytics: {traffic.ga_available === false ? traffic.ga_note || 'not available' : `${traffic.ga_rows.toLocaleString()} posts`}
          </div>
          {traffic.ia_available === false && (
            <div className="text-muted-foreground">
              To read your own site's visit counts, add{' '}
              <a href="/independent-analytics-reader.txt" download className="underline">this small snippet</a>{' '}
              to the site once (WPCode → Add Snippet → PHP), then press Traffic again.
            </div>
          )}
        </div>
      )}

      {job && (
        <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="text-xs font-medium text-foreground">{stageLabel}</div>
            {statusChip && (
              <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${statusChip.cls}`}>{statusChip.text}</span>
            )}
          </div>

          {(isActive || isPaused) && (
            <>
              <Progress
                value={job.stage === 'checking' ? pct : job.stage === 'linking' ? Math.max(3, alphaPct) : job.stage === 'lookalike' ? Math.max(3, lookalikePct) : job.total_slugs ? 8 : 3}
                className="h-1.5"
              />
              <div className="text-xs text-muted-foreground">
                {['grouping', 'active_inventory'].includes(job.stage)
                  ? `Loaded ${job.total_slugs.toLocaleString()} posts so far…`
                  : job.stage === 'linking'
                    ? `${job.distinct_names.toLocaleString()} names being tidied up${sub?.cursor && sub.cursor !== 'done' ? ` · currently around “${String(sub.cursor).slice(0, 18)}”` : ''}${g.verifyMerged ? ` · ${Number(g.verifyMerged).toLocaleString()} names folded into the right person` : ''} · name checks start after this step`
                    : job.stage === 'lookalike'
                      ? `${lookalikeDone.toLocaleString()} candidate names checked${lookalikeTotal > 0 ? ` of ${lookalikeTotal.toLocaleString()} (${lookalikePct}%)` : ''} · wrong names found: ${Number(g.lookalikeFound || 0).toLocaleString()}${g.lookalikeKey ? ` · currently around “${String(g.lookalikeKey).slice(0, 18)}”` : ''} · no credits used in this step`
                      : `${job.processed_names.toLocaleString()} done · ${Math.max(0, job.distinct_names - job.processed_names).toLocaleString()} remaining of ${job.distinct_names.toLocaleString()} names (${pct}%)`}
                {job.stage === 'checking' && rate !== null && ` · ${rate.toLocaleString()} names/min`}
                {job.stage === 'checking' && remaining && ` · about ${remaining} left`}
              </div>



            </>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <Stat label="Posts" value={job.total_slugs.toLocaleString()} />
            <Stat label="Distinct people" value={job.distinct_names.toLocaleString()} />
            <Stat label="Findings" value={job.findings_count.toLocaleString()} />
            <Stat label="Paid searches" value={job.searches_used.toLocaleString()} />
          </div>

          <div className="text-[11px] text-muted-foreground">
            Duplicate groups: {job.groups_found.toLocaleString()} · Running for {elapsed}
            {isActive && ` · last activity ${secsSinceBeat}s ago`}
          </div>

          <div className="text-[11px] text-muted-foreground">
            Names paid to check: {(g.paidChecks ?? job.searches_used).toLocaleString()} · Skipped as correctly
            spelled: {(g.skippedNotMisspelled ?? 0).toLocaleString()}
            {typeof g.unmerged === 'number' && g.unmerged > 0 && ` · names still to fold into a group: ${g.unmerged.toLocaleString()}`}
          </div>


          {isStalled && (
            <div className="text-[11px] text-amber-700">
              Paused for {Math.round(secsSinceBeat / 60)} min — it is being restarted automatically and will carry on from where it stopped.
            </div>
          )}
          {autoRestarts > 0 && (
            <div className="text-[11px] text-muted-foreground">Auto-restarts so far: {autoRestarts}</div>
          )}
          {isDone && (
            <div className="text-[11px] text-emerald-700">✓ Scan complete — download the CSV to review every match.</div>
          )}
          {job.error && <div className="text-[11px] text-destructive">{job.error}</div>}
        </div>
      )}
    </div>
  );
};

