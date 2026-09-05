import {
  LayoutDashboard,
  FileText,
  PenSquare,
  Copy,
  Tags,
  LayoutTemplate,
  History,
  Settings,
  Zap,
  Bell,
  LogOut,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useAppStore } from '@/stores/appStore';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';

const navItems = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'all-posts', label: 'All Posts', icon: FileText },
  { id: 'new-post', label: 'New Post', icon: PenSquare },
  { id: 'bulk-create', label: 'Bulk Create', icon: Copy },
  { id: 'topics', label: 'Topics', icon: Tags },
  { id: 'templates', label: 'Templates', icon: LayoutTemplate },
  { id: 'history', label: 'History', icon: History },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function TopNav() {
  const { activeTab, setActiveTab, postCounts, wordpressConfig } = useAppStore();
  const { signOut, user } = useAuth();
  const { toast } = useToast();

  const pendingCount = postCounts.scheduled + postCounts.ready;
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
    <header className="h-14 shrink-0 border-b border-border bg-background/80 backdrop-blur-sm flex items-center gap-4 px-4">
      {/* Brand */}
      <div className="flex items-center gap-2 shrink-0">
        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-primary to-accent flex items-center justify-center">
          <Zap className="w-4 h-4 text-primary-foreground" />
        </div>
        <span className="font-semibold text-sm hidden md:block">WP Publisher</span>
      </div>

      {/* Icon nav */}
      <TooltipProvider delayDuration={200}>
        <nav className="flex items-center gap-1 overflow-x-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            const showBadge = item.id === 'all-posts' && pendingCount > 0;

            return (
              <Tooltip key={item.id}>
                <TooltipTrigger asChild>
                  <button
                    onClick={() => setActiveTab(item.id)}
                    aria-label={item.label}
                    className={cn(
                      'relative h-9 w-9 shrink-0 rounded-lg flex items-center justify-center transition-colors',
                      isActive
                        ? 'bg-secondary text-primary'
                        : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
                    )}
                  >
                    <Icon className="w-4 h-4" />
                    {showBadge && (
                      <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-primary text-primary-foreground text-[10px] leading-4 text-center">
                        {pendingCount}
                      </span>
                    )}
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom">{item.label}</TooltipContent>
              </Tooltip>
            );
          })}
        </nav>
      </TooltipProvider>

      {/* Right side */}
      <div className="ml-auto flex items-center gap-2 shrink-0">
        <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-full bg-secondary text-sm">
          <span
            className={`w-2 h-2 rounded-full ${sitesCount > 0 ? 'bg-success' : 'bg-muted-foreground'}`}
          />
          <span className="text-muted-foreground">
            {sitesCount > 0 ? `${sitesCount} site(s)` : 'No sites'}
          </span>
        </div>

        {user?.email && (
          <span className="text-sm text-muted-foreground hidden lg:block">{user.email}</span>
        )}

        <Button variant="ghost" size="icon" className="h-9 w-9">
          <Bell className="w-4 h-4" />
        </Button>

        <Button variant="ghost" size="icon" className="h-9 w-9" onClick={handleLogout} title="Logout">
          <LogOut className="w-4 h-4" />
        </Button>
      </div>
    </header>
  );
}
