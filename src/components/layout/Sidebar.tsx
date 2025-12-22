import { 
  LayoutDashboard,
  FileText,
  PenSquare,
  Copy,
  Tags,
  LayoutTemplate,
  History,
  Settings,
  Zap
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/stores/appStore';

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

export function Sidebar() {
  const { activeTab, setActiveTab, posts } = useAppStore();
  
  const scheduledCount = posts.filter(p => p.status === 'scheduled').length;
  const readyCount = posts.filter(p => p.status === 'ready').length;

  return (
    <aside className="w-64 h-screen bg-sidebar border-r border-sidebar-border flex flex-col">
      {/* Logo */}
      <div className="p-6 border-b border-sidebar-border">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-primary to-accent flex items-center justify-center shadow-glow">
            <Zap className="w-5 h-5 text-primary-foreground" />
          </div>
          <div>
            <h1 className="font-semibold text-lg text-sidebar-foreground">WP Publisher</h1>
            <p className="text-xs text-muted-foreground">AI Content Engine</p>
          </div>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          const showBadge = item.id === 'all-posts' && (scheduledCount + readyCount) > 0;
          
          return (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={cn(
                "w-full flex items-center gap-3 px-4 py-3 rounded-lg text-sm font-medium transition-all duration-200",
                isActive 
                  ? "bg-sidebar-accent text-sidebar-primary shadow-glow" 
                  : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
              )}
            >
              <Icon className={cn("w-5 h-5", isActive && "text-primary")} />
              <span>{item.label}</span>
              {showBadge && (
                <span className="ml-auto bg-primary/20 text-primary text-xs px-2 py-0.5 rounded-full">
                  {scheduledCount + readyCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Stats Footer */}
      <div className="p-4 border-t border-sidebar-border">
        <div className="bg-sidebar-accent rounded-lg p-4">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs text-muted-foreground">Total Posts</span>
            <LayoutDashboard className="w-4 h-4 text-muted-foreground" />
          </div>
          <div className="text-2xl font-bold text-sidebar-foreground">{posts.length}</div>
          <div className="flex gap-3 mt-2 text-xs">
            <span className="text-success">{posts.filter(p => p.status === 'published').length} published</span>
            <span className="text-warning">{scheduledCount} scheduled</span>
          </div>
        </div>
      </div>
    </aside>
  );
}
