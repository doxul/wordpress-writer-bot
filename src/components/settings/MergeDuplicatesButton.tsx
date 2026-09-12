import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { GitMerge, Loader2, Download, Pause, Play, RotateCw, BarChart3, FileDown, Undo2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from '@/hooks/use-toast';

// ---------------------------------------------------------------------------
// Merge duplicates: every group of same-person posts is collapsed onto the
// version with the most traffic. Losers are set to private on WordPress and
// exported as 301 rules for the Redirection plugin. Nothing is deleted.
// ---------------------------------------------------------------------------

interface Props {
  siteId: string;
  siteName: string;
}

interface MergeJob {
  id: string;
  mode: string;
  status: 'pending' | 'running' | 'paused' | 'done' | 'failed';
  stage: string;
  batch_size: number;
  total_groups: number;
  total_posts: number;
  processed_posts: number;
  redirected_count: number;
  failed_count: number;
  batches_done: number;
  error: string | null;
  created_at: string;
  updated_at: string;
  heartbeat_at: string | null;
}

interface FindingRow {
  finding_type: string;
  title: string | null;
  post_url: string | null;
  wp_post_id: number | null;
  slug: string;
  group_key: string;
  group_members: { slug: string; url: string; status: string | null }[] | null;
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
    map.set(slug, prev ? { views: prev.views + views, visitors: prev.visitors + visitors } : { views, visitors });
  }
  return map;
};

interface Member {
  slug: string;
  wp_post_id: number | null;
  title: string | null;
  post_url: string | null;
  status: string;
  views: number;
  visitors: number;
}

const isPublished = (s: string) => /publish/i.test(s || '');

/**
 * Groups that are just amounts of money ("100k", "500k net worth at 30", "1 million dollars")
 * are not people, so they are never merged.
 */
const MONEY_WORDS = new Set([
  'net', 'worth', 'k', 'm', 'b', 'mil', 'million', 'millions', 'billion', 'billions',
  'thousand', 'thousands', 'dollar', 'dollars', 'usd', 'rupees', 'euro', 'euros',
  'pound', 'pounds', 'at', 'a', 'an', 'the', 'age', 'year', 'years', 'old', 'by',
]);
const isNumericOnlyGroup = (groupKey: string) => {
  const toks = groupKey.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (!toks.length) return true;
  return toks.every((t) => /^\d/.test(t) || MONEY_WORDS.has(t));
};

/** Spouse/partner pages are their own topic and never merge into a person's group. */
const SPOUSE_WORDS = new Set([
  'husband', 'husbands', 'wife', 'wifes', 'wives', 'spouse', 'spouses', 'partner',
  'boyfriend', 'girlfriend', 'fiance', 'fiancee', 'married', 'marriage', 'divorce',
  'divorced', 'wedding', 'ex', 'exhusband', 'exwife',
]);
const isSpouseSlug = (slug: string) =>
  slug.toLowerCase().split(/[^a-z]+/).filter(Boolean).some((t) => SPOUSE_WORDS.has(t));



/** Most views, then most visitors, then published, then the shortest/cleanest URL. */
const pickWinner = (members: Member[]): Member =>
  [...members].sort((a, b) =>
    b.views - a.views ||
    b.visitors - a.visitors ||
    Number(isPublished(b.status)) - Number(isPublished(a.status)) ||
    a.slug.length - b.slug.length ||
    a.slug.localeCompare(b.slug),
  )[0];

const downloadText = (name: string, text: string, type = 'text/csv;charset=utf-8') => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
};

