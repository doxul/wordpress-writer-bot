import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Globe } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAppStore } from '@/stores/appStore';
import { Button } from '@/components/ui/button';

export default function CreatorWebsites() {
  const sites = useAppStore(s => s.wordpressConfig?.sites || []);
  const counts = useQuery({ queryKey: ['creator-insertion-site-counts'], queryFn: async () => {
    const map = new Map<string, number>();
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from('creator_post_insertions').select('site_id').order('id').range(from, from + 999);
      if (error) throw error;
      (data || []).forEach(r => map.set(r.site_id, (map.get(r.site_id) || 0) + 1));
      if ((data || []).length < 1000) return map;
    }
  } });
  return <main className="max-w-5xl mx-auto p-4 md:p-8 space-y-6">
    <Button variant="ghost" size="sm" asChild><Link to="/"><ArrowLeft className="h-4 w-4 mr-2" />Back to Creator Connections</Link></Button>
    <h1 className="text-2xl font-semibold">Websites · Featured picks</h1>
    <p className="text-sm text-muted-foreground">Choose a website to upload its top posts, add featured picks and see its history.</p>
    {!sites.length ? <p className="text-sm text-muted-foreground">No connected websites yet.</p> :
    <div className="flex flex-wrap gap-2">{sites.map(site => <Button key={site.id} variant="outline" size="sm" asChild><Link to={`/creator/websites/${site.id}`}><Globe className="h-4 w-4 mr-2" />{site.name} · {counts.data?.get(site.id) ?? 0}</Link></Button>)}</div>}
    {counts.error && <p role="alert" className="text-sm text-destructive">Could not load post counts.</p>}
  </main>;
}
