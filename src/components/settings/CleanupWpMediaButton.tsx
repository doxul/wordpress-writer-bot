import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Progress } from '@/components/ui/progress';
import { HardDriveDownload, Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from '@/hooks/use-toast';

interface CleanupJob {
  id: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
  total_count: number;
  processed_count: number;
  migrated_count: number;
  skipped_count: number;
  failed_count: number;
  freed_bytes: number;
  error: string | null;
}

interface Props {
  siteId: string;
  siteName: string;
}

function formatBytes(n: number): string {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(1)} ${u[i]}`;
}

export const CleanupWpMediaButton = ({ siteId, siteName }: Props) => {
  const [job, setJob] = useState<CleanupJob | null>(null);
  const [starting, setStarting] = useState(false);

  // Poll for the latest non-completed job on this site, plus the most recent completed
  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      const { data } = await supabase
        .from('cleanup_jobs')
        .select('*')
        .eq('site_id', siteId)
        .order('created_at', { ascending: false })
        .limit(1);
      if (!cancelled) setJob((data?.[0] as CleanupJob) || null);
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
      const { data, error } = await supabase.functions.invoke('cleanup-wp-media', {
        body: { site_id: siteId, user_id: user.id },
      });
      if (error) throw error;
      toast({
        title: 'Cleanup started',
        description: `Migrating featured images for ${siteName} to Lovable Cloud.`,
      });
      if (data?.job_id) {
        const { data: jobData } = await supabase
          .from('cleanup_jobs').select('*').eq('id', data.job_id).maybeSingle();
        if (jobData) setJob(jobData as CleanupJob);
      }
    } catch (e) {
      toast({
        title: 'Failed to start cleanup',
        description: e instanceof Error ? e.message : String(e),
        variant: 'destructive',
      });
    } finally {
      setStarting(false);
    }
  };

  const isRunning = job && (job.status === 'pending' || job.status === 'running');
  const pct = job && job.total_count > 0
    ? Math.min(100, Math.round((job.processed_count / job.total_count) * 100))
    : 0;

  return (
    <div className="space-y-2">
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="outline" size="sm" disabled={!!isRunning || starting}>
            {isRunning || starting ? (
              <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
            ) : (
              <HardDriveDownload className="w-3.5 h-3.5 mr-1.5" />
            )}
            {isRunning ? 'Cleanup running…' : 'Cleanup WP Media'}
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Move featured images to Lovable Cloud?</AlertDialogTitle>
            <AlertDialogDescription>
              This will go through every post on <strong>{siteName}</strong>, move the
              featured image to Lovable Cloud, hot-link it back to the post (via the
              FIFU plugin if installed, otherwise as an inline image), and then{' '}
              <strong>delete the original file from WordPress</strong> to free disk space.
              This runs in the background and can take a while.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleStart}>Start cleanup</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {job && (
        <div className="text-xs text-muted-foreground space-y-1">
          {isRunning && (
            <>
              <Progress value={pct} className="h-1.5" />
              <div>
                {job.processed_count}/{job.total_count || '?'} posts • {job.migrated_count} replaced •{' '}
                {job.skipped_count} skipped • {job.failed_count} no image •{' '}
                {formatBytes(job.freed_bytes)} freed
              </div>
            </>
          )}
          {job.status === 'completed' && (
            <div>
              ✓ Completed: {job.migrated_count} replaced, {job.skipped_count} skipped,{' '}
              {job.failed_count} no image, {formatBytes(job.freed_bytes)} freed
            </div>
          )}
          {job.status === 'failed' && (
            <div className="text-destructive">Failed: {job.error || 'unknown error'}</div>
          )}
        </div>
      )}
    </div>
  );
};
