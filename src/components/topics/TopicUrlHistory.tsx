import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/hooks/use-toast';
import { retryUrlCorrection } from '@/lib/topicUrlCorrection';

export function TopicUrlHistory({ siteId, refreshKey }: { siteId: string; refreshKey: number }) {
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState('');
  const [retrying, setRetrying] = useState<string | null>(null);
  useEffect(() => { setPage(0); setSearch(''); }, [siteId]);
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['topic-url-history', siteId, page, search, refreshKey],
    refetchInterval: 30000,
    queryFn: async () => {
      let query = supabase.from('topic_url_changes').select('id,topic_name,old_slug,status,created_at,source,old_url,new_url,error,redirect_verified', { count: 'exact' }).eq('site_id', siteId).order('created_at', { ascending: false }).order('id').range(page * 25, page * 25 + 24);
      if (search.trim()) query = query.ilike('topic_name', `%${search.trim().replace(/[%_]/g, '')}%`);
      const result = await query;
      if (result.error) throw result.error;
      return { rows: result.data ?? [], count: result.count ?? 0 };
    },
  });
  const retry = async (row: { id: string; old_slug: string; topic_name: string }) => {
    setRetrying(row.id);
    try {
      const result = await retryUrlCorrection(siteId, row.old_slug, row.topic_name);
      toast({ title: result?.changed ? 'URL updated' : 'No URL change needed', description: row.topic_name });
    } catch (e) {
      toast({ title: 'URL change failed again', description: e instanceof Error ? e.message : 'Please retry later.', variant: 'destructive' });
    } finally { setRetrying(null); refetch(); }
  };
  return <section className="space-y-3 border-t border-border pt-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-semibold text-lg">URL Change History</h2>
      <Button variant="outline" size="icon" aria-label="Refresh URL history" disabled={isFetching} onClick={() => refetch()}><RefreshCw className="h-4 w-4" /></Button>
    </div>
    <Input aria-label="Search URL history" placeholder="Search keywords…" value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} />
    {error ? <p className="text-destructive text-sm">Could not load URL history. Refresh to try again.</p> : !data?.rows.length ? <p className="text-muted-foreground text-sm">{isFetching ? 'Loading URL history…' : 'No URL changes for this website.'}</p> : <div className="divide-y divide-border">
      {data.rows.map(row => <div key={row.id} className="py-3 space-y-2 text-sm">
        <div className="flex flex-wrap items-center gap-2"><strong className="break-words">{row.topic_name}</strong><Badge variant="outline">{row.status}</Badge><span className="text-muted-foreground">{new Date(row.created_at).toLocaleString()} · {row.source === 'bulk' ? 'Bulk Generate' : 'Topics'}</span></div>
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 min-w-0">
          <a className="text-primary underline break-all" href={row.old_url} target="_blank" rel="noopener noreferrer">{row.old_url}</a><ArrowRight className="h-4 w-4 shrink-0" /><a className="text-primary underline break-all" href={row.new_url} target="_blank" rel="noopener noreferrer">{row.new_url}</a>
        </div>
        {row.error && <p className="text-destructive break-words">{row.error}</p>}
        {row.status === 'failed' && <Button variant="outline" size="sm" disabled={retrying !== null} onClick={() => retry(row)}>{retrying === row.id ? 'Retrying…' : 'Retry'}</Button>}
        {row.status === 'applied' && <p className="text-muted-foreground">{row.redirect_verified ? 'Permanent redirect verified' : 'URL updated; redirect not yet verified'}</p>}
      </div>)}
    </div>}
    <div className="flex items-center justify-between gap-2 text-sm"><span>{data?.count ?? 0} records · Page {page + 1}</span><div className="flex gap-2"><Button variant="outline" size="icon" aria-label="Previous URL history page" disabled={page === 0 || isFetching} onClick={() => setPage(p => p - 1)}><ChevronLeft className="h-4 w-4" /></Button><Button variant="outline" size="icon" aria-label="Next URL history page" disabled={(page + 1) * 25 >= (data?.count ?? 0) || isFetching} onClick={() => setPage(p => p + 1)}><ChevronRight className="h-4 w-4" /></Button></div></div>
  </section>;
}
