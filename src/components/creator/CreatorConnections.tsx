import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Upload, RefreshCw, Pencil, Trash2, Archive, ExternalLink, Loader2, Handshake, History, Sparkles } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAppStore } from '@/stores/appStore';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { parseCreatorCsv, type CreatorImport } from '@/lib/creatorCsv';
import type { Tables } from '@/integrations/supabase/types';
import { CreatorPostAppearances } from './CreatorPostAppearances';
import { CreatorTrafficInsertions } from './CreatorTrafficInsertions';

type Campaign = Tables<'creator_campaigns'>;
type Product = Tables<'creator_campaign_products'>;
type Preview = CreatorImport & { asin?: string; url?: string; status: string; error?: string; product?: { title: string; imageUrl: string; price: string; productGroup?: string; detailPageUrl: string; features: string[] } };
const tags = (text: string) => text.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean);
const day = (value: string) => value.slice(0, 10);
const endTime = (value: string) => new Date(`${value}T23:59:59.999Z`).toISOString();
const blankForm = () => ({ name: '', brand: '', commission: '', starts: new Date().toISOString().slice(0, 10), ends: '', sites: [] as string[], notes: '' });
const statusOf = (c: Campaign) => c.archived ? 'Archived' : Date.parse(c.ends_at) < Date.now() ? 'Expired' : Date.parse(c.starts_at) > Date.now() ? 'Upcoming' : Date.parse(c.ends_at) - Date.now() < 3 * 86400000 ? 'Expiring soon' : 'Active';

