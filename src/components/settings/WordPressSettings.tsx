import { useState } from 'react';
import { Globe, Link2, Unlink, CheckCircle2, AlertCircle, ExternalLink, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { useAppStore } from '@/stores/appStore';
import { useToast } from '@/hooks/use-toast';
import type { WordPressSite } from '@/types';

export function WordPressSettings() {
  const { wordpressConfig, addWordPressSite, updateWordPressSite, removeWordPressSite, setDefaultSite } = useAppStore();
  const { toast } = useToast();
  
  const [siteName, setSiteName] = useState('');
  const [siteUrl, setSiteUrl] = useState('');
  const [username, setUsername] = useState('');
  const [appPassword, setAppPassword] = useState('');
  const [isTesting, setIsTesting] = useState(false);

  const handleAddSite = async () => {
    if (!siteName || !siteUrl || !username || !appPassword) {
      toast({
        title: 'Missing credentials',
        description: 'Please fill in all fields.',
        variant: 'destructive',
      });
      return;
    }

    setIsTesting(true);

    // Simulate connection test
    setTimeout(() => {
      const newSite: WordPressSite = {
        id: crypto.randomUUID(),
        name: siteName,
        siteUrl,
        username,
        applicationPassword: appPassword,
        isConnected: true,
      };
      
      addWordPressSite(newSite);
      setIsTesting(false);
      
      // Reset form
      setSiteName('');
      setSiteUrl('');
      setUsername('');
      setAppPassword('');
      
      toast({
        title: 'Site added!',
        description: `${siteName} has been connected successfully.`,
      });
    }, 1500);
  };

  const handleRemoveSite = (site: WordPressSite) => {
    removeWordPressSite(site.id);
    toast({
      title: 'Site removed',
      description: `${site.name} has been disconnected.`,
    });
  };

  return (
    <div className="space-y-6 max-w-2xl">
      {/* Connected Sites */}
      {wordpressConfig.sites.length > 0 && (
        <Card className="animate-fade-in">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-success" />
              Connected Sites
            </CardTitle>
            <CardDescription>Manage your WordPress sites</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {wordpressConfig.sites.map((site) => (
              <div
                key={site.id}
                className={`flex items-center justify-between p-4 rounded-lg border ${
                  wordpressConfig.defaultSiteId === site.id
                    ? 'border-primary bg-primary/5'
                    : 'border-border'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg bg-success/20 flex items-center justify-center">
                    <Globe className="w-5 h-5 text-success" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{site.name}</span>
                      {wordpressConfig.defaultSiteId === site.id && (
                        <Badge variant="secondary" className="text-xs">Default</Badge>
                      )}
                    </div>
                    <p className="text-sm text-muted-foreground">{site.siteUrl}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {wordpressConfig.defaultSiteId !== site.id && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setDefaultSite(site.id)}
                    >
                      Set Default
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => handleRemoveSite(site)}
                  >
                    <Trash2 className="w-4 h-4 text-destructive" />
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Add New Site Form */}
      <Card className="animate-fade-in" style={{ animationDelay: '100ms' }}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Plus className="w-5 h-5" />
            Add WordPress Site
          </CardTitle>
          <CardDescription>
            Connect a new WordPress site using application password
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-2">
            <Label htmlFor="siteName">Site Name</Label>
            <Input
              id="siteName"
              placeholder="My Blog"
              value={siteName}
              onChange={(e) => setSiteName(e.target.value)}
              className="bg-input"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="siteUrl">Site URL</Label>
            <Input
              id="siteUrl"
              placeholder="https://yoursite.com"
              value={siteUrl}
              onChange={(e) => setSiteUrl(e.target.value)}
              className="bg-input"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="username">Username</Label>
            <Input
              id="username"
              placeholder="admin"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="bg-input"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="appPassword">Application Password</Label>
              <a
                href="https://make.wordpress.org/core/2020/11/05/application-passwords-integration-guide/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-primary hover:underline flex items-center gap-1"
              >
                How to create
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            <Input
              id="appPassword"
              type="password"
              placeholder="xxxx xxxx xxxx xxxx xxxx xxxx"
              value={appPassword}
              onChange={(e) => setAppPassword(e.target.value)}
              className="bg-input"
            />
            <p className="text-xs text-muted-foreground">
              Generate an application password from WordPress admin: Users → Profile → Application Passwords
            </p>
          </div>

          <Button
            variant="gradient"
            size="lg"
            className="w-full"
            onClick={handleAddSite}
            disabled={isTesting}
          >
            {isTesting ? (
              <>
                <Link2 className="w-5 h-5 animate-pulse" />
                Testing Connection...
              </>
            ) : (
              <>
                <Link2 className="w-5 h-5" />
                Add Site
              </>
            )}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}