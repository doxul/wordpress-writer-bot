import { useState } from 'react';
import { FileText, Search, Filter, Trash2, Send, Eye, Edit2, Clock } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useAppStore } from '@/stores/appStore';
import { useToast } from '@/hooks/use-toast';
import type { PostStatus } from '@/types';

const statusColors: Record<PostStatus, string> = {
  draft: 'bg-muted text-muted-foreground',
  generating: 'bg-warning/20 text-warning',
  ready: 'bg-success/20 text-success',
  scheduled: 'bg-info/20 text-info',
  published: 'bg-primary/20 text-primary',
  failed: 'bg-destructive/20 text-destructive',
};

export function AllPosts() {
  const { posts, removePost, updatePost, wordpressConfig } = useAppStore();
  const { toast } = useToast();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedPost, setSelectedPost] = useState<string | null>(null);

  const filteredPosts = posts.filter(post => {
    const matchesSearch = post.title.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesStatus = statusFilter === 'all' || post.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const handlePublish = (postId: string) => {
    if (wordpressConfig.sites.length === 0) {
      toast({
        title: 'WordPress not connected',
        description: 'Please connect your WordPress site first.',
        variant: 'destructive',
      });
      return;
    }
    updatePost(postId, { status: 'published', publishedAt: new Date() });
    toast({ title: 'Published!', description: 'Post published to WordPress.' });
  };

  const handleDelete = (postId: string) => {
    removePost(postId);
    toast({ title: 'Deleted', description: 'Post has been removed.' });
  };

  const selected = posts.find(p => p.id === selectedPost);

  return (
    <div className="space-y-6">
      {/* Filters */}
      <div className="flex gap-4 items-center">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Search posts..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-10 bg-input"
          />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-40 bg-input">
            <Filter className="w-4 h-4 mr-2" />
            <SelectValue placeholder="Filter" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="draft">Draft</SelectItem>
            <SelectItem value="ready">Ready</SelectItem>
            <SelectItem value="scheduled">Scheduled</SelectItem>
            <SelectItem value="published">Published</SelectItem>
            <SelectItem value="failed">Failed</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Posts List */}
        <Card className="animate-fade-in">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileText className="w-5 h-5" />
              Posts ({filteredPosts.length})
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ScrollArea className="h-[500px] pr-4">
              {filteredPosts.length === 0 ? (
                <div className="text-center py-12 text-muted-foreground">
                  <FileText className="w-12 h-12 mx-auto mb-3 opacity-50" />
                  <p>No posts found</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredPosts.map((post) => (
                    <div
                      key={post.id}
                      onClick={() => setSelectedPost(post.id)}
                      className={`p-4 rounded-lg border cursor-pointer transition-all ${
                        selectedPost === post.id
                          ? 'border-primary bg-primary/5'
                          : 'border-border hover:border-muted-foreground/50 hover:bg-secondary/50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex-1 min-w-0">
                          <h4 className="font-medium truncate">{post.title}</h4>
                          <div className="flex items-center gap-2 mt-2 text-xs text-muted-foreground">
                            <Badge className={statusColors[post.status]}>{post.status}</Badge>
                            <span>•</span>
                            <span className="capitalize">{post.aiProvider}</span>
                            <span>•</span>
                            <span>{new Date(post.createdAt).toLocaleDateString()}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </ScrollArea>
          </CardContent>
        </Card>

        {/* Preview Panel */}
        <Card variant="glow" className="animate-fade-in" style={{ animationDelay: '100ms' }}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Eye className="w-5 h-5" />
              Preview
            </CardTitle>
          </CardHeader>
          <CardContent>
            {selected ? (
              <div className="space-y-4">
                <div className="flex gap-2">
                  {selected.status === 'ready' && (
                    <Button size="sm" onClick={() => handlePublish(selected.id)}>
                      <Send className="w-4 h-4 mr-1" />
                      Publish
                    </Button>
                  )}
                  <Button size="sm" variant="outline" onClick={() => handleDelete(selected.id)}>
                    <Trash2 className="w-4 h-4 mr-1" />
                    Delete
                  </Button>
                </div>
                <ScrollArea className="h-[400px] pr-4">
                  <article className="prose prose-invert prose-sm max-w-none">
                    <h1 className="text-xl font-bold mb-4">{selected.title}</h1>
                    <div className="whitespace-pre-wrap text-muted-foreground">
                      {selected.content || 'No content available'}
                    </div>
                  </article>
                </ScrollArea>
              </div>
            ) : (
              <div className="h-[450px] flex items-center justify-center text-muted-foreground">
                Select a post to preview
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
