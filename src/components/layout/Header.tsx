import { Bell, Search, User } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAppStore } from '@/stores/appStore';

const tabTitles: Record<string, { title: string; subtitle: string }> = {
  generate: { title: 'Generate Content', subtitle: 'Create AI-powered blog posts' },
  bulk: { title: 'Bulk Generation', subtitle: 'Create multiple posts at once' },
  queue: { title: 'Post Queue', subtitle: 'Manage scheduled and pending posts' },
  wordpress: { title: 'WordPress Settings', subtitle: 'Connect your WordPress site' },
  settings: { title: 'AI Settings', subtitle: 'Configure AI providers and models' },
};

export function Header() {
  const { activeTab, wordpressConfig } = useAppStore();
  const { title, subtitle } = tabTitles[activeTab] || { title: 'Dashboard', subtitle: '' };

  return (
    <header className="h-16 border-b border-border bg-background/50 backdrop-blur-sm flex items-center justify-between px-6">
      <div>
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{subtitle}</p>
      </div>

      <div className="flex items-center gap-4">
        {/* Connection Status */}
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-secondary text-sm">
          <span 
            className={cn(
              "w-2 h-2 rounded-full",
              wordpressConfig.isConnected ? "bg-success" : "bg-muted-foreground"
            )}
          />
          <span className="text-muted-foreground">
            {wordpressConfig.isConnected ? 'Connected' : 'Not connected'}
          </span>
        </div>

        {/* Notifications */}
        <Button variant="ghost" size="icon">
          <Bell className="w-5 h-5" />
        </Button>
      </div>
    </header>
  );
}

function cn(...classes: (string | boolean | undefined)[]) {
  return classes.filter(Boolean).join(' ');
}
