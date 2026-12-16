import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { TableHead, TableHeader, TableRow, TableCell, TableBody } from '@/components/ui/table';
import { Clock, CheckCircle, XCircle, Loader2, Ban, RotateCcw, RefreshCw, Download } from 'lucide-react';
import { format } from 'date-fns';
import { toast } from '@/hooks/use-toast';
import { estimateCost, formatTokens, formatCost } from '@/lib/costEstimator';

const PAGE_SIZE = 50;

interface JobSummary {
  id: string;
  status: string;
  created_at: string;
  updated_at: string;
  total_count: number;
  current_index: number;
  ai_provider: string | null;
  ai_model: string | null;
  error: string | null;
  template_id: string;
  site_id: string | null;
  auto_publish: boolean;
  published_count: number;
  drafted_count: number;
  skipped_count: number;
  publish_error_count: number;
  failed_count: number;
  publish_error_post_ids: string[];
  failed_topics: string[];
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  ai_calls_count?: number;
  template_name?: string;
  site_name?: string;
}

const statusConfig: Record<string, { label: string; className: string; icon: React.ElementType }> = {
  completed: { label: 'Completed', className: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30', icon: CheckCircle },
  failed: { label: 'Failed', className: 'bg-destructive/20 text-destructive border-destructive/30', icon: XCircle },
  running: { label: 'Running', className: 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30', icon: Loader2 },
  processing: { label: 'Processing', className: 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30', icon: Loader2 },
  pending: { label: 'Pending', className: 'bg-muted text-muted-foreground border-border', icon: Clock },
  paused: { label: 'Paused', className: 'bg-orange-500/20 text-orange-400 border-orange-500/30', icon: Clock },
  cancelled: { label: 'Cancelled', className: 'bg-orange-500/20 text-orange-400 border-orange-500/30', icon: Ban },
};

const getStatusConfig = (s: string) => statusConfig[s] || statusConfig.pending;

// ===== Rejected-topic export =====
// Topics the quality gate refused to publish are stored inside a job's
// `completed_posts` array with `rejected: true` and a human reason.
type RejectedRow = { name: string; outcome: string; reason: string; slug: string; existingPostId: string; date: string; template: string; site: string };

function toCsv(rows: RejectedRow[]): string {
  const esc = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['Name', 'Outcome', 'Reason', 'Matched slug', 'Existing post ID', 'Date', 'Template', 'Site'];
  return [head.join(','), ...rows.map(r => [r.name, r.outcome, r.reason, r.slug, r.existingPostId, r.date, r.template, r.site].map(esc).join(','))].join('\r\n');
}

function downloadCsv(filename: string, rows: RejectedRow[]) {
  const blob = new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function fetchRejectedRows(jobs: JobSummary[]): Promise<RejectedRow[]> {
  const ids = jobs.map(j => j.id);
  if (ids.length === 0) return [];
  const { data, error } = await supabase
    .from('bulk_generation_jobs')
    .select('id, completed_posts')
    .in('id', ids);
  if (error) throw error;
  const meta = new Map(jobs.map(j => [j.id, j]));
  const rows: RejectedRow[] = [];
  (data || []).forEach((row: any) => {
    const job = meta.get(row.id);
    const posts = Array.isArray(row.completed_posts) ? row.completed_posts : [];
    posts.forEach((p: any) => {
      if (!p?.rejected && !p?.skipped) return;
      const corrected = p?.nameCorrection?.from && p?.nameCorrection?.to && p.nameCorrection.from !== p.nameCorrection.to
        ? ` (name corrected: ${p.nameCorrection.from} -> ${p.nameCorrection.to})`
        : '';
      rows.push({
        name: String(p.topic || 'Unknown'),
        outcome: p?.rejected ? 'rejected' : 'skipped',
        reason: String(p.reason || (p?.rejected ? 'Failed quality check' : 'Skipped')) + corrected,
        slug: String(p.matchedSlug || ''),
        existingPostId: p.existingWordpressPostId ? String(p.existingWordpressPostId) : '',
        date: job?.created_at ? format(new Date(job.created_at), 'yyyy-MM-dd HH:mm') : '',
        template: job?.template_name || '',
        site: job?.site_name || '',
      });
    });
  });
  return rows;
}


// Client-side metric derivation used as a fallback when the summary view is
// not yet available (DB returns "relation does not exist"). Operates on the
// raw `completed_posts` / `failed_posts` arrays in the same way the server
// view does.
type Outcome = 'published' | 'publishErrors' | 'skipped' | 'drafted';
const outcomePriority: Record<Outcome, number> = { published: 4, publishErrors: 3, skipped: 2, drafted: 1 };

function deriveMetricsFromRaw(j: any): Pick<JobSummary, 'published_count' | 'drafted_count' | 'skipped_count' | 'publish_error_count' | 'failed_count' | 'publish_error_post_ids' | 'failed_topics'> {
  const completed = Array.isArray(j.completed_posts) ? j.completed_posts : [];
  const failed = Array.isArray(j.failed_posts) ? j.failed_posts : [];

  const classify = (p: any): Outcome => {
    if (p?.published === true || p?.scheduled === true) return 'published';
    if (p?.skipped === true) return 'skipped';
    if (p?.error) return 'publishErrors';
    return 'drafted';
  };

  const bestByTopic = new Map<string, Outcome>();
  completed.forEach((p: any, idx: number) => {
    const key = (typeof p?.topic === 'string' && p.topic) ? p.topic
      : p?.postId ? `pid:${p.postId}`
      : `idx:${idx}`;
    const next = classify(p);
    const prev = bestByTopic.get(key);
    if (!prev || outcomePriority[next] > outcomePriority[prev]) bestByTopic.set(key, next);
  });

  let published = 0, publish_error_count = 0, skipped = 0, drafted = 0;
  bestByTopic.forEach((o) => {
    if (o === 'published') published++;
    else if (o === 'publishErrors') publish_error_count++;
    else if (o === 'skipped') skipped++;
    else drafted++;
  });

  const publish_error_post_ids = completed
    .filter((p: any) => !p.skipped && !p.published && !p.scheduled && p.error && p.postId)
    .map((p: any) => p.postId as string);

  let failed_topics: string[] = failed.map((p: any) => p.topic).filter(Boolean);
  if (failed_topics.length === 0 && failed.length > 0 && Array.isArray(j.topics) && j.topics.length > 0) {
    const completedNames = new Set(completed.map((p: any) => p.topic).filter(Boolean));
    const allNames = j.topics.map((t: any) => typeof t === 'string' ? t : t.name).filter(Boolean);
    failed_topics = allNames.filter((n: string) => !completedNames.has(n)).slice(0, failed.length);
  }

  return {
    published_count: published,
    drafted_count: drafted,
    skipped_count: skipped,
    publish_error_count,
    failed_count: failed.length,
    publish_error_post_ids,
    failed_topics,
  };
}

async function fetchJobsPage(limit: number): Promise<JobSummary[]> {
  // Try the lightweight summary view first.
  const viewRes: any = await (supabase as any)
    .from('bulk_generation_jobs_summary')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);

  let rows: any[] | null = null;
  let usedFallback = false;

  if (!viewRes.error && Array.isArray(viewRes.data)) {
    rows = viewRes.data;
  } else {
    // Fallback: select all columns from the base table (heavier, but works
    // before the summary view migration has run).
    usedFallback = true;
    const baseRes = await supabase
      .from('bulk_generation_jobs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (baseRes.error) throw baseRes.error;
    rows = baseRes.data ?? [];
  }

  if (!rows || rows.length === 0) return [];

  const normalized: JobSummary[] = rows.map((r) => {
    if (usedFallback) {
      const m = deriveMetricsFromRaw(r);
      return {
        id: r.id,
        status: r.status,
        created_at: r.created_at,
        updated_at: r.updated_at,
        total_count: r.total_count,
        current_index: r.current_index,
        ai_provider: r.ai_provider,
        ai_model: r.ai_model,
        error: r.error,
        template_id: r.template_id,
        site_id: r.site_id,
        auto_publish: r.auto_publish,
        prompt_tokens: r.prompt_tokens ?? 0,
        completion_tokens: r.completion_tokens ?? 0,
        total_tokens: r.total_tokens ?? 0,
        ai_calls_count: r.ai_calls_count ?? 0,
        ...m,
      };
    }
    return {
      ...r,
      publish_error_post_ids: r.publish_error_post_ids ?? [],
      failed_topics: r.failed_topics ?? [],
    };
  });

  // Enrich with template + site names (small lookup queries).
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const templateIds = [...new Set(normalized.map(j => j.template_id).filter(Boolean))];
  const validUuidTemplateIds = templateIds.filter(id => uuidRegex.test(id));
  const siteIds = [...new Set(normalized.map(j => j.site_id).filter(Boolean))] as string[];

  const [templatesRes, sitesRes] = await Promise.all([
    validUuidTemplateIds.length
      ? supabase.from('content_templates').select('id, name').in('id', validUuidTemplateIds)
      : Promise.resolve({ data: [] as any[] }),
    siteIds.length
      ? supabase.from('wordpress_sites').select('id, name').in('id', siteIds)
      : Promise.resolve({ data: [] as any[] }),
  ]);

  const templateMap = new Map((templatesRes.data || []).map((t: any) => [t.id, t.name]));
  templateIds.forEach(id => {
    if (!uuidRegex.test(id)) {
      templateMap.set(id, id.replace('default-', '').replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase()));
    }
  });
  const siteMap = new Map((sitesRes.data || []).map((s: any) => [s.id, s.name]));

  return normalized.map(j => ({
    ...j,
    template_name: templateMap.get(j.template_id) || j.template_id || 'Unknown',
    site_name: j.site_id ? siteMap.get(j.site_id) || 'Unknown' : '—',
  }));
}

export function BulkJobHistory() {
  const queryClient = useQueryClient();
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  const { data: jobs = [], isLoading } = useQuery({
    queryKey: ['bulk-jobs', limit],
    queryFn: () => fetchJobsPage(limit),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['bulk-jobs'] });

  const handleDownloadRejected = async (scope: JobSummary[], filename: string, key: string) => {
    setActionLoading(key);
    try {
      const rows = await fetchRejectedRows(scope);
      if (rows.length === 0) {
        toast({ title: 'Nothing to download', description: 'No rejected topics found.' });
        return;
      }
      downloadCsv(filename, rows);
      toast({ title: 'Download ready', description: `${rows.length} rejected topic(s) exported.` });
    } catch (err) {
      toast({ title: 'Download failed', description: err instanceof Error ? err.message : 'Unknown error', variant: 'destructive' });
    } finally {
      setActionLoading(null);
    }
  };


  const handleRestart = async (job: JobSummary) => {
    setActionLoading(`restart-${job.id}`);
    try {
      const { error: updateError } = await supabase
        .from('bulk_generation_jobs')
        .update({ status: 'pending', error: null })
        .eq('id', job.id);
      if (updateError) throw updateError;
      const { error: invokeError } = await supabase.functions.invoke('bulk-generate', { body: { jobId: job.id } });
      if (invokeError) throw invokeError;
      toast({ title: 'Job restarted', description: 'The job will resume processing from where it left off.' });
      await invalidate();
    } catch (err) {
      toast({ title: 'Restart failed', description: err instanceof Error ? err.message : 'Unknown error', variant: 'destructive' });
    } finally {
      setActionLoading(null);
    }
  };

  const handleRetryPublish = async (job: JobSummary) => {
    if (!job.site_id) {
      toast({ title: 'No site configured', description: 'This job has no WordPress site assigned.', variant: 'destructive' });
      return;
    }
    const postIds = job.publish_error_post_ids;
    if (!postIds || postIds.length === 0) {
      toast({ title: 'No posts to retry', description: 'No publish errors found.' });
      return;
    }
    setActionLoading(`retry-${job.id}`);
    try {
      const { data, error } = await supabase.functions.invoke('republish-posts', {
        body: { postIds, siteId: job.site_id, jobId: job.id },
      });
      if (error) throw error;
      toast({ title: 'Republish complete', description: `${data.successCount} succeeded, ${data.failCount} failed out of ${postIds.length} posts.` });
      await invalidate();
    } catch (err) {
      toast({ title: 'Retry failed', description: err instanceof Error ? err.message : 'Unknown error', variant: 'destructive' });
    } finally {
      setActionLoading(null);
    }
  };

  const handleRetryFailed = async (job: JobSummary) => {
    let failedTopics = job.failed_topics;
    if (!failedTopics || failedTopics.length === 0) {
      // Lazy-load full job to recover topic names if the summary didn't have them.
      const { data: full } = await supabase
        .from('bulk_generation_jobs')
        .select('topics, completed_posts, failed_posts')
        .eq('id', job.id)
        .maybeSingle();
      if (full) failedTopics = deriveMetricsFromRaw(full).failed_topics;
    }
    if (!failedTopics || failedTopics.length === 0) {
      toast({ title: 'No failed topics', description: 'No failed topics found to retry.' });
      return;
    }
    setActionLoading(`retry-failed-${job.id}`);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not authenticated');
      // The retry keeps the look of the job it came from.
      const { data: look } = await supabase
        .from('bulk_generation_jobs')
        .select('style_color, style_font')
        .eq('id', job.id)
        .maybeSingle();
      const { data: newJob, error: insertError } = await supabase
        .from('bulk_generation_jobs')
        .insert({
          user_id: user.id,
          style_color: look?.style_color ?? null,
          style_font: look?.style_font ?? null,
          template_id: job.template_id,
          ai_provider: job.ai_provider,
          ai_model: job.ai_model,
          site_id: job.site_id,
          auto_publish: job.auto_publish,
          topics: failedTopics.map((name) => ({ name, keywords: [] })),
          total_count: failedTopics.length,
          status: 'pending',
        })
        .select('id')
        .single();
      if (insertError) throw insertError;
      const { error: invokeError } = await supabase.functions.invoke('bulk-generate', { body: { jobId: newJob.id } });
      if (invokeError) throw invokeError;
      toast({ title: 'Retry job created', description: `Retrying ${failedTopics.length} failed topics in a new job.` });
      await invalidate();
    } catch (err) {
      toast({ title: 'Retry failed', description: err instanceof Error ? err.message : 'Unknown error', variant: 'destructive' });
    } finally {
      setActionLoading(null);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (jobs.length === 0) {
    return (
      <Card>
        <CardContent className="py-16 text-center">
          <Clock className="w-12 h-12 mx-auto mb-4 text-muted-foreground" />
          <p className="text-muted-foreground">No bulk generation jobs yet.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between">
        <div>
          <h2 className="text-2xl font-bold text-foreground">Bulk Job History</h2>
          <p className="text-muted-foreground mt-1">Showing {jobs.length} most recent jobs</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => handleDownloadRejected(jobs, `rejected-topics-all-${format(new Date(), 'yyyy-MM-dd')}.csv`, 'rejected-all')}
            disabled={actionLoading !== null}
          >
            {actionLoading === 'rejected-all' ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Download className="w-3 h-3 mr-1" />}
            Export all rejected
          </Button>
          <Button variant="outline" size="sm" onClick={() => setLimit((l) => l + PAGE_SIZE)} disabled={jobs.length < limit}>
            Load more
          </Button>
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="overflow-auto max-h-[210px] border-t border-border">
          <table className="w-full caption-bottom text-sm min-w-[1100px]">
            <TableHeader>
              <TableRow>
                <TableHead className="w-12">Status</TableHead>
                <TableHead className="w-24">Date</TableHead>
                <TableHead>Template</TableHead>
                <TableHead>Site</TableHead>
                <TableHead>Model</TableHead>
                <TableHead className="w-20">Progress</TableHead>
                <TableHead className="min-w-[280px]">Results</TableHead>
                <TableHead className="min-w-[180px]">Tokens / Cost</TableHead>
                <TableHead>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {jobs.map((job) => {
                const config = getStatusConfig(job.status);
                const StatusIcon = config.icon;
                const isCancelled = job.status === 'cancelled';
                const hasPublishErrors = job.publish_error_count > 0;
                const hasFailedPosts = job.failed_count > 0;

                return (
                  <TableRow key={job.id}>
                    <TableCell>
                      <span title={job.error ? `${config.label}: ${job.error}` : config.label} className={`inline-flex items-center justify-center w-6 h-6 rounded-full ${config.className}`}>
                        <StatusIcon className={`w-3.5 h-3.5 ${job.status === 'processing' || job.status === 'running' ? 'animate-spin' : ''}`} />
                      </span>
                    </TableCell>
                    <TableCell className="text-muted-foreground whitespace-nowrap text-xs">
                      {format(new Date(job.created_at), 'MMM d, HH:mm')}
                    </TableCell>
                    <TableCell className="font-medium">{job.template_name}</TableCell>
                    <TableCell className="text-muted-foreground">{job.site_name}</TableCell>
                    <TableCell className="text-muted-foreground text-xs font-mono">{job.ai_model || '—'}</TableCell>
                    <TableCell>
                      <span className="text-xs text-muted-foreground whitespace-nowrap font-mono">
                        {job.current_index}/{job.total_count}
                      </span>
                    </TableCell>
                    <TableCell className="min-w-[280px]">
                      <div className="flex items-center gap-x-2 text-xs whitespace-nowrap">
                        <span className="text-emerald-600 font-medium">{job.published_count} pub</span>
                        <span className="text-muted-foreground">·</span>
                        <span className="text-muted-foreground font-medium">{job.drafted_count} draft</span>
                        <span className="text-muted-foreground">·</span>
                        <span className="text-yellow-600 font-medium">{job.skipped_count} skip</span>
                        <span className="text-muted-foreground">·</span>
                        <span className="text-orange-600 font-medium">{job.publish_error_count} pub-err</span>
                        <span className="text-muted-foreground">·</span>
                        <span className="text-destructive font-medium">{job.failed_count} fail</span>
                      </div>
                    </TableCell>
                    <TableCell className="min-w-[180px]">
                      {(() => {
                        const pin = job.prompt_tokens || 0;
                        const pout = job.completion_tokens || 0;
                        const total = job.total_tokens || (pin + pout);
                        const cost = estimateCost(job.ai_model, pin, pout);
                        if (!total) return <span className="text-xs text-muted-foreground">—</span>;
                        return (
                          <div className="text-xs whitespace-nowrap leading-tight">
                            <div>
                              <span className="text-muted-foreground">in </span>
                              <span className="font-medium">{formatTokens(pin)}</span>
                              <span className="text-muted-foreground"> · out </span>
                              <span className="font-medium">{formatTokens(pout)}</span>
                            </div>
                            <div className="text-emerald-600 font-medium">{formatCost(cost)}</div>
                          </div>
                        );
                      })()}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        {job.skipped_count > 0 && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleDownloadRejected([job], `skipped-and-rejected-${format(new Date(job.created_at), 'yyyy-MM-dd-HHmm')}.csv`, `rejected-${job.id}`)}
                            disabled={actionLoading !== null}
                            className="text-xs"
                            title="Download every skipped or rejected topic with the reason and the web address it matched"
                          >
                            {actionLoading === `rejected-${job.id}` ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
                            Skip report
                          </Button>
                        )}
                        {isCancelled && (
                          <Button variant="ghost" size="sm" onClick={() => handleRestart(job)} disabled={actionLoading !== null} className="text-xs">
                            {actionLoading === `restart-${job.id}` ? <Loader2 className="w-3 h-3 animate-spin" /> : <RotateCcw className="w-3 h-3" />}
                            Restart
                          </Button>
                        )}
                        {hasPublishErrors && job.site_id && (
                          <Button variant="ghost" size="sm" onClick={() => handleRetryPublish(job)} disabled={actionLoading !== null} className="text-xs">
                            {actionLoading === `retry-${job.id}` ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                            Retry Publish
                          </Button>
                        )}
                        {hasFailedPosts && (
                          <Button variant="ghost" size="sm" onClick={() => handleRetryFailed(job)} disabled={actionLoading !== null} className="text-xs">
                            {actionLoading === `retry-failed-${job.id}` ? <Loader2 className="w-3 h-3 animate-spin" /> : <RotateCcw className="w-3 h-3" />}
                            Retry Failed
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
