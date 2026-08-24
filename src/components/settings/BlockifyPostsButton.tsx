import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Progress } from '@/components/ui/progress';
import { Input } from '@/components/ui/input';

import { Blocks, Eye, Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from '@/hooks/use-toast';

interface BlockifyJob {
  id: string;
  dry_run: boolean;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
  total_count: number;
  processed_count: number;
  converted_count: number;
  skipped_count: number;
  failed_count: number;
  blocks_before: number;
  blocks_after: number;
  current_activity: string | null;
  error: string | null;
}

interface Props {
  siteId: string;
  siteName: string;
}

export const BlockifyPostsButton = ({ siteId, siteName }: Props) => {
  const [job, setJob] = useState<BlockifyJob | null>(null);
  const [starting, setStarting] = useState<'dry' | 'run' | null>(null);
  const [singleInput, setSingleInput] = useState('');
  const [singleBusy, setSingleBusy] = useState(false);
  const [singleResult, setSingleResult] = useState<string | null>(null);

  const runSingle = async () => {
    const value = singleInput.trim();
    if (!value) return;
    setSingleBusy(true);
    setSingleResult(null);
    try {
      const { data, error } = await supabase.functions.invoke('blockify-posts', {
        body: { site_id: siteId, post_url: value },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      if (data?.written) {
        setSingleResult(`✓ ${data.slug}: ${data.blocks_before} → ${data.blocks_after} blocks — saved to WordPress`);
      } else {
        setSingleResult(`Skipped ${data?.slug || value}: ${data?.skipped_reason || 'no change needed'}`);
      }
    } catch (e) {
      setSingleResult(`Failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSingleBusy(false);
    }
  };


  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      const { data } = await supabase
        .from('blockify_jobs')
        .select('*')
        .eq('site_id', siteId)
        .order('created_at', { ascending: false })
        .limit(1);
      if (!cancelled) setJob((data?.[0] as BlockifyJob) || null);
    };
    poll();
    const t = setInterval(poll, 3000);
    return () => { cancelled = true; clearInterval(t); };
  }, [siteId]);

  const start = async (dryRun: boolean) => {
    setStarting(dryRun ? 'dry' : 'run');
    try {
      const { data, error } = await supabase.functions.invoke('blockify-posts', {
        body: { site_id: siteId, dry_run: dryRun },
      });
      if (error) throw error;
      toast({
        title: dryRun ? 'Preview started' : 'Block conversion started',
        description: dryRun
          ? `Checking every post on ${siteName} — nothing will be written.`
          : `Splitting posts on ${siteName} into editable blocks.`,
      });
      if (data?.job_id) {
        const { data: jobData } = await supabase
          .from('blockify_jobs').select('*').eq('id', data.job_id).maybeSingle();
        if (jobData) setJob(jobData as BlockifyJob);
      }
    } catch (e) {
      toast({
        title: 'Failed to start',
        description: e instanceof Error ? e.message : String(e),
        variant: 'destructive',
      });
    } finally {
      setStarting(null);
    }
  };

  const isRunning = !!job && (job.status === 'pending' || job.status === 'running');
  const pct = job && job.total_count > 0
    ? Math.min(100, Math.round((job.processed_count / job.total_count) * 100))
    : 0;
  const avgAfter = job && job.converted_count > 0
    ? Math.round(job.blocks_after / job.converted_count)
    : 0;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={singleInput}
          onChange={(e) => setSingleInput(e.target.value)}
          placeholder="Post URL or slug"
          className="h-8 w-64 text-xs"
          disabled={singleBusy}
        />
        <Button
          variant="outline"
          size="sm"
          disabled={singleBusy || !singleInput.trim()}
          onClick={runSingle}
        >
          {singleBusy ? (
            <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
          ) : (
            <Blocks className="w-3.5 h-3.5 mr-1.5" />
          )}
          Blockify this post
        </Button>
      </div>
      {singleResult && (
        <div className="text-xs text-muted-foreground break-words">{singleResult}</div>
      )}

      <div className="flex flex-wrap items-center gap-2">

        <Button
          variant="outline"
          size="sm"
          disabled={isRunning || starting !== null}
          onClick={() => start(true)}
        >
          {starting === 'dry' ? (
            <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
          ) : (
            <Eye className="w-3.5 h-3.5 mr-1.5" />
          )}
          Preview blocks (dry run)
        </Button>

        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="outline" size="sm" disabled={isRunning || starting !== null}>
              {isRunning || starting === 'run' ? (
                <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
              ) : (
                <Blocks className="w-3.5 h-3.5 mr-1.5" />
              )}
              {isRunning ? 'Blockify running…' : 'Blockify posts'}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Split posts into editable blocks?</AlertDialogTitle>
              <AlertDialogDescription>
                Every post on <strong>{siteName}</strong> will be rewritten from one giant
                HTML block into many small WordPress blocks — one per paragraph, heading,
                list and section — so Mediavine can place in-content ads. Nothing about the
                design, text or images changes; posts that already use blocks are skipped,
                and any post whose visible content would change is skipped instead of saved.
                This runs in the background.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={() => start(false)}>Start conversion</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>

      {job && (
        <div className="text-xs text-muted-foreground space-y-1">
          {isRunning && (
            <>
              <Progress value={pct} className="h-1.5" />
              <div>
                {job.dry_run ? 'Preview' : 'Converting'} • {job.processed_count}/{job.total_count || '?'} posts •{' '}
                {job.converted_count} {job.dry_run ? 'convertible' : 'converted'} • {job.skipped_count} skipped •{' '}
                {job.failed_count} failed
              </div>
              {job.current_activity && (
                <div className="truncate">{job.current_activity}</div>
              )}
            </>
          )}
          {job.status === 'completed' && (
            <div>
              ✓ {job.dry_run ? 'Preview' : 'Converted'}: {job.converted_count}{' '}
              {job.dry_run ? 'posts would be split' : 'posts split'}, {job.skipped_count} skipped,{' '}
              {job.failed_count} failed
              {avgAfter > 0 && <> • ~{avgAfter} blocks per post</>}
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