export function CreatorConnections() {
  const { toast } = useToast();
  const cache = useQueryClient();
  const sites = useAppStore((s) => s.wordpressConfig?.sites || []);
  const [selected, setSelected] = useState<string>('');
  const [editing, setEditing] = useState<Campaign | null>(null);
  const [campaignOpen, setCampaignOpen] = useState(false);
  const [form, setForm] = useState(blankForm);
  const [importOpen, setImportOpen] = useState(false);
  const [lines, setLines] = useState('');
  const [csv, setCsv] = useState<CreatorImport[] | null>(null);
  const [defaults, setDefaults] = useState({ commission: '', end_date: '', keywords: '', audience: '' });
  const [preview, setPreview] = useState<Preview[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [productEdit, setProductEdit] = useState<Product | null>(null);
  const [appearanceProduct, setAppearanceProduct] = useState<Product | null>(null);
  const [trafficOpen, setTrafficOpen] = useState(false);
  const [productForm, setProductForm] = useState({ commission: '', audience: '', keywords: '', ends: '' });
  const campaignsQuery = useQuery({ queryKey: ['creator-campaigns'], refetchInterval: 30000, queryFn: async () => {
    const { data, error } = await supabase.from('creator_campaigns').select('*').order('created_at', { ascending: false });
    if (error) throw error; return data;
  } });
  const productsQuery = useQuery({ queryKey: ['creator-products', selected], enabled: !!selected, refetchInterval: 30000, queryFn: async () => {
    const result: Product[] = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabase.from('creator_campaign_products').select('*').eq('campaign_id', selected).order('id').range(offset, offset + 999);
      if (error) throw error; result.push(...data); if (data.length < 1000) return result;
    }
  } });
  const campaigns = campaignsQuery.data || [];
  const products = productsQuery.data || [];
  const campaign = campaigns.find((c) => c.id === selected);
  const fail = (error: unknown) => toast({ title: 'Could not complete action', description: error instanceof Error ? error.message : String((error as { message?: string })?.message || error), variant: 'destructive' });
  const refresh = () => { void cache.invalidateQueries({ queryKey: ['creator-campaigns'] }); void cache.invalidateQueries({ queryKey: ['creator-products'] }); };
  async function run(action: () => Promise<void>) { setBusy(true); try { await action(); refresh(); } catch (error) { fail(error); } finally { setBusy(false); } }
  const editCampaign = (c?: Campaign) => {
    setEditing(c || null);
    setForm(c ? { name: c.name, brand: c.brand, commission: String(c.commission_pct), starts: day(c.starts_at), ends: day(c.ends_at), sites: c.site_ids, notes: c.notes } : blankForm());
    setCampaignOpen(true);
  };
  const saveCampaign = () => run(async () => {
    const rate = Number(form.commission);
    if (!form.name.trim() || !form.ends || !form.commission || !Number.isFinite(rate) || rate < 0 || rate > 100 || form.ends < form.starts) throw new Error('Enter a campaign name, valid dates and a commission from 0 to 100%.');
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) throw new Error('Sign in required');
    const payload = { user_id: auth.user.id, name: form.name.trim(), brand: form.brand.trim(), commission_pct: rate, starts_at: new Date(`${form.starts}T00:00:00Z`).toISOString(), ends_at: endTime(form.ends), site_ids: form.sites, notes: form.notes, updated_at: new Date().toISOString() };
    const query = editing ? supabase.from('creator_campaigns').update(payload).eq('id', editing.id) : supabase.from('creator_campaigns').insert(payload);
    const { data, error } = await query.select().single();
    if (error) throw error; setSelected(data.id); setCampaignOpen(false);
  });
  const mutateCampaign = (c: Campaign, remove = false) => run(async () => {
    if (remove && !window.confirm(`Delete ${c.name} and its products?`)) return;
    const { error } = remove ? await supabase.from('creator_campaigns').delete().eq('id', c.id) : await supabase.from('creator_campaigns').update({ archived: !c.archived }).eq('id', c.id);
    if (error) throw error; if (remove && selected === c.id) setSelected('');
  });
  async function fetchPreview() {
    if (!campaign) return;
    setBusy(true); setPreview([]);
    try {
      const imports = csv || lines.split(/\r?\n/).map((input) => input.trim()).filter(Boolean).map((input) => ({ input, commission: '', end_date: '', campaign: '', keywords: '', audience: '' }));
      if (!imports.length || imports.length > 200) throw new Error('Paste 1–200 links or ASINs at a time.');
      const seen = new Set(products.map((p) => p.asin));
      const output: Preview[] = [];
      for (let offset = 0; offset < imports.length; offset += 10) {
        setProgress(`${Math.min(offset + 10, imports.length)} / ${imports.length}`);
        const part = imports.slice(offset, offset + 10);
        const { data, error } = await supabase.functions.invoke('creator-resolve', { body: { lines: part.map((r) => r.input) } });
        if (error || data?.error) throw new Error(data?.error || error?.message || 'Amazon lookup failed');
        for (let i = 0; i < part.length; i++) {
          const row = data.rows[i]; const source = part[i];
          const commission = source.commission || defaults.commission;
          const ends = source.end_date || defaults.end_date;
          let status = row.status;
          if (row.asin && seen.has(row.asin)) status = 'Duplicate';
          if (row.asin) seen.add(row.asin);
          if (source.campaign && source.campaign.toLowerCase() !== campaign.name.toLowerCase()) status = 'Wrong campaign';
          if (commission && (!Number.isFinite(Number(commission)) || Number(commission) < 0 || Number(commission) > 100)) status = 'Invalid commission';
          if (ends && (!/^\d{4}-\d{2}-\d{2}$/.test(ends) || !Number.isFinite(Date.parse(ends)))) status = 'Invalid date';
          else if (Date.parse(ends ? `${ends}T23:59:59.999Z` : campaign.ends_at) < Date.now()) status = 'Expired';
          output.push({ ...source, ...row, commission, end_date: ends, keywords: source.keywords || defaults.keywords, audience: source.audience || defaults.audience, status });
        }
        setPreview([...output]);
      }
    } catch (error) { fail(error); } finally { setBusy(false); setProgress(''); }
  }
  const saveProducts = () => run(async () => {
    if (!campaign) return;
    const ready = preview.filter((p) => p.status === 'Ready' && p.asin && p.product);
    if (!ready.length) throw new Error('No ready products to save');
    for (const row of ready) {
      const rate = row.commission ? Number(row.commission) : null;
      if (rate !== null && (!Number.isFinite(rate) || rate < 0 || rate > 100)) throw new Error('Commission must be from 0 to 100%.');
      if (row.end_date && (!/^\d{4}-\d{2}-\d{2}$/.test(row.end_date) || !Number.isFinite(Date.parse(row.end_date)))) throw new Error('Use a valid product end date');
    }
    const { error } = await supabase.from('creator_campaign_products').upsert(ready.flatMap((row) => {
      if (!row.asin || !row.product) return [];
      return [{ campaign_id: campaign.id, asin: row.asin, commission_pct: row.commission ? Number(row.commission) : null, ends_at: row.end_date ? endTime(row.end_date) : null,
        audience_tags: tags(row.audience), keywords: tags(row.keywords), title: row.product.title, image_url: row.product.imageUrl, price: row.product.price,
        category: row.product.productGroup || '', features: row.product.features || [], affiliate_url: row.url || row.product.detailPageUrl, last_fetched_at: new Date().toISOString() }];
    }), { onConflict: 'campaign_id,asin', ignoreDuplicates: true });
    if (error) throw error;
    await autoTag(campaign.id, false); setImportOpen(false); setPreview([]); setLines(''); setCsv(null);
    toast({ title: `${ready.length} campaign products saved` });
  });
  const autoTag = async (campaignId: string, notify = true) => {
    const { data, error } = await supabase.from('creator_campaign_products').select('id').eq('campaign_id', campaignId).neq('tags_source', 'manual').or('audience_tags.eq.{},keywords.eq.{}');
    if (error) throw error;
    const ids = (data || []).map((r) => r.id);
    for (let i = 0; i < ids.length; i += 25) { const { error: e } = await supabase.functions.invoke('creator-autotag', { body: { ids: ids.slice(i, i + 25) } }); if (e) throw e; }
    if (notify) toast({ title: ids.length ? `${ids.length} products auto-tagged` : 'All products already tagged' });
  };
  const updateProduct = (p: Product, update: Partial<Product>) => run(async () => { const { error } = await supabase.from('creator_campaign_products').update(update).eq('id', p.id); if (error) throw error; });

  return <div className="max-w-7xl mx-auto space-y-6">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold flex items-center gap-3"><Handshake className="h-7 w-7 text-primary" />Creator Connections</h1>
      <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => setTrafficOpen(true)}><Upload className="h-4 w-4 mr-2" />Top-performing posts</Button><Button variant="outline" size="icon" title="Refresh campaigns" aria-label="Refresh campaigns" onClick={refresh}><RefreshCw className="h-4 w-4" /></Button><Button onClick={() => editCampaign()}><Plus className="h-4 w-4 mr-2" />Add campaign</Button></div>
    </header>
    {(campaignsQuery.error || productsQuery.error) && <p role="alert" className="text-destructive">Could not load campaigns. Refresh to retry.</p>}
    <div className="grid lg:grid-cols-[300px_minmax(0,1fr)] gap-6">
      <aside className="space-y-2">
        {campaignsQuery.isLoading ? <Loader2 className="animate-spin" /> : !campaigns.length ? <p className="text-muted-foreground py-6">No accepted campaigns yet.</p> : campaigns.map((c) => <div key={c.id} className={`border rounded-lg p-3 ${selected === c.id ? 'border-primary bg-secondary' : 'border-border'} ${['Expired', 'Archived'].includes(statusOf(c)) ? 'opacity-60' : ''}`}>
          <Button variant="ghost" className="w-full h-auto p-0 justify-start whitespace-normal text-left" onClick={() => setSelected(c.id)}><span className="min-w-0"><span className="block font-semibold break-words">{c.name}</span><span className="block text-xs text-muted-foreground mt-1">{c.brand} · {c.commission_pct}% · Ends {day(c.ends_at)}</span></span></Button>
          <div className="flex flex-wrap items-center gap-2 mt-3"><Badge variant="secondary">{statusOf(c)}</Badge><span className="text-xs text-muted-foreground">{c.site_ids.length ? `${c.site_ids.length} sites` : 'All sites'}</span></div>
          <div className="flex gap-1 mt-2"><Button variant="ghost" size="icon" title="Edit campaign" aria-label={`Edit ${c.name}`} onClick={() => editCampaign(c)}><Pencil className="h-4 w-4" /></Button><Button variant="ghost" size="icon" title={c.archived ? 'Unarchive' : 'Archive'} aria-label={`Archive ${c.name}`} onClick={() => mutateCampaign(c)}><Archive className="h-4 w-4" /></Button><Button variant="ghost" size="icon" title="Delete campaign" aria-label={`Delete ${c.name}`} onClick={() => mutateCampaign(c, true)}><Trash2 className="h-4 w-4" /></Button></div>
        </div>)}
      </aside>
      <section className="min-w-0">
        {campaign ? <><div className="flex flex-wrap justify-between gap-3 border-b border-border pb-4"><div><h2 className="text-xl font-semibold">{campaign.name}</h2><p className="text-sm text-muted-foreground mt-1">{products.length} products · {campaign.commission_pct}% campaign commission</p>{campaign.notes && <p className="text-sm mt-2 whitespace-pre-wrap">{campaign.notes}</p>}</div><div className="flex gap-2"><Button variant="outline" disabled={busy} onClick={() => run(() => autoTag(campaign.id))}><Sparkles className="h-4 w-4 mr-2" />Auto-tag products</Button><Button onClick={() => { setPreview([]); setDefaults({ commission: '', end_date: '', keywords: '', audience: '' }); setImportOpen(true); }}><Upload className="h-4 w-4 mr-2" />Add products</Button></div></div>
        {productsQuery.isLoading ? <Loader2 className="animate-spin mt-6" /> : !products.length ? <p className="text-muted-foreground py-8">No products in this campaign.</p> : <div className="divide-y divide-border">{products.map((p) => <article key={p.id} className="flex gap-4 py-5">
          {p.image_url && <img src={p.image_url} alt={p.title} className="w-20 h-20 object-contain shrink-0" />}
          <div className="min-w-0 flex-1"><h3 className="font-medium break-words">{p.title || p.asin}</h3><p className="text-xs text-muted-foreground mt-1">{p.asin} · {p.category} · {p.price}</p><p className="text-sm mt-2">{p.commission_pct ?? campaign.commission_pct}% commission · Ends {day(p.ends_at || campaign.ends_at)}</p><p className="text-xs text-muted-foreground mt-1">{p.audience_tags.join(', ')}{p.keywords.length ? ` · ${p.keywords.join(', ')}` : ''}</p><p className="text-xs text-muted-foreground mt-2">{p.use_count} post appearances{p.last_used_at ? ` · Last used ${day(p.last_used_at)}` : ''}</p>
          <Button variant="link" className="px-0 h-auto mt-2" aria-label={`View posts for ${p.asin}`} onClick={() => setAppearanceProduct(p)}><History className="h-4 w-4 mr-2" />View posts</Button>
          <div className="flex items-center gap-2 mt-2"><Switch aria-label={`Enable ${p.asin}`} checked={p.active} disabled={busy} onCheckedChange={(active) => updateProduct(p, { active })} /><Button variant="ghost" size="icon" title="Edit product" aria-label={`Edit ${p.asin}`} onClick={() => { setProductEdit(p); setProductForm({ commission: p.commission_pct === null ? '' : String(p.commission_pct), audience: p.audience_tags.join(', '), keywords: p.keywords.join(', '), ends: p.ends_at ? day(p.ends_at) : '' }); }}><Pencil className="h-4 w-4" /></Button><Button variant="ghost" size="icon" title="Open Amazon" asChild><a href={p.affiliate_url || `https://www.amazon.com/dp/${p.asin}`} target="_blank" rel="noopener noreferrer" aria-label={`Open ${p.asin} on Amazon`}><ExternalLink className="h-4 w-4" /></a></Button><Button variant="ghost" size="icon" title="Delete product" aria-label={`Delete ${p.asin}`} onClick={() => run(async () => { if (!window.confirm(`Delete ${p.asin}?`)) return; const { error } = await supabase.from('creator_campaign_products').delete().eq('id', p.id); if (error) throw error; })}><Trash2 className="h-4 w-4" /></Button></div></div>
        </article>)}</div>}</> : <p className="text-muted-foreground py-8">Select a campaign.</p>}
      </section>
    </div>
    {trafficOpen && <CreatorTrafficInsertions onClose={() => setTrafficOpen(false)} />}
    {appearanceProduct && <CreatorPostAppearances key={appearanceProduct.id} productId={appearanceProduct.id} asin={appearanceProduct.asin} onClose={() => setAppearanceProduct(null)} />}
    <Dialog open={campaignOpen} onOpenChange={setCampaignOpen}><DialogContent className="max-h-[90vh] overflow-y-auto"><DialogHeader><DialogTitle>{editing ? 'Edit campaign' : 'Add accepted campaign'}</DialogTitle></DialogHeader><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void saveCampaign(); }}>
      <div><Label htmlFor="campaign-name">Campaign name</Label><Input id="campaign-name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
      <div><Label htmlFor="campaign-brand">Brand</Label><Input id="campaign-brand" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} /></div>
      <div><Label htmlFor="campaign-commission">Commission (%)</Label><Input id="campaign-commission" type="number" min="0" max="100" step="0.01" required value={form.commission} onChange={(e) => setForm({ ...form, commission: e.target.value })} /></div>
      <div className="grid grid-cols-2 gap-3"><div><Label htmlFor="campaign-start">Start date (UTC)</Label><Input id="campaign-start" type="date" required value={form.starts} onChange={(e) => setForm({ ...form, starts: e.target.value })} /></div><div><Label htmlFor="campaign-end">End date (UTC)</Label><Input id="campaign-end" type="date" required value={form.ends} onChange={(e) => setForm({ ...form, ends: e.target.value })} /></div></div>
      <fieldset className="space-y-2"><legend className="text-sm font-medium mb-2">Websites</legend><Label className="flex items-center gap-2"><Checkbox checked={!form.sites.length} onCheckedChange={() => setForm({ ...form, sites: [] })} />All sites</Label>{sites.map((s) => <Label key={s.id} className="flex items-center gap-2"><Checkbox checked={form.sites.includes(s.id)} onCheckedChange={(checked) => setForm({ ...form, sites: checked ? [...form.sites, s.id] : form.sites.filter((id) => id !== s.id) })} />{s.name}</Label>)}</fieldset>
      <div><Label htmlFor="campaign-notes">Notes</Label><Textarea id="campaign-notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div><Button type="submit" disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin mr-2" />}Save campaign</Button>
    </form></DialogContent></Dialog>
    <Dialog open={importOpen} onOpenChange={(open) => { if (!busy) setImportOpen(open); }}><DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto"><DialogHeader><DialogTitle>Add products · {campaign?.name}</DialogTitle></DialogHeader>
      <Label htmlFor="campaign-links">Amazon links or ASINs (one per line)</Label><Textarea id="campaign-links" className="min-h-32" placeholder={'https://www.amazon.com/dp/B08N5WRWNW\nhttps://amzn.to/...'} value={lines} disabled={busy} onChange={(e) => { setLines(e.target.value); setCsv(null); setPreview([]); }} />
      <Label htmlFor="campaign-csv">Or upload CSV</Label><Input id="campaign-csv" type="file" accept=".csv,text/csv" disabled={busy} onChange={async (e) => { const file = e.target.files?.[0]; if (!file) return; try { setCsv(parseCreatorCsv(await file.text())); setPreview([]); } catch (error) { fail(error); } }} />{csv && <p className="text-sm">{csv.length} CSV rows loaded</p>}
      <div className="grid sm:grid-cols-2 gap-3">{(['commission', 'end_date', 'audience', 'keywords'] as const).map((key) => <div key={key}><Label htmlFor={`import-${key}`}>{({ commission: 'Commission (%) — optional', end_date: 'Product end date (UTC) — optional', audience: 'Audiences (comma separated)', keywords: 'Topic keywords (comma separated)' })[key]}</Label><Input id={`import-${key}`} type={key === 'end_date' ? 'date' : key === 'commission' ? 'number' : 'text'} min={key === 'commission' ? 0 : undefined} max={key === 'commission' ? 100 : undefined} step={key === 'commission' ? '0.01' : undefined} value={defaults[key]} onChange={(e) => setDefaults({ ...defaults, [key]: e.target.value })} /></div>)}</div>
      <Button onClick={fetchPreview} disabled={busy}>{busy && <Loader2 className="animate-spin h-4 w-4 mr-2" />}Fetch product details {progress}</Button>
      {!!preview.length && <><div className="divide-y divide-border">{preview.map((row, i) => <div key={i} className="py-3 flex gap-3">{row.product?.imageUrl && <img src={row.product.imageUrl} alt="" className="w-14 h-14 object-contain shrink-0" />}<div className="flex-1 min-w-0"><p className="text-sm font-medium break-words">{row.product?.title || row.input}</p><p className="text-xs text-muted-foreground break-words">{row.asin} · {row.product?.price} · {row.product?.productGroup} {row.error}</p><Badge variant={row.status === 'Ready' ? 'secondary' : 'outline'} className="mt-1">{row.status}</Badge>{row.status === 'Ready' && <div className="grid sm:grid-cols-3 gap-2 mt-2"><Input aria-label={`Commission for row ${i + 1}`} placeholder="Campaign rate" type="number" min="0" max="100" step="0.01" value={row.commission} onChange={(e) => setPreview((prev) => prev.map((p, j) => j === i ? { ...p, commission: e.target.value } : p))} /><Input aria-label={`Audiences for row ${i + 1}`} placeholder="Audiences" value={row.audience} onChange={(e) => setPreview((prev) => prev.map((p, j) => j === i ? { ...p, audience: e.target.value } : p))} /><Input aria-label={`Keywords for row ${i + 1}`} placeholder="Topic keywords" value={row.keywords} onChange={(e) => setPreview((prev) => prev.map((p, j) => j === i ? { ...p, keywords: e.target.value } : p))} /></div>}</div></div>)}</div><Button disabled={busy || !preview.some((r) => r.status === 'Ready')} onClick={saveProducts}>Save {preview.filter((r) => r.status === 'Ready').length} ready products</Button></>}
    </DialogContent></Dialog>
    <Dialog open={!!productEdit} onOpenChange={(open) => { if (!open) setProductEdit(null); }}><DialogContent><DialogHeader><DialogTitle>Edit {productEdit?.asin}</DialogTitle></DialogHeader><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void run(async () => { if (!productEdit) return; const rate = productForm.commission ? Number(productForm.commission) : null; if (rate !== null && (!Number.isFinite(rate) || rate < 0 || rate > 100)) throw new Error('Commission must be 0–100%.'); const { error } = await supabase.from('creator_campaign_products').update({ commission_pct: rate, audience_tags: tags(productForm.audience), keywords: tags(productForm.keywords), tags_source: 'manual', tagged_at: new Date().toISOString(), ends_at: productForm.ends ? endTime(productForm.ends) : null }).eq('id', productEdit.id); if (error) throw error; setProductEdit(null); }); }}>
      {(['commission', 'ends', 'audience', 'keywords'] as const).map((key) => <div key={key}><Label htmlFor={`product-${key}`}>{({ commission: 'Commission (%) — blank uses campaign rate', ends: 'End date (UTC) — blank uses campaign end', audience: 'Audiences (comma separated)', keywords: 'Topic keywords (comma separated)' })[key]}</Label><Input id={`product-${key}`} type={key === 'ends' ? 'date' : key === 'commission' ? 'number' : 'text'} min={key === 'commission' ? 0 : undefined} max={key === 'commission' ? 100 : undefined} step={key === 'commission' ? '0.01' : undefined} value={productForm[key]} onChange={(e) => setProductForm({ ...productForm, [key]: e.target.value })} /></div>)}<Button type="submit" disabled={busy}>Save product</Button>
    </form></DialogContent></Dialog>
  </div>;
}