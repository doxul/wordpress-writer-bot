import { useQuery, useQueryClient } from '@tanstack/react-query';
import { History, Download, Trash2, Loader2 } from 'lucide-react';
import { useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { listReviews, deleteReview, reviewRowsCsv, downloadCsv } from '@/lib/topicQuality';

const STATUS: Record<string, string> = { confirmed: 'Applied', cancelled: 'Cancelled', pending: 'Not applied yet' };

export function TopicReviewHistory({ siteId, siteName, refreshKey }: { siteId: string; siteName: string; refreshKey: number }) {
  const qc = useQueryClient();
  const key = ['topic-reviews', siteId];
  const { data, isLoading } = useQuery({ queryKey: key, queryFn: () => listReviews(siteId) });
  useEffect(() => { qc.invalidateQueries({ queryKey: key }); }, [refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const slug = siteName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return (
    <Card className="animate-fade-in">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><History className="w-5 h-5" /> Review history</CardTitle>
        <CardDescription>Past AI keyword checks for {siteName}. Download any one as a CSV with kept, fixed and rejected keywords.</CardDescription>
      </CardHeader>
      <CardContent>
        {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : !data?.length ? (
          <p className="text-sm text-muted-foreground">No reviews yet for this website.</p>
        ) : (
          <div className="divide-y rounded-md border max-h-80 overflow-y-auto">
            {data.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center gap-2 p-3 text-sm">
                <div className="flex-1 min-w-[200px]">
                  <div className="font-medium">{new Date(r.created_at).toLocaleString()} · {r.mode === 'cleanup' ? 'Clean up' : 'Add'}</div>
                  <div className="text-muted-foreground">
                    <span className="text-green-700">{r.kept_count} kept</span> · <span className="text-blue-700">{r.fixed_count} fixed</span> · <span className="text-red-700">{r.rejected_count} rejected</span>
                    {r.ai_unchecked > 0 && <span> · part not AI-checked</span>}
                  </div>
                </div>
                <Badge variant="outline">{STATUS[r.status] ?? r.status}</Badge>
                <Button size="sm" variant="outline" onClick={() => downloadCsv(`${slug}-topic-review-${r.created_at.slice(0, 10)}.csv`, reviewRowsCsv(r.rows))}>
                  <Download className="w-4 h-4 mr-1" /> Download CSV
                </Button>
                <Button size="icon" variant="ghost" aria-label="Delete review" onClick={async () => { await deleteReview(r.id); qc.invalidateQueries({ queryKey: key }); }}>
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
