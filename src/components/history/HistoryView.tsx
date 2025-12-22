import { History as HistoryIcon, FileText, Send, Clock, CheckCircle, XCircle, RefreshCw } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useAppStore } from '@/stores/appStore';
import type { PostStatus } from '@/types';

const statusIcons: Record<PostStatus, React.ElementType> = {
  draft: FileText,
  generating: RefreshCw,
  ready: CheckCircle,
  scheduled: Clock,
  published: Send,
  failed: XCircle,
};

const statusColors: Record<PostStatus, string> = {
  draft: 'text-muted-foreground',
  generating: 'text-warning',
  ready: 'text-success',
  scheduled: 'text-info',
  published: 'text-primary',
  failed: 'text-destructive',
};

export function HistoryView() {
  const { posts } = useAppStore();

  // Sort by date, newest first
  const sortedPosts = [...posts].sort((a, b) => 
    new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  // Group by date
  const groupedByDate = sortedPosts.reduce((acc, post) => {
    const date = new Date(post.createdAt).toLocaleDateString();
    if (!acc[date]) acc[date] = [];
    acc[date].push(post);
    return acc;
  }, {} as Record<string, typeof posts>);

  return (
    <div className="space-y-6">
      <Card variant="glow" className="animate-fade-in">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <HistoryIcon className="w-5 h-5 text-primary" />
            Publishing History
          </CardTitle>
          <CardDescription>View all your content generation and publishing activity</CardDescription>
        </CardHeader>
        <CardContent>
          <ScrollArea className="h-[600px] pr-4">
            {Object.keys(groupedByDate).length === 0 ? (
              <div className="text-center py-12 text-muted-foreground">
                <HistoryIcon className="w-12 h-12 mx-auto mb-3 opacity-50" />
                <p>No history yet</p>
                <p className="text-sm">Your publishing activity will appear here</p>
              </div>
            ) : (
              <div className="space-y-6">
                {Object.entries(groupedByDate).map(([date, datePosts]) => (
                  <div key={date}>
                    <h3 className="text-sm font-medium text-muted-foreground mb-3 sticky top-0 bg-card py-2">
                      {date}
                    </h3>
                    <div className="space-y-3 relative">
                      {/* Timeline line */}
                      <div className="absolute left-4 top-0 bottom-0 w-px bg-border" />
                      
                      {datePosts.map((post) => {
                        const StatusIcon = statusIcons[post.status];
                        return (
                          <div key={post.id} className="flex gap-4 relative">
                            {/* Timeline dot */}
                            <div className={`w-8 h-8 rounded-full bg-card border-2 border-border flex items-center justify-center z-10 ${statusColors[post.status]}`}>
                              <StatusIcon className="w-4 h-4" />
                            </div>
                            
                            {/* Content */}
                            <div className="flex-1 p-4 rounded-lg border border-border bg-secondary/30 hover:bg-secondary/50 transition-colors">
                              <div className="flex items-start justify-between">
                                <div className="flex-1 min-w-0">
                                  <h4 className="font-medium truncate">{post.title}</h4>
                                  <div className="flex items-center gap-2 mt-2 text-xs text-muted-foreground">
                                    <Badge variant="secondary" className="capitalize">{post.status}</Badge>
                                    <span>•</span>
                                    <span className="capitalize">{post.aiProvider}</span>
                                    <span>•</span>
                                    <span>{post.aiModel}</span>
                                  </div>
                                </div>
                                <span className="text-xs text-muted-foreground">
                                  {new Date(post.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                </span>
                              </div>
                              {post.publishedAt && (
                                <p className="text-xs text-success mt-2">
                                  Published: {new Date(post.publishedAt).toLocaleString()}
                                </p>
                              )}
                              {post.scheduledTime && post.status === 'scheduled' && (
                                <p className="text-xs text-info mt-2">
                                  Scheduled: {new Date(post.scheduledTime).toLocaleString()}
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </ScrollArea>
        </CardContent>
      </Card>
    </div>
  );
}
