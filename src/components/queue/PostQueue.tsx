import { useState } from 'react';
import { Clock, Send, Trash2, Play, Pause, CheckCircle, XCircle, RefreshCw, Edit2, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useAppStore } from '@/stores/appStore';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import type { PostStatus } from '@/types';

const statusConfig: Record<PostStatus, { color: string; icon: React.ElementType; label: string }> = {
  draft: { color: 'bg-muted text-muted-foreground', icon: Edit2, label: 'Draft' },
  generating: { color: 'bg-warning/20 text-warning', icon: RefreshCw, label: 'Generating' },
  ready: { color: 'bg-success/20 text-success', icon: CheckCircle, label: 'Ready' },
  scheduled: { color: 'bg-info/20 text-info', icon: Clock, label: 'Scheduled' },
  published: { color: 'bg-primary/20 text-primary', icon: Send, label: 'Published' },
  failed: { color: 'bg-destructive/20 text-destructive', icon: XCircle, label: 'Failed' },
  error: { color: 'bg-destructive/20 text-destructive', icon: XCircle, label: 'Error' },
};

export function PostQueue() {
  const { posts, updatePost, removePost, wordpressConfig } = useAppStore();
  const { toast } = useToast();
  const [publishingPostId, setPublishingPostId] = useState<string | null>(null);

  const scheduledPosts = posts.filter(p => p.status === 'scheduled');
  const readyPosts = posts.filter(p => p.status === 'ready');
  const publishedPosts = posts.filter(p => p.status === 'published');

  const handlePublish = async (postId: string) => {
    if (!wordpressConfig?.sites?.length) {
      toast({
        title: 'WordPress not connected',
        description: 'Please connect your WordPress site first.',
        variant: 'destructive',
      });
      return;
    }

    // Get the post's associated site, fall back to default if not set
    const post = posts.find(p => p.id === postId);
    const siteId = post?.siteId || wordpressConfig.defaultSiteId || wordpressConfig.sites[0].id;
    setPublishingPostId(postId);

    try {
      const { data, error } = await supabase.functions.invoke('publish-post', {
        body: { postId, siteId }
      });

      if (error) {
        console.error('Publish error:', error);
        toast({
          title: 'Publishing failed',
          description: error.message || 'Failed to publish to WordPress.',
          variant: 'destructive',
        });
        return;
      }

      if (!data?.success) {
        toast({
          title: 'Publishing failed',
          description: data?.error || 'Failed to publish to WordPress.',
          variant: 'destructive',
        });
        return;
      }

      // Update local state
      await updatePost(postId, { status: 'published', publishedAt: new Date() });
      toast({ 
        title: 'Published!', 
        description: data.wordpressUrl ? `Post is live at ${data.wordpressUrl}` : 'Post published to WordPress.' 
      });
    } catch (err) {
      console.error('Publish error:', err);
      toast({
        title: 'Publishing failed',
        description: 'An unexpected error occurred.',
        variant: 'destructive',
      });
    } finally {
      setPublishingPostId(null);
    }
  };

  const handleCancelSchedule = (postId: string) => {
    updatePost(postId, { status: 'ready', scheduledTime: undefined });
    toast({
      title: 'Schedule cancelled',
      description: 'Post moved to ready queue.',
    });
  };

  return (
    <div className="space-y-6">
      {/* Stats Overview */}
      <div className="grid grid-cols-4 gap-4">
        {[
          { label: 'Ready', count: readyPosts.length, color: 'text-success' },
          { label: 'Scheduled', count: scheduledPosts.length, color: 'text-info' },
          { label: 'Published', count: publishedPosts.length, color: 'text-primary' },
          { label: 'Total', count: posts.length, color: 'text-foreground' },
        ].map((stat) => (
          <Card key={stat.label} className="animate-fade-in">
            <CardContent className="pt-6">
              <div className={`text-3xl font-bold ${stat.color}`}>{stat.count}</div>
              <p className="text-sm text-muted-foreground">{stat.label}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Ready Queue */}
        <Card variant="glow" className="animate-fade-in" style={{ animationDelay: '100ms' }}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CheckCircle className="w-5 h-5 text-success" />
              Ready to Publish
            </CardTitle>
            <CardDescription>Posts waiting for your approval</CardDescription>
          </CardHeader>
          <CardContent>
            <ScrollArea className="h-[400px] pr-4">
              {readyPosts.length === 0 ? (
                <div className="text-center py-12 text-muted-foreground">
                  No posts ready for publishing
                </div>
              ) : (
                <div className="space-y-3">
                  {readyPosts.map((post) => (
                    <div
                      key={post.id}
                      className="p-4 rounded-lg border border-border bg-secondary/30 hover:bg-secondary/50 transition-colors"
                    >
                      <h4 className="font-medium truncate">{post.title}</h4>
                      <div className="flex items-center gap-2 mt-2 text-xs text-muted-foreground">
                        <span className="capitalize">{post.aiProvider}</span>
                        <span>•</span>
                        <span>{post.aiModel}</span>
                      </div>
                      <div className="flex gap-2 mt-3">
                        <Button
                          size="sm"
                          onClick={() => handlePublish(post.id)}
                          className="flex-1"
                          disabled={publishingPostId === post.id}
                        >
                          {publishingPostId === post.id ? (
                            <Loader2 className="w-4 h-4 mr-1 animate-spin" />
                          ) : (
                            <Send className="w-4 h-4 mr-1" />
                          )}
                          {publishingPostId === post.id ? 'Publishing...' : 'Publish'}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => removePost(post.id)}
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </ScrollArea>
          </CardContent>
        </Card>

        {/* Scheduled Queue */}
        <Card variant="glow" className="animate-fade-in" style={{ animationDelay: '200ms' }}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Clock className="w-5 h-5 text-info" />
              Scheduled
            </CardTitle>
            <CardDescription>Posts scheduled for automatic publishing</CardDescription>
          </CardHeader>
          <CardContent>
            <ScrollArea className="h-[400px] pr-4">
              {scheduledPosts.length === 0 ? (
                <div className="text-center py-12 text-muted-foreground">
                  No scheduled posts
                </div>
              ) : (
                <div className="space-y-3">
                  {scheduledPosts.map((post) => (
                    <div
                      key={post.id}
                      className="p-4 rounded-lg border border-primary/30 bg-primary/5 hover:bg-primary/10 transition-colors"
                    >
                      <h4 className="font-medium truncate">{post.title}</h4>
                      <div className="flex items-center gap-2 mt-2 text-xs text-muted-foreground">
                        <Clock className="w-3 h-3" />
                        <span>
                          {post.scheduledTime
                            ? new Date(post.scheduledTime).toLocaleString()
                            : 'Not scheduled'}
                        </span>
                      </div>
                      <div className="flex gap-2 mt-3">
                        <Button
                          size="sm"
                          variant="glow"
                          onClick={() => handlePublish(post.id)}
                          className="flex-1"
                        >
                          <Play className="w-4 h-4 mr-1" />
                          Publish Now
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleCancelSchedule(post.id)}
                        >
                          <Pause className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </ScrollArea>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
