import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Clock, CheckCircle, XCircle, Loader2, AlertTriangle, Ban } from 'lucide-react';
import { format } from 'date-fns';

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

export function BulkJobHistory() {
  const [jobs, setJobs] = useState<BulkJob[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchJobs = async () => {
      setLoading(true);
      try {
        // Fetch jobs
        const { data: jobsData } = await supabase
          .from('bulk_generation_jobs')
          .select('*')
          .order('created_at', { ascending: false });

        if (!jobsData || jobsData.length === 0) {
          setJobs([]);
          setLoading(false);
          return;
        }

        // Fetch template and site names
        // Filter template IDs to only valid UUIDs (non-default templates)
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
        // For non-UUID template IDs (defaults), use a friendly name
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

    fetchJobs();
  }, []);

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
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Status</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Template</TableHead>
                <TableHead>Site</TableHead>
                <TableHead>Model</TableHead>
                <TableHead>Progress</TableHead>
                <TableHead className="text-right">Published</TableHead>
                <TableHead className="text-right">Drafted</TableHead>
                <TableHead className="text-right">Skipped</TableHead>
                <TableHead className="text-right">Pub Errors</TableHead>
                <TableHead className="text-right">Failed</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {jobs.map((job) => {
                const config = getStatusConfig(job.status);
                const StatusIcon = config.icon;
                const metrics = parseJobMetrics(job);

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
                    <TableCell className="text-right text-emerald-400 font-medium">{metrics.published}</TableCell>
                    <TableCell className="text-right text-muted-foreground font-medium">{metrics.drafted}</TableCell>
                    <TableCell className="text-right text-yellow-400 font-medium">{metrics.skipped}</TableCell>
                    <TableCell className="text-right text-orange-400 font-medium">{metrics.publishErrors}</TableCell>
                    <TableCell className="text-right text-destructive font-medium">{metrics.failed}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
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
