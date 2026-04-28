import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Clock, CheckCircle, XCircle, Loader2, AlertTriangle, Ban, RotateCcw, RefreshCw } from 'lucide-react';
import { format } from 'date-fns';
import { toast } from '@/hooks/use-toast';

interface BulkJob {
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
  completed_posts: any[];
  failed_posts: any[];
  topics: any[];
  auto_publish: boolean;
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

function getStatusConfig(status: string) {
  return statusConfig[status] || statusConfig.pending;
}

function parseJobMetrics(job: BulkJob) {
  const completed = Array.isArray(job.completed_posts) ? job.completed_posts : [];
  const failed = Array.isArray(job.failed_posts) ? job.failed_posts : [];
  const published = completed.filter((p: any) => p.published === true || p.scheduled === true).length;
  const publishErrors = completed.filter((p: any) => !p.skipped && !p.published && !p.scheduled && p.error).length;
  const skipped = completed.filter((p: any) => p.skipped).length;
  const drafted = completed.filter((p: any) => !p.skipped && !p.published && !p.scheduled && !p.error).length;
  return { published, publishErrors, skipped, drafted, failed: failed.length };
}

function getPublishErrorPostIds(job: BulkJob): string[] {
  const completed = Array.isArray(job.completed_posts) ? job.completed_posts : [];
  return completed
    .filter((p: any) => !p.skipped && !p.published && !p.scheduled && p.error && p.postId)
    .map((p: any) => p.postId);
}

function getFailedTopics(job: BulkJob): string[] {
  const failed = Array.isArray(job.failed_posts) ? job.failed_posts : [];
  const namedTopics = failed.map((p: any) => p.topic).filter(Boolean);
  if (namedTopics.length > 0) return namedTopics;

  // Legacy fallback: failed entries without topic names — derive from topics array
  // by excluding completed topic names
  if (failed.length > 0 && job.topics.length > 0) {
    const completedNames = new Set(
      (Array.isArray(job.completed_posts) ? job.completed_posts : [])
        .map((p: any) => p.topic)
        .filter(Boolean)
    );
    const allTopicNames = job.topics.map((t: any) => typeof t === 'string' ? t : t.name).filter(Boolean);
    return allTopicNames.filter((name: string) => !completedNames.has(name)).slice(0, failed.length);
  }

  return [];
}

export function BulkJobHistory() {
  const [jobs, setJobs] = useState<BulkJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  const fetchJobs = async () => {
    setLoading(true);
    try {
      const { data: jobsData } = await supabase
        .from('bulk_generation_jobs')
        .select('*')
        .order('created_at', { ascending: false });

      if (!jobsData || jobsData.length === 0) {
        setJobs([]);
        setLoading(false);
        return;
      }

      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const templateIds = [...new Set(jobsData.map(j => j.template_id).filter(Boolean))];
      const validUuidTemplateIds = templateIds.filter(id => uuidRegex.test(id));
      const siteIds = [...new Set(jobsData.map(j => j.site_id).filter(Boolean))] as string[];

      const [templatesRes, sitesRes] = await Promise.all([
        validUuidTemplateIds.length > 0
          ? supabase.from('content_templates').select('id, name').in('id', validUuidTemplateIds)
          : Promise.resolve({ data: [] }),
        siteIds.length > 0
          ? supabase.from('wordpress_sites').select('id, name').in('id', siteIds)
          : Promise.resolve({ data: [] }),
      ]);

      const templateMap = new Map((templatesRes.data || []).map(t => [t.id, t.name]));
      templateIds.forEach(id => {
        if (!uuidRegex.test(id)) {
          templateMap.set(id, id.replace('default-', '').replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase()));
        }
      });
      const siteMap = new Map((sitesRes.data || []).map(s => [s.id, s.name]));

      const enriched: BulkJob[] = jobsData.map(j => ({
        ...j,
        completed_posts: Array.isArray(j.completed_posts) ? j.completed_posts : [],
        failed_posts: Array.isArray(j.failed_posts) ? j.failed_posts : [],
        topics: Array.isArray(j.topics) ? j.topics : [],
        template_name: templateMap.get(j.template_id) || j.template_id || 'Unknown',
        site_name: j.site_id ? siteMap.get(j.site_id) || 'Unknown' : '—',
      }));

      setJobs(enriched);
    } catch (err) {
      console.error('Failed to load bulk jobs:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchJobs();
  }, []);

  const handleRestart = async (job: BulkJob) => {
    setActionLoading(`restart-${job.id}`);
    try {
      // Set job status back to pending
      const { error: updateError } = await supabase
        .from('bulk_generation_jobs')
        .update({ status: 'pending', error: null })
        .eq('id', job.id);

      if (updateError) throw updateError;

      // Invoke bulk-generate to pick up the job
      const { error: invokeError } = await supabase.functions.invoke('bulk-generate', {
        body: { jobId: job.id },
      });

      if (invokeError) throw invokeError;

      toast({ title: 'Job restarted', description: 'The job will resume processing from where it left off.' });
      await fetchJobs();
    } catch (err) {
      console.error('Failed to restart job:', err);
      toast({ title: 'Restart failed', description: err instanceof Error ? err.message : 'Unknown error', variant: 'destructive' });
    } finally {
      setActionLoading(null);
    }
  };

  const handleRetryPublish = async (job: BulkJob) => {
    if (!job.site_id) {
      toast({ title: 'No site configured', description: 'This job has no WordPress site assigned.', variant: 'destructive' });
      return;
    }

    const postIds = getPublishErrorPostIds(job);
    if (postIds.length === 0) {
      toast({ title: 'No posts to retry', description: 'No publish errors found.' });
      return;
    }

    setActionLoading(`retry-${job.id}`);
    try {
      const { data, error } = await supabase.functions.invoke('republish-posts', {
        body: { postIds, siteId: job.site_id, jobId: job.id },
      });

      if (error) throw error;

      toast({
        title: 'Republish complete',
        description: `${data.successCount} succeeded, ${data.failCount} failed out of ${postIds.length} posts.`,
      });
      await fetchJobs();
    } catch (err) {
      console.error('Failed to retry publish:', err);
      toast({ title: 'Retry failed', description: err instanceof Error ? err.message : 'Unknown error', variant: 'destructive' });
    } finally {
      setActionLoading(null);
    }
  };

  const handleRetryFailed = async (job: BulkJob) => {
    const failedTopics = getFailedTopics(job);
    if (failedTopics.length === 0) {
      toast({ title: 'No failed topics', description: 'No failed topics found to retry.' });
      return;
    }

    setActionLoading(`retry-failed-${job.id}`);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not authenticated');

      const { data: newJob, error: insertError } = await supabase
        .from('bulk_generation_jobs')
        .insert({
          user_id: user.id,
          template_id: job.template_id,
          ai_provider: job.ai_provider,
          ai_model: job.ai_model,
          site_id: job.site_id,
          auto_publish: job.auto_publish,
          topics: failedTopics,
          total_count: failedTopics.length,
          status: 'pending',
        })
        .select('id')
        .single();

      if (insertError) throw insertError;

      const { error: invokeError } = await supabase.functions.invoke('bulk-generate', {
        body: { jobId: newJob.id },
      });

      if (invokeError) throw invokeError;

      toast({ title: 'Retry job created', description: `Retrying ${failedTopics.length} failed topics in a new job.` });
      await fetchJobs();
    } catch (err) {
      console.error('Failed to retry failed posts:', err);
      toast({ title: 'Retry failed', description: err instanceof Error ? err.message : 'Unknown error', variant: 'destructive' });
    } finally {
      setActionLoading(null);
    }
  };

