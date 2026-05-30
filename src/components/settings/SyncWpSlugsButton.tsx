import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Database, Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from '@/hooks/use-toast';

interface SyncJob {
  id: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  current_page: number;
  total_synced: number;
  total_estimated: number;
  error: string | null;
}

interface Props {
  siteId: string;
  siteName: string;
}

export const SyncWpSlugsButton = ({ siteId, siteName }: Props) => {
  const [job, setJob] = useState<SyncJob | null>(null);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      const { data } = await supabase
        .from('wp_slug_sync_jobs')
        .select('*')
        .eq('site_id', siteId)
        .order('created_at', { ascending: false })
        .limit(1);
      if (!cancelled) setJob((data?.[0] as SyncJob) || null);
    };
    poll();
    const t = setInterval(poll, 3000);
    return () => { cancelled = true; clearInterval(t); };
  }, [siteId]);

  const handleStart = async () => {
    setStarting(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('not authenticated');
      const { data, error } = await supabase.functions.invoke('sync-wp-slugs', {
        body: { site_id: siteId, user_id: user.id },
      });
      if (error) throw error;
      toast({
        title: 'Slug sync started',
        description: `Importing post slugs for ${siteName}.`,
      });
      if (data?.job_id) {
        const { data: jobData } = await supabase
          .from('wp_slug_sync_jobs').select('*').eq('id', data.job_id).maybeSingle();
        if (jobData) setJob(jobData as SyncJob);
      }
    } catch (e) {
      toast({
        title: 'Failed to start sync',
        description: e instanceof Error ? e.message : String(e),
        variant: 'destructive',
      });
    } finally {
      setStarting(false);
    }
  };

  const isRunning = job && (job.status === 'pending' || job.status === 'running');
  const pct = job && job.total_estimated > 0
    ? Math.min(100, Math.round((job.total_synced / job.total_estimated) * 100))
    : 0;

  return (
    <div className="space-y-2">
      <Button variant="outline" size="sm" onClick={handleStart} disabled={!!isRunning || starting}>
        {isRunning || starting ? (
          <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
        ) : (
          <Database className="w-3.5 h-3.5 mr-1.5" />
        )}
        {isRunning ? 'Syncing slugs…' : 'Sync slugs from WordPress'}
      </Button>

      {job && (
        <div className="text-xs text-muted-foreground space-y-1">
          {isRunning && (
            <>
              <Progress value={pct} className="h-1.5" />
              <div>
                {job.total_synced.toLocaleString()} / {job.total_estimated?.toLocaleString() || '?'} slugs imported
              </div>
            </>
          )}
          {job.status === 'completed' && (
            <div>✓ {job.total_synced.toLocaleString()} slugs cached</div>
          )}
          {job.status === 'failed' && (
            <div className="text-destructive">Failed: {job.error || 'unknown error'}</div>
          )}
        </div>
      )}
    </div>
  );
};