export const MergeDuplicatesButton = ({ siteId, siteName }: Props) => {
  const [job, setJob] = useState<MergeJob | null>(null);
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [autoRestarts, setAutoRestarts] = useState(0);
  const lastAutoRef = useRef(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const [localTraffic, setLocalTraffic] = useState<Map<string, LocalTraffic> | null>(null);
  const [localFileName, setLocalFileName] = useState('');

  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      const { data } = await supabase
        .from('post_merge_jobs')
        .select('*')
        .eq('site_id', siteId)
        .order('created_at', { ascending: false })
        .limit(1);
      if (cancelled) return;
      const j = (data?.[0] as MergeJob) || null;
      setJob(j);
      if (j && (j.status === 'running' || j.status === 'pending')) {
        const beat = j.heartbeat_at || j.updated_at;
        const stale = (Date.now() - new Date(beat).getTime()) / 1000;
        if (stale > 100 && Date.now() - lastAutoRef.current > 60000) {
          lastAutoRef.current = Date.now();
          try {
            await supabase.functions.invoke('post-merge', { body: { action: 'resume', jobId: j.id } });
            if (!cancelled) setAutoRestarts((n) => n + 1);
          } catch { /* retried on next poll */ }
        }
      }
    };
    poll();
    const t = setInterval(poll, 3000);
    return () => { cancelled = true; clearInterval(t); };
  }, [siteId]);

  const handlePickAnalyticsCsv = async (file: File | undefined) => {
    if (!file) return;
    try {
      const map = parseAnalyticsCsv(await file.text());
      if (!map.size) throw new Error('No page rows with views were found in that file.');
      setLocalTraffic(map);
      setLocalFileName(file.name);
      toast({ title: 'Analytics file loaded', description: `${map.size.toLocaleString()} pages ready for picking winners.` });
    } catch (e) {
      toast({ title: 'Could not read that file', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
    }
  };

  /** Builds groups from the latest finished name audit, joined to traffic. */
  const loadGroups = async () => {
    const { data: audits } = await supabase
      .from('name_audit_jobs')
      .select('id, findings_count')
      .eq('site_id', siteId)
      .eq('status', 'done')
      .order('created_at', { ascending: false })
      .limit(1);
    const auditJobId = audits?.[0]?.id;
    if (!auditJobId) throw new Error('No finished name audit found for this site.');

    const rows: FindingRow[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase
        .from('name_audit_findings')
        .select('finding_type, title, post_url, wp_post_id, slug, group_key, group_members')
        .eq('job_id', auditJobId)
        .eq('finding_type', 'duplicate_variant')
        .order('group_key', { ascending: true })
        .range(from, from + 999);
      if (error) throw error;
      rows.push(...((data as unknown as FindingRow[]) || []));
      if (!data || data.length < 1000) break;
    }

    // Winners are always picked from the traffic file uploaded in this panel.
    if (!localTraffic) throw new Error('Upload a current traffic export first — winners are picked from that file.');
    const trafficOf = (slug: string): LocalTraffic =>
      localTraffic.get(slug) || { views: 0, visitors: 0 };


    const statusMap = new Map<string, string>();
    for (const r of rows) for (const m of r.group_members || []) if (m.slug) statusMap.set(m.slug, m.status || '');

    const groups = new Map<string, Member[]>();
    for (const r of rows) {
      if (isSpouseSlug(r.slug)) continue;
      const t = trafficOf(r.slug);
      const list = groups.get(r.group_key) || [];
      if (list.some((m) => m.slug === r.slug)) continue;

      list.push({
        slug: r.slug,
        wp_post_id: r.wp_post_id,
        title: r.title,
        post_url: r.post_url,
        status: statusMap.get(r.slug) || '',
        views: t.views,
        visitors: t.visitors,
      });
      groups.set(r.group_key, list);
    }
    // Only groups with something to merge, and never number/money-only groups.
    return [...groups.entries()]
      .filter(([key, m]) => m.length > 1 && !isNumericOnlyGroup(key))
      .sort((a, b) => a[0].localeCompare(b[0]));

  };

  const handleRun = async (mode: 'test' | 'full') => {
    setBusy(true);
    try {
      const groups = await loadGroups();
      if (!groups.length) throw new Error('No duplicate groups to merge.');

      // Groups already handled by an earlier merge run on this site.
      const done = new Set<string>();
      const { data: prevJobs } = await supabase.from('post_merge_jobs').select('id').eq('site_id', siteId);
      const prevIds = (prevJobs || []).map((j) => j.id);
      if (prevIds.length && mode === 'full') {
        for (let from = 0; ; from += 1000) {
          const { data } = await supabase
            .from('post_merge_actions')
            .select('group_key')
            .in('job_id', prevIds)
            .range(from, from + 999);
          for (const a of data || []) done.add(a.group_key);
          if (!data || data.length < 1000) break;
        }
      }

      const chosen = (mode === 'test' ? groups : groups.filter(([k]) => !done.has(k)))
        .slice(0, mode === 'test' ? 20 : groups.length);
      if (!chosen.length) throw new Error('Every group has already been merged.');

      const { data: created, error: jobErr } = await supabase
        .from('post_merge_jobs')
        .insert({
          site_id: siteId,
          mode,
          status: 'pending',
          stage: 'staging',
          batch_size: 100,
          total_groups: chosen.length,
          total_posts: chosen.reduce((n, [, m]) => n + m.length - 1, 0),
        })
        .select()
        .single();
      if (jobErr) throw jobErr;

      const actions: {
        job_id: string; group_key: string; group_index: number; slug: string;
        wp_post_id: number | null; post_url: string | null; title: string | null;
        post_status: string; views: number; visitors: number; role: string;
        winner_slug: string; winner_url: string; action: string;
      }[] = [];
      chosen.forEach(([groupKey, members], idx) => {
        const winner = pickWinner(members);
        for (const m of members) {
          actions.push({
            job_id: created.id,
            group_key: groupKey,
            group_index: idx,
            slug: m.slug,
            wp_post_id: m.wp_post_id,
            post_url: m.post_url,
            title: m.title,
            post_status: m.status,
            views: m.views,
            visitors: m.visitors,
            role: m.slug === winner.slug ? 'winner' : 'loser',
            winner_slug: winner.slug,
            winner_url: `/${winner.slug}/`,
            action: m.slug === winner.slug ? 'winner' : 'pending',
          });
        }
      });

      for (let i = 0; i < actions.length; i += 500) {
        const { error } = await supabase.from('post_merge_actions').insert(actions.slice(i, i + 500));
        if (error) throw error;
      }

      const { error: fnErr } = await supabase.functions.invoke('post-merge', { body: { action: 'start', jobId: created.id } });
      if (fnErr) throw fnErr;

      toast({
        title: mode === 'test' ? 'Test run started (20 groups)' : 'Merging the rest',
        description: `${chosen.length.toLocaleString()} groups · ${actions.length.toLocaleString()} posts. Runs in the background in batches of 100.`,
      });
    } catch (e) {
      toast({ title: 'Could not start merge', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  /** Puts every page that a merge made private back to the status it had before. */
  const handleRevert = async () => {
    setBusy(true);
    try {
      const { data: newJobId, error } = await supabase.rpc('post_merge_stage_revert', { p_site_id: siteId });
      if (error) throw error;
      if (!newJobId) throw new Error('Nothing to put back.');
      const { error: fnErr } = await supabase.functions.invoke('post-merge', { body: { action: 'start', jobId: newJobId } });
      if (fnErr) throw fnErr;
      toast({
        title: 'Putting pages back',
        description: 'Every page the merge hid is being restored to its original status, in batches of 100.',
      });
    } catch (e) {
      toast({ title: 'Could not start the restore', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  const handlePauseResume = async () => {
    if (!job) return;
    try {
      await supabase.functions.invoke('post-merge', {
        body: { action: job.status === 'paused' ? 'resume' : 'pause', jobId: job.id },
      });
    } catch (e) {
      toast({ title: 'Action failed', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
    }
  };


  const loadActions = async () => {
    if (!job) return [];
    const rows: any[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase
        .from('post_merge_actions')
        .select('*')
        .eq('job_id', job.id)
        .order('group_index', { ascending: true })
        .range(from, from + 999);
      if (error) throw error;
      rows.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    return rows;
  };

  /** Redirection-plugin import file: source,target,regex,code */
  const handleDownloadRedirects = async () => {
    setDownloading(true);
    try {
      const rows = await loadActions();
      const lines = ['source,target,regex,code'];
      for (const r of rows) {
        if (r.role !== 'loser') continue;
        if (r.action === 'failed') continue;
        lines.push([`/${r.slug}/`, r.winner_url || `/${r.winner_slug}/`, 0, 301].map(csvEscape).join(','));
      }
      if (lines.length === 1) throw new Error('No redirect rules yet — run the merge first.');
      downloadText(`redirection-import-${siteName.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`, lines.join('\n'));
      toast({ title: 'Redirect file ready', description: `${lines.length - 1} rules — drag it into the Redirection plugin's import box.` });
    } catch (e) {
      toast({ title: 'Download failed', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
    } finally {
      setDownloading(false);
    }
  };

  const handleDownloadReport = async () => {
    setDownloading(true);
    try {
      const rows = await loadActions();
      const header = ['Title', 'URL', 'WP Post ID', 'Slug', 'Original Status', 'Group', 'Group Winner URL',
        'Views (90 days)', 'Visitors (90 days)', 'Role', 'Redirect Status', 'Redirect Applied At', 'Redirect Rule', 'Notes'];
      const label = (r: any) =>
        r.role === 'winner' ? 'winner (kept)'
          : r.action === 'redirected' ? 'redirected + made private'
            : r.action === 'failed' ? `failed: ${r.error || 'unknown error'}`
              : 'pending';
      const lines = [header.join(',')];
      for (const r of rows) {
        lines.push([
          r.title, r.post_url, r.wp_post_id, r.slug, r.post_status, r.group_key,
          r.role === 'winner' ? '' : r.winner_url,
          r.views, r.visitors, r.role, label(r), r.applied_at || '',
          r.role === 'winner' ? '' : `/${r.slug}/ -> ${r.winner_url} (301)`,
          localFileName ? `traffic from ${localFileName}` : '',
        ].map(csvEscape).join(','));
      }
      downloadText(`merge-report-${siteName.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`, lines.join('\n'));
      toast({ title: 'Report downloaded', description: `${rows.length.toLocaleString()} rows.` });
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

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 flex-wrap">
        <Button variant="outline" size="sm" onClick={() => handleRun('test')} disabled={!!isActive || busy}>
          {busy || isActive ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <GitMerge className="w-3.5 h-3.5 mr-1.5" />}
          Merge duplicates — test 20 groups
        </Button>
        <Button variant="outline" size="sm" onClick={() => handleRun('full')} disabled={!!isActive || busy}>
          <RotateCw className="w-3.5 h-3.5 mr-1.5" /> Merge the rest (batches of 100)
        </Button>
        <Button variant="outline" size="sm" onClick={handleRevert} disabled={!!isActive || busy}>
          <Undo2 className="w-3.5 h-3.5 mr-1.5" /> Put hidden pages back
        </Button>
        {(isActive || isPaused) && (
          <Button variant="ghost" size="sm" onClick={handlePauseResume}>
            {isPaused ? <Play className="w-3.5 h-3.5 mr-1" /> : <Pause className="w-3.5 h-3.5 mr-1" />}
            {isPaused ? 'Resume' : 'Pause'}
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
        {job && (
          <>
            <Button variant="ghost" size="sm" onClick={handleDownloadRedirects} disabled={downloading}>
              {downloading ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <FileDown className="w-3.5 h-3.5 mr-1" />}
              Redirect file
            </Button>
            <Button variant="ghost" size="sm" onClick={handleDownloadReport} disabled={downloading}>
              <Download className="w-3.5 h-3.5 mr-1" /> Results CSV
            </Button>
          </>
        )}
      </div>

      {job && (
        <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="text-xs font-medium text-foreground">
              {job.mode === 'revert'
                ? (isDone ? 'Pages put back' : isPaused ? 'Restore paused' : 'Putting hidden pages back…')
                : (isDone ? 'Merge finished' : isPaused ? 'Merge paused' : 'Making duplicates private…')}
              {job.mode === 'test' && ' (test run — 20 groups)'}
            </div>

            <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
              isStalled ? 'bg-amber-100 text-amber-800'
                : isActive ? 'bg-blue-100 text-blue-800'
                  : isDone ? 'bg-emerald-100 text-emerald-800'
                    : isPaused ? 'bg-muted text-muted-foreground'
                      : 'bg-destructive/10 text-destructive'
            }`}>
              {isStalled ? 'Auto-restarting…' : isActive ? 'Running' : isDone ? 'Complete' : isPaused ? 'Paused' : 'Failed'}
            </span>
          </div>

          {(isActive || isPaused) && <Progress value={pct} className="h-1.5" />}

          <div className="text-xs text-muted-foreground">
            {job.processed_posts.toLocaleString()} of {job.total_posts.toLocaleString()} posts handled ({pct}%) ·
            {' '}{job.total_groups.toLocaleString()} groups · batch {job.batches_done + 1}
            {isActive && ` · last activity ${secsSinceBeat}s ago`}
          </div>

          <div className="text-[11px] text-muted-foreground">
            {job.mode === 'revert' ? 'Restored: ' : 'Made private + redirected: '}
            {job.redirected_count.toLocaleString()}
            {job.failed_count > 0 && ` · could not change: ${job.failed_count.toLocaleString()}`}
          </div>

          {isDone && (
            <div className="text-[11px] text-emerald-700">
              {job.mode === 'revert'
                ? '✓ Done — every hidden page is back to how it was. Grab the results CSV for the full list.'
                : '✓ Done — download the redirect file and drag it into the Redirection plugin, then grab the results CSV.'}
            </div>
          )}

          {autoRestarts > 0 && <div className="text-[11px] text-muted-foreground">Auto-restarts so far: {autoRestarts}</div>}
          {job.error && <div className="text-[11px] text-destructive">{job.error}</div>}
        </div>
      )}
    </div>
  );
};
