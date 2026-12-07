import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useAppStore } from '@/stores/appStore';
import { Button } from '@/components/ui/button';
import { CreatorTrafficInsertions } from '@/components/creator/CreatorTrafficInsertions';

export default function CreatorWebsite() {
  const { siteId } = useParams();
  const sites = useAppStore(s => s.wordpressConfig?.sites || []);
  const site = sites.find(s => s.id === siteId);
  return <main className="max-w-5xl mx-auto p-4 md:p-8 space-y-6">
    <Button variant="ghost" size="sm" asChild><Link to="/creator/websites"><ArrowLeft className="h-4 w-4 mr-2" />All websites</Link></Button>
    {!site ? <p className="text-sm text-muted-foreground">{sites.length ? 'Website not found.' : 'Loading website…'}</p> : <>
      <div><h1 className="text-2xl font-semibold">{site.name}</h1><p className="text-sm text-muted-foreground break-all">{site.siteUrl}</p></div>
      <CreatorTrafficInsertions key={site.id} siteId={site.id} />
    </>}
  </main>;
}
