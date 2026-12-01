import { useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Download, Loader2 } from 'lucide-react';
import { reviewRowsCsv, type TopicReviewRow, type TopicVerdict } from '@/lib/topicQuality';

interface Props {
  open: boolean;
  rows: TopicReviewRow[];
  mode: 'add' | 'cleanup';
  busy?: boolean;
  onOpenChange: (o: boolean) => void;
  onChange: (rows: TopicReviewRow[]) => void;
  onConfirm: () => void;
}

const LABELS: Record<TopicVerdict, string> = { keep: 'Keep', fixed: 'Fixed', removed: 'Removed' };
const COLORS: Record<TopicVerdict, string> = { keep: 'text-green-700', fixed: 'text-blue-700', removed: 'text-red-700' };

export function TopicQualityReview({ open, rows, mode, busy, onOpenChange, onChange, onConfirm }: Props) {
  const [tab, setTab] = useState<TopicVerdict>('removed');
  const counts = useMemo(() => ({
    keep: rows.filter((r) => r.verdict === 'keep').length,
    fixed: rows.filter((r) => r.verdict === 'fixed').length,
    removed: rows.filter((r) => r.verdict === 'removed').length,
  }), [rows]);
  const selected = rows.filter((r) => r.include).length;

  const toggle = (idx: number) => onChange(rows.map((r, i) => (i === idx ? { ...r, include: !r.include } : r)));

  const downloadRemoved = () => {
    const blob = new Blob([reviewRowsCsv(rows.filter((r) => r.verdict === 'removed'))], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'removed-topics.csv';
    a.click();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Review topic quality</DialogTitle>
          <DialogDescription>
            Ticked topics will be {mode === 'add' ? 'added' : 'kept'}. Untick any you don't want, or tick a removed one to bring it back.
          </DialogDescription>
        </DialogHeader>
        <Tabs value={tab} onValueChange={(v) => setTab(v as TopicVerdict)}>
          <TabsList>
            {(['keep', 'fixed', 'removed'] as TopicVerdict[]).map((v) => (
              <TabsTrigger key={v} value={v}>{LABELS[v]} ({counts[v].toLocaleString()})</TabsTrigger>
            ))}
          </TabsList>
          {(['keep', 'fixed', 'removed'] as TopicVerdict[]).map((v) => (
            <TabsContent key={v} value={v}>
              <ScrollArea className="h-[min(420px,calc(90dvh-240px))] border rounded-md">
                <div className="divide-y">
                  {rows.map((r, i) => r.verdict !== v ? null : (
                    <label key={i} className="flex items-start gap-3 p-2 text-sm cursor-pointer hover:bg-secondary/40">
                      <Checkbox checked={r.include} onCheckedChange={() => toggle(i)} className="mt-0.5" />
                      <div className="flex-1 min-w-0">
                        {v === 'fixed' ? (
                          <span><span className="text-muted-foreground line-through">{r.original}</span> → <span className={COLORS.fixed}>{r.cleaned}</span></span>
                        ) : (
                          <span className={COLORS[v]}>{v === 'removed' ? r.original : r.cleaned}</span>
                        )}
                      </div>
                      {r.reason && <span className="text-xs text-muted-foreground max-w-[45%] break-words">{r.reason}</span>}
                    </label>
                  ))}
                  {counts[v] === 0 && <p className="p-4 text-sm text-muted-foreground">Nothing here.</p>}
                </div>
              </ScrollArea>
            </TabsContent>
          ))}
        </Tabs>
        <div className="flex items-center justify-between gap-2">
          <Button variant="outline" size="sm" onClick={downloadRemoved} disabled={counts.removed === 0}>
            <Download className="w-4 h-4 mr-1" /> Download removed (CSV)
          </Button>
          <Button variant="gradient" onClick={onConfirm} disabled={busy}>
            {busy && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
            {mode === 'add' ? `Add selected (${selected.toLocaleString()})` : `Apply: remove ${(rows.length - selected).toLocaleString()}, fix ${rows.filter((r) => r.include && r.verdict === 'fixed').length.toLocaleString()}`}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
