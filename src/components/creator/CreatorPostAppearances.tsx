import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Copy, ExternalLink, Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAppStore } from '@/stores/appStore';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { wordpressAppearanceUrl } from '@/lib/creatorAppearance';

const PAGE_SIZE = 50;
export function CreatorPostAppearances({ productId, asin, onClose }: { productId: string; asin: string; onClose: () => void }) {
  const [page, setPage] = useState(0);
  const sites = useAppStore((s) => s.wordpressConfig.sites);
  const { toast } = useToast();
  const history = useQuery({
    queryKey: ['creator-appearances', productId, page], refetchInterval: 30000,
    queryFn: async () => {
      const { data, error, count } = await supabase.from('creator_product_uses')
        .select('created_at,post_id,posts(title,site_id,status,wordpress_post_id)', { count: 'exact' })
        .eq('product_id', productId).order('created_at', { ascending: false }).order('post_id')
        .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
      if (error) throw error;
      return { rows: data || [], count: count || 0 };
    },
  });
  const copy = async (url: string) => {
    try { await navigator.clipboard.writeText(url); toast({ title: 'WordPress post URL copied' }); }
    catch { toast({ title: 'Could not copy URL', description: url, variant: 'destructive' }); }
  };
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
      <DialogHeader><DialogTitle>Post appearances · {asin}</DialogTitle></DialogHeader>
      {history.isLoading ? <Loader2 className="h-5 w-5 animate-spin" aria-label="Loading post appearances" />
        : history.error ? <p role="alert" className="text-destructive">Could not load post appearances. <Button variant="link" onClick={() => void history.refetch()}>Retry</Button></p>
        : !history.data?.rows.length ? <p className="text-muted-foreground">No recorded post appearances yet.</p>
        : <div className="divide-y divide-border">{history.data.rows.map((row) => {
          const post = row.posts;
          const site = sites.find((s) => s.id === post?.site_id);
          const url = site && post ? wordpressAppearanceUrl(site.siteUrl, post.wordpress_post_id) : null;
          return <div key={row.post_id} className="py-4 space-y-2">
            <p className="font-medium break-words">{post?.title || 'Post unavailable'}</p>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><span>{site?.name || 'Website unavailable'}</span><Badge variant="outline">{post?.status || 'Unavailable'}</Badge><span>{row.created_at.slice(0, 10)}</span></div>
            {url ? <div className="flex gap-2 items-center min-w-0">
              <a className="text-sm text-primary underline break-all flex-1 min-w-0" href={url} target="_blank" rel="noopener noreferrer">{url}</a>
              <Button variant="ghost" size="icon" className="shrink-0" title="Open WordPress post" asChild><a href={url} target="_blank" rel="noopener noreferrer" aria-label={`Open WordPress post: ${post?.title}`}><ExternalLink className="h-4 w-4" /></a></Button>
              <Button variant="outline" size="icon" className="shrink-0" title="Copy WordPress post URL" aria-label={`Copy WordPress post URL: ${post?.title}`} onClick={() => void copy(url)}><Copy className="h-4 w-4" /></Button>
            </div> : <p className="text-sm text-muted-foreground">No WordPress link available.</p>}
          </div>;
        })}</div>}
      {(history.data?.count || 0) > PAGE_SIZE && <div className="flex justify-between items-center gap-3">
        <Button variant="outline" size="icon" aria-label="Previous appearances" title="Previous appearances" disabled={page === 0} onClick={() => setPage((p) => p - 1)}><ChevronLeft className="h-4 w-4" /></Button>
        <span className="text-sm text-muted-foreground">{page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, history.data?.count || 0)} of {history.data?.count}</span>
        <Button variant="outline" size="icon" aria-label="Next appearances" title="Next appearances" disabled={(page + 1) * PAGE_SIZE >= (history.data?.count || 0)} onClick={() => setPage((p) => p + 1)}><ChevronRight className="h-4 w-4" /></Button>
      </div>}
    </DialogContent>
  </Dialog>;
}