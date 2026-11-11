import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { supabase } from '@/integrations/supabase/client';

type Row = { id: string; status: string; created_at: string; updated_at: string; last_error: string | null; site: string; total: number; counts: Record<string, number> };

async function load(): Promise<Row[]> {
  const { data: jobs } = await supabase.from('rewrite_jobs').select('id,status,created_at,updated_at,last_error,site_id').order('created_at', { ascending: false }).limit(10);
  if (!jobs?.length) return [];
  const { data: sites } = await supabase.from('wordpress_sites').select('id,name');
  return Promise.all(jobs.map(async (j) => {
    const counts: Record<string, number> = {};
    let total = 0;
    for (const s of ['pending', 'retry', 'done', 'failed', 'missing']) {
      const { count } = await supabase.from('rewrite_items').select('id', { count: 'exact', head: true }).eq('job_id', j.id).eq('status', s);
      counts[s] = count || 0; total += count || 0;
    }
    const { count: all } = await supabase.from('rewrite_items').select('id', { count: 'exact', head: true }).eq('job_id', j.id);
    total = all ?? total;
    return { ...j, site: sites?.find((x) => x.id === j.site_id)?.name || '—', total, counts };
  }));
}

export function RewriteJobsPanel() {
  const { data, isFetching } = useQuery({ queryKey: ['rewrite-jobs'], queryFn: load, refetchInterval: 15000 });
  if (!data?.length) return null;
  const sum = data.filter((r) => r.total > 5 && r.status === 'running').reduce((a, r) => ({ done: a.done + r.counts.done, total: a.total + r.total }), { done: 0, total: 0 });
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          In-place rewrites {isFetching && <RefreshCw className="h-4 w-4 animate-spin text-muted-foreground" />}
        </CardTitle>
        <CardDescription>Existing posts being rewritten (title, URL, image and author kept). Refreshes every 15s.{sum.total > 0 && ` Overall: ${sum.done} / ${sum.total} done.`}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {data.map((r) => {
          const finished = r.counts.done + r.counts.failed + r.counts.missing;
          return (
            <div key={r.id} className="space-y-1.5 rounded-md border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="font-medium">{r.site} · <span className="font-mono text-xs text-muted-foreground">{r.id.slice(0, 8)}</span></span>
                <Badge variant={r.status === 'running' ? 'default' : r.status === 'completed' ? 'secondary' : 'outline'}>{r.status}</Badge>
              </div>
              <Progress value={r.total ? (finished / r.total) * 100 : 0} />
              <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                <span>{r.counts.done} / {r.total} done</span>
                <span>{r.counts.pending + r.counts.retry} waiting</span>
                {r.counts.failed > 0 && <span className="text-destructive">{r.counts.failed} failed</span>}
                {r.counts.missing > 0 && <span>{r.counts.missing} not found</span>}
                <span>updated {new Date(r.updated_at).toLocaleTimeString()}</span>
              </div>
              {r.last_error && <p className="text-xs text-destructive">{r.last_error}</p>}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
