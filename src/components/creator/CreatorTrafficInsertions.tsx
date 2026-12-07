import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { Upload, Search, Loader2, Square, Copy, ExternalLink, Undo2, ChevronLeft, ChevronRight } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAppStore } from '@/stores/appStore';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { trafficUrls } from '@/lib/creatorTrafficUrls';
type Preview = { id?: string; title?: string; post_url?: string; url?: string; site?: string; status: string; product?: { title: string; asin: string; commission: number }; message?: string; error?: string };
async function invoke(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('creator-insert', { body });
  if (error) {
    const detail = error instanceof FunctionsHttpError ? await error.context.json().catch(() => null) : null;
    throw new Error(detail?.error || error.message);
  }
  if (data?.error) throw new Error(data.error);
  return data as Preview;
}
export function CreatorTrafficInsertions({ onClose }: { onClose: () => void }) {
  const { toast } = useToast(); const cache = useQueryClient();
  const sites = useAppStore(s => s.wordpressConfig?.sites || []);
  const [siteId, setSiteId] = useState('full-urls');
  const siteUrl = sites.find(site => site.id === siteId)?.siteUrl;
  const [text, setText] = useState(''); const [rows, setRows] = useState<Preview[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false); const [progress, setProgress] = useState('');
  const [page, setPage] = useState(0); const stop = useRef(false);
  const allStatuses = useQuery({ queryKey: ['creator-insertion-history', 'all-statuses'], queryFn: async () => {
    const out: { id: string; status: string }[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from('creator_post_insertions').select('id,status').order('created_at').order('id').range(from, from + 999);
      if (error) throw error; out.push(...(data || [])); if ((data || []).length < 1000) return out;
    }
  } });
  const statusOf = new Map((allStatuses.data || []).map(r => [r.id, r.status]));
  const pending = (allStatuses.data || []).filter(r => ['ready','failed'].includes(r.status)).map(r => r.id);
  const appliedIds = (allStatuses.data || []).filter(r => r.status === 'applied').map(r => r.id);
  const history = useQuery({ queryKey: ['creator-insertion-history', page], refetchInterval: 30000, queryFn: async () => {
    const { data, error, count } = await supabase.from('creator_post_insertions').select('id,title,post_url,status,error,created_at,product_id,creator_campaign_products(title,asin)', { count: 'exact' }).order('created_at', { ascending: false }).order('id').range(page * 25, page * 25 + 24);
    if (error) throw error; return { rows: data || [], count: count || 0 };
  } });
  const fail = (e: unknown) => toast({ title: 'Could not complete action', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
  const refresh = async () => { await cache.invalidateQueries({ queryKey: ['creator-insertion-history'] }); await cache.invalidateQueries({ queryKey: ['creator-appearances'] }); await cache.invalidateQueries({ queryKey: ['creator-products'] }); };
  async function scan() {
    let urls: string[]; try { urls = trafficUrls(text, siteUrl); } catch(e) { fail(e); return; }
    setBusy(true); stop.current = false; setRows([]); setSelected(new Set());
    try { for (let i = 0; i < urls.length && !stop.current; i++) {
      setProgress(`Scanning ${i + 1} / ${urls.length}`);
      let row: Preview; try { row = await invoke({ action: 'scan', url: urls[i] }); } catch(e) { row = { url: urls[i], status: 'failed', error: e instanceof Error ? e.message : String(e) }; }
      setRows(prev => [...prev, row]);
      if (row.id && row.status === 'ready') { const id = row.id; setSelected(prev => new Set([...prev, id])); }
    } } finally { setBusy(false); setProgress(''); await refresh(); }
  }
  async function apply() {
    if (!selected.size || !window.confirm(`Add one featured pick to ${selected.size} selected posts? Existing products will stay; applied posts get their pick moved.`)) return;
    setBusy(true); stop.current = false;
    try {
      const ids = [...selected]; let added = 0, fixed = 0, failed = 0;
      for (let i = 0; i < ids.length && !stop.current; i++) {
        setProgress(`Updating ${i + 1} / ${ids.length}`);
        const applied = statusOf.get(ids[i]) === 'applied';
        try { const result = await invoke({ action: applied ? 'reposition' : 'apply', id: ids[i] }); setRows(prev => prev.map(r => r.id === ids[i] ? { ...r, ...result, error: undefined } : r)); setSelected(prev => { const next = new Set(prev); next.delete(ids[i]); return next; }); if (applied) fixed++; else added++; }
        catch(e) { failed++; setRows(prev => prev.map(r => r.id === ids[i] ? { ...r, status: 'failed', error: e instanceof Error ? e.message : String(e) } : r)); }
      }
      toast({ title: 'Update run finished', description: `${added} added, ${fixed} fixed, ${failed} failed${stop.current ? ' (stopped early)' : ''}` });
    } finally { setBusy(false); setProgress(''); await refresh(); }
  }
  async function restore(id: string) {
    if (!window.confirm('Restore the saved content? The featured pick will be removed.')) return;
    setBusy(true); try { const result = await invoke({ action: 'restore', id }); setRows(prev => prev.map(r => r.id === id ? { ...r, ...result } : r)); await refresh(); toast({ title: 'Original post content restored' }); } catch(e) { fail(e); } finally { setBusy(false); }
  }
  async function retry(id: string) {
    if (!window.confirm('Retry this previously approved featured-pick update?')) return;
    setBusy(true); try { await invoke({ action: 'apply', id }); await refresh(); } catch(e) { fail(e); } finally { setBusy(false); }
  }
  async function copy(url: string) { try { await navigator.clipboard.writeText(url); toast({ title: 'Post URL copied' }); } catch(e) { fail(e); } }
  const links = (url?: string) => url && <div className="flex items-center gap-2 min-w-0"><a href={url} target="_blank" rel="noopener noreferrer" className="text-primary underline break-all text-sm min-w-0 flex-1">{url}</a><Button variant="ghost" size="icon" title="Open post" aria-label="Open post" asChild><a href={url} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4" /></a></Button><Button variant="outline" size="icon" title="Copy post URL" aria-label="Copy post URL" className="shrink-0" onClick={() => void copy(url)}><Copy className="h-4 w-4" /></Button></div>;
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}><DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto"><DialogHeader><DialogTitle>Top-performing posts · Featured picks</DialogTitle></DialogHeader>
    <div className="space-y-3">
      <Label htmlFor="traffic-site">Website</Label><Select value={siteId} disabled={busy} onValueChange={value => { setSiteId(value); setText(''); setRows([]); setSelected(new Set()); }}><SelectTrigger id="traffic-site" className="w-full"><SelectValue placeholder="Choose website" /></SelectTrigger><SelectContent><SelectItem value="full-urls">Full URLs · multiple sites</SelectItem>{sites.map(site => <SelectItem key={site.id} value={site.id}>{site.name} · {site.siteUrl}</SelectItem>)}</SelectContent></Select>
      <Label htmlFor="traffic-urls">{siteUrl ? 'Post slugs or URLs (one per line)' : 'Post URLs (one per line)'}</Label><Textarea id="traffic-urls" className="min-h-32" value={text} disabled={busy} onChange={e => { setText(e.target.value); setRows([]); setSelected(new Set()); }} placeholder={siteUrl ? '/gifts-for-men/\ngifts-for-dad' : 'https://www.browensgifts.com/gifts-for-men/\nhttps://www.diannsgifts.com/gifts-for-dad/'} />
      <Label htmlFor="traffic-file">Traffic report CSV or URL list</Label><Input key={siteId} id="traffic-file" type="file" accept=".csv,.txt,text/csv,text/plain" disabled={busy} onChange={async e => { const file = e.target.files?.[0]; if (!file) return; try { const input = await file.text(); const urls = trafficUrls(input, siteUrl); setText(urls.join('\n')); setRows([]); setSelected(new Set()); toast({ title: `${urls.length} unique post URLs loaded` }); } catch(err) { fail(err); } }} />
      <div className="flex flex-wrap gap-2 items-center"><Button onClick={() => void scan()} disabled={busy || !text.trim()}><Search className="h-4 w-4 mr-2" />Scan uploaded posts</Button><Button onClick={() => void apply()} disabled={busy || !selected.size}><Upload className="h-4 w-4 mr-2" />Add featured pick · {selected.size}</Button>{busy && <><Loader2 className="h-4 w-4 animate-spin" /><span role="status" className="text-sm">{progress}</span><Button variant="outline" size="icon" title="Stop after current post" aria-label="Stop after current post" onClick={() => { stop.current = true; }}><Square className="h-4 w-4" /></Button></>}</div>
    </div>
    {!!rows.length && <section className="space-y-3"><h2 className="font-semibold">Matching preview</h2><div className="divide-y divide-border">{rows.map((r, i) => <article key={r.id || `${r.url}-${i}`} className="py-3 space-y-2"><div className="flex gap-3 items-start">{r.id && ['ready','failed'].includes(r.status) && <Checkbox aria-label={`Select ${r.title}`} disabled={busy} checked={selected.has(r.id)} onCheckedChange={checked => { const id = r.id; if (!id) return; setSelected(prev => { const next = new Set(prev); if (checked) next.add(id); else next.delete(id); return next; }); }} />}<div className="min-w-0 flex-1"><p className="font-medium break-words">{r.title || r.url}</p><p className="text-sm text-muted-foreground">{r.site}</p>{r.product && <p className="text-sm break-words">{r.product.title} · {r.product.commission}% commission</p>}</div><Badge variant="outline" className="shrink-0">{r.status}</Badge></div>{links(r.post_url || r.url)}{(r.error || r.message) && <p role={r.error ? 'alert' : undefined} className={r.error ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>{r.error || r.message}</p>}</article>)}</div></section>}
    <section className="space-y-3 border-t border-border pt-4"><div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold flex-1">Backups & update history</h2><Button variant="outline" size="sm" disabled={busy || !pending.length} onClick={() => setSelected(prev => new Set([...prev, ...pending]))}>Select all ready & failed ({pending.length})</Button><Button variant="outline" size="sm" disabled={busy || !appliedIds.length} onClick={() => setSelected(prev => new Set([...prev, ...appliedIds]))}>Select all applied to fix ({appliedIds.length})</Button><Button variant="ghost" size="sm" disabled={busy || !selected.size} onClick={() => setSelected(new Set())}>Clear selection</Button></div><p className="text-sm text-muted-foreground">Selected applied posts get their pick moved to the new position (middle of the Top 3, or first in the list).</p>{history.isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : history.error ? <p role="alert" className="text-destructive">Could not load backups.</p> : !history.data?.rows.length ? <p className="text-sm text-muted-foreground">No uploaded posts scanned yet.</p> : <div className="divide-y divide-border">{history.data.rows.map(r => <article key={r.id} className="py-3 space-y-2"><div className="flex flex-wrap items-center gap-2">{['ready','failed','applied'].includes(r.status) && <Checkbox aria-label={`Select ${r.title}`} disabled={busy} checked={selected.has(r.id)} onCheckedChange={checked => setSelected(prev => { const next = new Set(prev); if (checked) next.add(r.id); else next.delete(r.id); return next; })} />}<p className="font-medium break-words flex-1 min-w-0">{r.title}</p><Badge variant="outline">{r.status}</Badge>{['applied','failed','restoring'].includes(r.status) && <Button variant="outline" size="sm" disabled={busy} onClick={() => void restore(r.id)}><Undo2 className="h-4 w-4 mr-2" />Restore original</Button>}{['failed','applying'].includes(r.status) && <Button variant="outline" size="sm" disabled={busy} onClick={() => void retry(r.id)}>Retry update</Button>}</div>{r.creator_campaign_products && <p className="text-sm text-muted-foreground break-words">{r.creator_campaign_products.title}</p>}{links(r.post_url)}{r.error && <p className="text-destructive text-sm" role="alert">{r.error}</p>}</article>)}</div>}{(history.data?.count || 0) > 25 && <div className="flex items-center justify-between"><Button variant="outline" size="icon" title="Previous backups" aria-label="Previous backups" disabled={!page || busy} onClick={() => setPage(p => p - 1)}><ChevronLeft className="h-4 w-4" /></Button><span className="text-sm">{page * 25 + 1}–{Math.min((page + 1) * 25, history.data?.count || 0)} of {history.data?.count}</span><Button variant="outline" size="icon" title="Next backups" aria-label="Next backups" disabled={(page + 1) * 25 >= (history.data?.count || 0) || busy} onClick={() => setPage(p => p + 1)}><ChevronRight className="h-4 w-4" /></Button></div>}</section>
  </DialogContent></Dialog>;
}