  if (loading) {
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
      <div>
        <h2 className="text-2xl font-bold text-foreground">Bulk Job History</h2>
        <p className="text-muted-foreground mt-1">{jobs.length} total jobs</p>
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="overflow-auto max-h-[180px]">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Status</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Template</TableHead>
                <TableHead>Site</TableHead>
                <TableHead>Model</TableHead>
                <TableHead>Progress</TableHead>
                <TableHead>Results</TableHead>
                <TableHead className="bg-background">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {jobs.map((job) => {
                const config = getStatusConfig(job.status);
                const StatusIcon = config.icon;
                const metrics = parseJobMetrics(job);
                const isCancelled = job.status === 'cancelled';
                const hasPublishErrors = metrics.publishErrors > 0;
                        const hasFailedPosts = metrics.failed > 0;

                        return (
                  <TableRow key={job.id}>
                    <TableCell>
                      <Badge className={config.className}>
                        <StatusIcon className={`w-3 h-3 mr-1 ${job.status === 'processing' ? 'animate-spin' : ''}`} />
                        {config.label}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground whitespace-nowrap">
                      {format(new Date(job.created_at), 'MMM d, yyyy HH:mm')}
                    </TableCell>
                    <TableCell className="font-medium">{job.template_name}</TableCell>
                    <TableCell className="text-muted-foreground">{job.site_name}</TableCell>
                    <TableCell className="text-muted-foreground text-xs font-mono">
                      {job.ai_model || '—'}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <div className="w-20 h-1.5 bg-muted rounded-full overflow-hidden">
                          <div
                            className="h-full bg-primary rounded-full transition-all"
                            style={{ width: `${job.total_count > 0 ? (job.current_index / job.total_count) * 100 : 0}%` }}
                          />
                        </div>
                        <span className="text-xs text-muted-foreground whitespace-nowrap">
                          {job.current_index}/{job.total_count}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs whitespace-nowrap">
                        <span className="text-emerald-600 font-medium">{metrics.published} pub</span>
                        <span className="text-muted-foreground">·</span>
                        <span className="text-muted-foreground font-medium">{metrics.drafted} draft</span>
                        <span className="text-muted-foreground">·</span>
                        <span className="text-yellow-600 font-medium">{metrics.skipped} skip</span>
                        <span className="text-muted-foreground">·</span>
                        <span className="text-orange-600 font-medium">{metrics.publishErrors} pub-err</span>
                        <span className="text-muted-foreground">·</span>
                        <span className="text-destructive font-medium">{metrics.failed} fail</span>
                      </div>
                    </TableCell>
                    <TableCell className="bg-background">
                      <div className="flex items-center gap-1">
                        {isCancelled && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleRestart(job)}
                            disabled={actionLoading !== null}
                            className="text-xs"
                          >
                            {actionLoading === `restart-${job.id}` ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <RotateCcw className="w-3 h-3" />
                            )}
                            Restart
                          </Button>
                        )}
                        {hasPublishErrors && job.site_id && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleRetryPublish(job)}
                            disabled={actionLoading !== null}
                            className="text-xs"
                          >
                            {actionLoading === `retry-${job.id}` ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <RefreshCw className="w-3 h-3" />
                            )}
                            Retry Publish
                          </Button>
                        )}
                        {hasFailedPosts && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleRetryFailed(job)}
                            disabled={actionLoading !== null}
                            className="text-xs"
                          >
                            {actionLoading === `retry-failed-${job.id}` ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <RotateCcw className="w-3 h-3" />
                            )}
                            Retry Failed
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          </div>
        </CardContent>
      </Card>

      {/* Show errors for failed jobs */}
      {jobs.filter(j => j.error).map(job => (
        <Card key={`error-${job.id}`} className="border-destructive/30">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2 text-destructive">
              <AlertTriangle className="w-4 h-4" />
              Error — {format(new Date(job.created_at), 'MMM d, yyyy HH:mm')}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground font-mono">{job.error}</p>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
