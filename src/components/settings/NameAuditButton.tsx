import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { UserCheck, Loader2, Download, Pause, Play } from 'lucide-react';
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

export const NameAuditButton = ({ siteId, siteName }: Props) => {
  const [job, setJob] = useState<AuditJob | null>(null);
  const [starting, setStarting] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      const { data } = await supabase
        .from('name_audit_jobs')
        .select('id, status, stage, total_slugs, distinct_names, groups_found, processed_names, searches_used, findings_count, error')
        .eq('site_id', siteId)
        .order('created_at', { ascending: false })
        .limit(1);
      if (!cancelled) setJob((data?.[0] as AuditJob) || null);
    };
    poll();
    const t = setInterval(poll, 3000);
    return () => { cancelled = true; clearInterval(t); };
  }, [siteId]);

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
      const statusOf = (r: FindingRow) =>
        (r.group_members || []).find((m) => m.slug === r.slug)?.status || '';
      const header = ['Title', 'URL', 'WP Post ID', 'Status', 'Finding Type', 'Suggested Name', 'Confidence', 'Evidence', 'Group', 'Other Posts In Group'];
      const lines = [header.join(',')];
      for (const r of rows) {
        const others = (r.group_members || []).filter((m) => m.slug !== r.slug)
          .map((m) => `${m.url} (${m.status || '?'})`).join(' | ');
        lines.push([
          r.title, r.post_url, r.wp_post_id, statusOf(r),
          r.finding_type, r.suggested_name, r.confidence, r.evidence, r.group_key, others,
        ].map(csvEscape).join(','));
      }
      const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `name-audit-${siteName.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
      toast({ title: 'CSV downloaded', description: `${rows.length.toLocaleString()} findings exported.` });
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

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" onClick={handleStart} disabled={!!isActive || starting}>
          {isActive || starting ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <UserCheck className="w-3.5 h-3.5 mr-1.5" />}
          {isActive ? 'Auditing names…' : isDone ? 'Re-run name audit' : 'Name audit'}
        </Button>
        {(isActive || isPaused) && (
          <Button variant="ghost" size="sm" onClick={handlePauseResume}>
            {isPaused ? <Play className="w-3.5 h-3.5 mr-1" /> : <Pause className="w-3.5 h-3.5 mr-1" />}
            {isPaused ? 'Resume' : 'Pause'}
          </Button>
        )}
        {job && (job.findings_count > 0 || isDone) && (
          <Button variant="ghost" size="sm" onClick={handleDownload} disabled={downloading}>
            {downloading ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Download className="w-3.5 h-3.5 mr-1" />}
            CSV ({job.findings_count.toLocaleString()})
          </Button>
        )}
      </div>

      {job && (
        <div className="text-xs text-muted-foreground space-y-1">
          {isActive && (
            <>
              <Progress value={job.stage === 'checking' ? pct : 0} className="h-1.5" />
              <div>
                {job.stage === 'grouping'
                  ? `Grouping ${job.total_slugs ? job.total_slugs.toLocaleString() + ' ' : ''}posts…`
                  : `Checking names: ${job.processed_names.toLocaleString()} / ${job.distinct_names.toLocaleString()} (${pct}%)`}
                {job.searches_used > 0 && ` · ${job.searches_used.toLocaleString()} searches used`}
                {` · ${job.findings_count.toLocaleString()} findings so far`}
              </div>
            </>
          )}
          {isPaused && (
            <div>Paused at {job.processed_names.toLocaleString()} / {job.distinct_names.toLocaleString()} names · {job.searches_used.toLocaleString()} searches used{job.error ? ` · ${job.error}` : ''}</div>
          )}
          {isDone && (
            <div>
              ✓ Done — {job.total_slugs.toLocaleString()} posts, {job.distinct_names.toLocaleString()} names checked,{' '}
              {job.findings_count.toLocaleString()} findings ({job.searches_used.toLocaleString()} paid searches used)
            </div>
          )}
          {job.status === 'failed' && <div className="text-destructive">Failed: {job.error || 'unknown error'}</div>}
        </div>
      )}
    </div>
  );
};
