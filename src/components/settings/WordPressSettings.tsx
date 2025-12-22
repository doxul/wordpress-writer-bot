import { useState } from 'react';
import { Globe, Link2, Unlink, CheckCircle2, AlertCircle, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAppStore } from '@/stores/appStore';
import { useToast } from '@/hooks/use-toast';

export function WordPressSettings() {
  const { wordpressConfig, setWordPressConfig } = useAppStore();
  const { toast } = useToast();
  
  const [siteUrl, setSiteUrl] = useState(wordpressConfig.siteUrl);
  const [username, setUsername] = useState(wordpressConfig.username);
  const [appPassword, setAppPassword] = useState(wordpressConfig.applicationPassword);
  const [isTesting, setIsTesting] = useState(false);

  const handleConnect = async () => {
    if (!siteUrl || !username || !appPassword) {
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
      setWordPressConfig({
        siteUrl,
        username,
        applicationPassword: appPassword,
        isConnected: true,
      });
      setIsTesting(false);
      toast({
        title: 'Connected!',
        description: 'Successfully connected to WordPress.',
      });
    }, 1500);
  };

  const handleDisconnect = () => {
    setWordPressConfig({
      siteUrl: '',
      username: '',
      applicationPassword: '',
      isConnected: false,
    });
    setSiteUrl('');
    setUsername('');
    setAppPassword('');
    toast({
      title: 'Disconnected',
      description: 'WordPress connection removed.',
    });
  };

  return (
    <div className="space-y-6 max-w-2xl">
      {/* Connection Status */}
      <Card variant={wordpressConfig.isConnected ? 'glow' : 'default'} className="animate-fade-in">
        <CardContent className="pt-6">
          <div className="flex items-center gap-4">
            <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${
              wordpressConfig.isConnected 
                ? 'bg-success/20 text-success' 
                : 'bg-muted text-muted-foreground'
            }`}>
              {wordpressConfig.isConnected ? (
                <CheckCircle2 className="w-6 h-6" />
              ) : (
                <AlertCircle className="w-6 h-6" />
              )}
            </div>
            <div className="flex-1">
              <h3 className="font-semibold">
                {wordpressConfig.isConnected ? 'Connected' : 'Not Connected'}
              </h3>
              <p className="text-sm text-muted-foreground">
                {wordpressConfig.isConnected 
                  ? wordpressConfig.siteUrl 
                  : 'Connect your WordPress site to publish posts'}
              </p>
            </div>
            {wordpressConfig.isConnected && (
              <Button variant="outline" onClick={handleDisconnect}>
                <Unlink className="w-4 h-4 mr-2" />
                Disconnect
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Connection Form */}
      <Card className="animate-fade-in" style={{ animationDelay: '100ms' }}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Globe className="w-5 h-5" />
            WordPress Credentials
          </CardTitle>
          <CardDescription>
            Enter your WordPress site details and application password
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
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
            onClick={handleConnect}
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
                Connect to WordPress
              </>
            )}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
