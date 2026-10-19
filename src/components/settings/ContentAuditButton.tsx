import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { ShieldAlert, Loader2, Download, Pause, Play, RotateCw, BarChart3 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from '@/hooks/use-toast';

interface ContentJob {
  id: string;
  status: 'pending' | 'running' | 'paused' | 'done' | 'failed';
  stage: string;
  total_posts: number;
  processed_posts: number;
  findings_count: number;
  searches_used: number;
  error: string | null;
  created_at: string;
  updated_at: string;
  heartbeat_at: string | null;
}

interface FindingRow {
  slug: string;
  wp_post_id: number | null;
  title: string | null;
  post_url: string | null;
  verdict: string;
  confidence: string;
  missing: string | null;
  evidence: string | null;
  grounding_ratio: number | null;
  body_chars: number | null;
  post_status: string | null;
}

interface Props {
  siteId: string;
  siteName: string;
}

const csvEscape = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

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

const parseAnalyticsCsv = (text: string): Map<string, LocalTraffic> => {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const map = new Map<string, LocalTraffic>();
  if (!lines.length) return map;
  const head = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const find = (keys: string[]) => {
    for (const k of keys) { const i = head.findIndex((h) => h === k); if (i >= 0) return i; }
    for (const k of keys) { const i = head.findIndex((h) => h.includes(k)); if (i >= 0) return i; }
    return -1;
  };
  const urlIdx = find(['url', 'permalink', 'link', 'path', 'slug', 'page', 'title']);
  const viewsIdx = find(['views', 'pageviews', 'view', 'hits']);
  const visIdx = find(['visitors', 'unique visitors', 'visitor', 'sessions']);
  if (urlIdx < 0 || viewsIdx < 0) return map;
  for (const line of lines.slice(1)) {
    const cells = splitCsvLine(line);
    const slug = slugOf(cells[urlIdx]);
    if (!slug) continue;
    const prev = map.get(slug);
    const views = num(cells[viewsIdx]);
    const visitors = visIdx >= 0 ? num(cells[visIdx]) : 0;
    map.set(slug, prev ? { views: prev.views + views, visitors: prev.visitors + visitors } : { views, visitors });
  }
  return map;
};

const VERDICT_LABEL: Record<string, string> = {
  empty_body: 'Empty article',
  stub_article: 'Possibly incomplete article',
  placeholder_content: 'Unfinished placeholder text',
  incomplete_title: 'Incomplete title',
  nonsense_text: 'Nonsense or filler text',
  off_topic: 'Possibly unrelated to net worth',
  subject_mismatch: 'Article about a different subject',
  unverified_content: 'Information needs verification',
  title_slug_mismatch: 'Title and address name different subjects',
  gibberish_body: 'Possibly corrupted or gibberish article',
  fetch_unavailable: 'Article could not be read; check coverage',
  fake_info: 'Likely made-up information',
  fictional_money_claim: 'Fictional character given real money figures',
  thin_no_sources: 'Too little real content',
  padding: 'Mostly filler / no information',
};

export const ContentAuditButton = ({ siteId, siteName }: Props) => {
  const [job, setJob] = useState<ContentJob | null>(null);
  const [starting, setStarting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [autoRestarts, setAutoRestarts] = useState(0);
  const lastAutoRef = useRef(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const [localTraffic, setLocalTraffic] = useState<Map<string, LocalTraffic> | null>(null);
  const [localFileName, setLocalFileName] = useState('');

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
        .from('content_audit_jobs')
        .select('id, status, stage, total_posts, processed_posts, findings_count, searches_used, error, created_at, updated_at, heartbeat_at')
        .eq('site_id', siteId)
        .order('created_at', { ascending: false })
        .limit(1);
      if (cancelled) return;
      const j = (data?.[0] as ContentJob) || null;
      setJob(j);

      if (j && (j.status === 'running' || j.status === 'pending')) {
        const beat = j.heartbeat_at || j.updated_at;
        const stale = (Date.now() - new Date(beat).getTime()) / 1000;
        if (stale > 100 && Date.now() - lastAutoRef.current > 60000) {
          lastAutoRef.current = Date.now();
          try {
            await supabase.functions.invoke('content-audit', { body: { action: 'resume', jobId: j.id } });
            if (!cancelled) setAutoRestarts((n) => n + 1);
          } catch { /* retry next poll */ }
        }
      }
    };
    poll();
    const t = setInterval(poll, 3000);
    return () => { cancelled = true; clearInterval(t); };
  }, [siteId]);

  const invoke = async (body: Record<string, unknown>) => {
    const { data, error } = await supabase.functions.invoke('content-audit', { body });
    if (error) throw error;
    if ((data as { error?: string })?.error) throw new Error((data as { error: string }).error);
    return data;
  };

  const handleStart = async () => {
    setStarting(true);
    try {
      await invoke({ action: 'start', siteId });
      toast({ title: 'Content check started', description: `Reading every article on ${siteName} in the background.` });
    } catch (e) {
      toast({ title: 'Failed to start', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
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

  const handleDownload = async () => {
    if (!job) return;
    setDownloading(true);
    try {
      const rows: FindingRow[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase
          .from('content_audit_findings')
          .select('slug, wp_post_id, title, post_url, verdict, confidence, missing, evidence, grounding_ratio, body_chars, post_status')
          .eq('job_id', job.id)
          .order('verdict', { ascending: true })
          .range(from, from + 999);
        if (error) throw error;
        rows.push(...((data as FindingRow[]) || []));
        if (!data || data.length < 1000) break;
      }

      const hasLocal = !!localTraffic && localTraffic.size > 0;
      const header = ['Title', 'URL', 'WP Post ID', 'Post status', 'Problem', 'Confidence', 'Missing details',
        'Why', 'Unsupported share', 'Article length', 'Views (90 days)', 'Visitors (90 days)', 'Traffic source'];
      const lines = [header.join(',')];
      for (const r of rows) {
        const t = hasLocal ? localTraffic?.get(r.slug) : undefined;
        lines.push([
          r.title, r.post_url, r.wp_post_id, r.post_status,
          VERDICT_LABEL[r.verdict] || r.verdict, r.confidence, r.missing, r.evidence,
          r.grounding_ratio ?? '', r.body_chars ?? '',
          hasLocal ? (t?.views ?? 0) : 'not available',
          hasLocal ? (t?.visitors ?? 0) : 'not available',
          hasLocal ? `Independent Analytics export (${localFileName || 'uploaded file'})` : 'no traffic file loaded',
        ].map(csvEscape).join(','));
      }
      const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `content-audit-${siteName.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
      toast({ title: 'CSV downloaded', description: `${rows.length.toLocaleString()} articles flagged.` });
    } catch (e) {
      toast({ title: 'Download failed', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
    } finally {
      setDownloading(false);
    }
  };

  const isActive = job && (job.status === 'pending' || job.status === 'running');
  const isPaused = job?.status === 'paused';
  const isDone = job?.status === 'done';
  const pct = job && job.total_posts > 0 ? Math.min(100, Math.round((job.processed_posts / job.total_posts) * 100)) : 0;
  const lastBeat = job ? new Date(job.heartbeat_at || job.updated_at).getTime() : 0;
  const secsSinceBeat = job ? Math.round((Date.now() - lastBeat) / 1000) : 0;
  const isStalled = !!isActive && secsSinceBeat > 150;

  const fmtDur = (ms: number) => {
    const s = Math.max(0, Math.round(ms / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return h ? `${h}h ${m}m` : m ? `${m}m ${s % 60}s` : `${s}s`;
  };
  const elapsed = job ? fmtDur((isDone ? new Date(job.updated_at).getTime() : Date.now()) - new Date(job.created_at).getTime()) : '';
  const left = job ? Math.max(0, job.total_posts - job.processed_posts) : 0;
  const eta = job && job.processed_posts > 20
    ? fmtDur(((Date.now() - new Date(job.created_at).getTime()) / job.processed_posts) * left)
    : null;

  const statusChip = isStalled ? { text: 'Auto-restarting…', cls: 'bg-amber-100 text-amber-800' }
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
          {isActive || starting ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <ShieldAlert className="w-3.5 h-3.5 mr-1.5" />}
          {isActive ? 'Checking articles…' : isDone ? 'Re-run content check' : 'Content quality check'}
        </Button>
        {(isActive || isPaused) && (
          <Button variant="ghost" size="sm" onClick={handlePauseResume}>
            {isPaused ? <Play className="w-3.5 h-3.5 mr-1" /> : <Pause className="w-3.5 h-3.5 mr-1" />}
            {isPaused ? 'Resume' : 'Pause'}
          </Button>
        )}
        {isStalled && (
          <Button variant="secondary" size="sm" onClick={handlePauseResume}>
            <RotateCw className="w-3.5 h-3.5 mr-1" /> Restart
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

      {job && (
        <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="text-xs font-medium text-foreground">
              {isDone ? 'Finished' : ['staging', 'active_staging'].includes(job.stage) ? 'Step 1 of 2 — listing posts' : 'Step 2 of 2 — reading each article'}
            </div>
            {statusChip && <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${statusChip.cls}`}>{statusChip.text}</span>}
          </div>

          {(isActive || isPaused) && (
            <>
                <Progress value={['staging', 'active_staging'].includes(job.stage) ? (job.total_posts ? 6 : 3) : pct} className="h-1.5" />
              <div className="text-xs text-muted-foreground">
                {['staging', 'active_staging'].includes(job.stage)
                  ? `Loaded ${job.total_posts.toLocaleString()} posts so far…`
                  : `${job.processed_posts.toLocaleString()} done · ${left.toLocaleString()} remaining of ${job.total_posts.toLocaleString()} (${pct}%)`}
                {eta && ` · about ${eta} left`}
              </div>
            </>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <Stat label="Posts" value={job.total_posts.toLocaleString()} />
            <Stat label="Checked" value={job.processed_posts.toLocaleString()} />
            <Stat label="Problems found" value={job.findings_count.toLocaleString()} />
          </div>

          <div className="text-[11px] text-muted-foreground">
            Running for {elapsed}{isActive && ` · last activity ${secsSinceBeat}s ago`}
          </div>
          {isDone && <div className="text-[11px] text-emerald-700">✓ Check complete — download the CSV to review every flagged article.</div>}
          {job.error && <div className="text-[11px] text-destructive">{job.error}</div>}
        </div>
      )}
    </div>
  );
};
