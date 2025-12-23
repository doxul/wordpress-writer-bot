import { Bell, LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAppStore } from '@/stores/appStore';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';

const tabTitles: Record<string, { title: string; subtitle: string }> = {
  'dashboard': { title: 'Dashboard', subtitle: 'Overview and statistics' },
  'all-posts': { title: 'All Posts', subtitle: 'View and manage all your posts' },
  'new-post': { title: 'New Post', subtitle: 'Create a new AI-powered post' },
  'bulk-create': { title: 'Bulk Create', subtitle: 'Generate multiple posts at once' },
  'topics': { title: 'Topics', subtitle: 'Manage your content topics' },
  'templates': { title: 'Templates', subtitle: 'Content templates and formats' },
  'history': { title: 'History', subtitle: 'View publishing history' },
  'settings': { title: 'Settings', subtitle: 'Configure AI and WordPress' },
};

export function Header() {
  const { activeTab, wordpressConfig } = useAppStore();
  const { signOut, user } = useAuth();
  const { toast } = useToast();
  const { title, subtitle } = tabTitles[activeTab] || { title: 'Dashboard', subtitle: '' };
  const sitesCount = wordpressConfig?.sites?.length || 0;

  const handleLogout = async () => {
    const { error } = await signOut();
    if (error) {
      toast({
        title: 'Error',
        description: 'Failed to log out. Please try again.',
        variant: 'destructive',
      });
    }
  };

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
            className={`w-2 h-2 rounded-full ${
              sitesCount > 0 ? "bg-success" : "bg-muted-foreground"
            }`}
          />
          <span className="text-muted-foreground">
            {sitesCount > 0 ? `${sitesCount} site(s)` : 'No sites'}
          </span>
        </div>

        {/* User email */}
        {user?.email && (
          <span className="text-sm text-muted-foreground hidden sm:block">
            {user.email}
          </span>
        )}

        {/* Notifications */}
        <Button variant="ghost" size="icon">
          <Bell className="w-5 h-5" />
        </Button>

        {/* Logout */}
        <Button variant="ghost" size="icon" onClick={handleLogout} title="Logout">
          <LogOut className="w-5 h-5" />
        </Button>
      </div>
    </header>
  );
}
