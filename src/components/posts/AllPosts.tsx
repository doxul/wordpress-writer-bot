import { useState } from 'react';
import { FileText, Search, Filter, Trash2, Send, Eye, Clock, History, List, Maximize2, X, Copy, RefreshCw, CheckCircle, XCircle, Code, Loader2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAppStore } from '@/stores/appStore';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import type { PostStatus, GeneratedPost } from '@/types';

const statusColors: Record<PostStatus, string> = {
  draft: 'bg-muted text-muted-foreground',
  generating: 'bg-warning/20 text-warning',
  ready: 'bg-success/20 text-success',
  scheduled: 'bg-info/20 text-info',
  published: 'bg-primary/20 text-primary',
  failed: 'bg-destructive/20 text-destructive',
  error: 'bg-destructive/20 text-destructive',
};

const statusIcons: Record<PostStatus, React.ElementType> = {
  draft: FileText,
  generating: RefreshCw,
  ready: CheckCircle,
  scheduled: Clock,
  published: Send,
  failed: XCircle,
  error: XCircle,
};

const statusTextColors: Record<PostStatus, string> = {
  draft: 'text-muted-foreground',
  generating: 'text-warning',
  ready: 'text-success',
  scheduled: 'text-info',
  published: 'text-primary',
  failed: 'text-destructive',
  error: 'text-destructive',
};

export function AllPosts() {
  const { posts, removePost, updatePost, wordpressConfig } = useAppStore();
  const { toast } = useToast();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedPost, setSelectedPost] = useState<GeneratedPost | null>(null);
  const [viewMode, setViewMode] = useState<'list' | 'timeline'>('list');
  const [fullscreenPost, setFullscreenPost] = useState<GeneratedPost | null>(null);
  const [previewMode, setPreviewMode] = useState<'preview' | 'code'>('preview');

  const filteredPosts = posts.filter(post => {
    const matchesSearch = post.title.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesStatus = statusFilter === 'all' || post.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  // Sort by date, newest first
  const sortedPosts = [...filteredPosts].sort((a, b) => 
    new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  // Group by date for timeline view
  const groupedByDate = sortedPosts.reduce((acc, post) => {
    const date = new Date(post.createdAt).toLocaleDateString();
    if (!acc[date]) acc[date] = [];
    acc[date].push(post);
    return acc;
  }, {} as Record<string, GeneratedPost[]>);

  const [publishingPostId, setPublishingPostId] = useState<string | null>(null);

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

  const handleDelete = async (postId: string) => {
    await removePost(postId);
    if (selectedPost?.id === postId) setSelectedPost(null);
    toast({ title: 'Deleted', description: 'Post has been removed.' });
  };

  const handleCopy = (content: string) => {
    navigator.clipboard.writeText(content);
    toast({ title: 'Copied!', description: 'Content copied to clipboard.' });
  };

  return (
    <div className="space-y-6">
      {/* Filters */}
      <div className="flex gap-4 items-center flex-wrap">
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
        
        {/* View Mode Toggle */}
        <Tabs value={viewMode} onValueChange={(v) => setViewMode(v as 'list' | 'timeline')} className="ml-auto">
          <TabsList>
            <TabsTrigger value="list" className="gap-2">
              <List className="w-4 h-4" />
              List
            </TabsTrigger>
            <TabsTrigger value="timeline" className="gap-2">
              <History className="w-4 h-4" />
              Timeline
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Posts List / Timeline */}
        <Card className="animate-fade-in">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              {viewMode === 'list' ? (
                <>
                  <FileText className="w-5 h-5" />
                  Posts ({filteredPosts.length})
                </>
              ) : (
                <>
                  <History className="w-5 h-5" />
                  History ({filteredPosts.length})
                </>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ScrollArea className="h-[500px] pr-4">
              {sortedPosts.length === 0 ? (
                <div className="text-center py-12 text-muted-foreground">
                  <FileText className="w-12 h-12 mx-auto mb-3 opacity-50" />
                  <p>No posts found</p>
                </div>
              ) : viewMode === 'list' ? (
                <div className="space-y-3">
                  {sortedPosts.map((post) => (
                    <div
                      key={post.id}
                      onClick={() => setSelectedPost(post)}
                      className={`p-4 rounded-lg border cursor-pointer transition-all ${
                        selectedPost?.id === post.id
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
                            <span>•</span>
                            <Badge variant="outline" title="Searlo /search/web credits used to generate this post">
                              Searlo: {post.searloCalls ?? 0}
                            </Badge>
                            {(() => {
                              const models = (post.tokenUsage as any)?._models as Record<string, number> | undefined;
                              if (!models || Object.keys(models).length === 0) return null;
                              const label = Object.entries(models)
                                .sort((a, b) => b[1] - a[1])
                                .map(([m, n]) => `${m} x${n}`)
                                .join(', ');
                              return (
                                <>
                                  <span>•</span>
                                  <Badge variant="outline" title={`AI models used: ${label}`}>
                                    Models: {label}
                                  </Badge>
                                </>
                              );
                            })()}
                          </div>
                        </div>
                        <div className="flex gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCopy(post.content);
                            }}
                          >
                            <Copy className="w-4 h-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDelete(post.id);
                            }}
                          >
                            <Trash2 className="w-4 h-4 text-destructive" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-6">
                  {Object.entries(groupedByDate).map(([date, datePosts]) => (
                    <div key={date}>
                      <h3 className="text-sm font-medium text-muted-foreground mb-3 sticky top-0 bg-card py-2 z-10">
                        {date}
                      </h3>
                      <div className="space-y-3 relative">
                        {/* Timeline line */}
                        <div className="absolute left-4 top-0 bottom-0 w-px bg-border" />
                        
                        {datePosts.map((post) => {
                          const StatusIcon = statusIcons[post.status];
                          return (
                            <div 
                              key={post.id} 
                              className="flex gap-4 relative cursor-pointer"
                              onClick={() => setSelectedPost(post)}
                            >
                              {/* Timeline dot */}
                              <div className={`w-8 h-8 rounded-full bg-card border-2 border-border flex items-center justify-center z-10 ${statusTextColors[post.status]}`}>
                                <StatusIcon className="w-4 h-4" />
                              </div>
                              
                              {/* Content */}
                              <div className={`flex-1 p-4 rounded-lg border transition-colors ${
                                selectedPost?.id === post.id
                                  ? 'border-primary bg-primary/5'
                                  : 'border-border bg-secondary/30 hover:bg-secondary/50'
                              }`}>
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

        {/* Preview Panel */}
        <Card variant="glow" className="animate-fade-in" style={{ animationDelay: '100ms' }}>
          <CardHeader>
            <CardTitle className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Eye className="w-5 h-5" />
                Preview
              </div>
              {selectedPost && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setFullscreenPost(selectedPost)}
                  title="View fullscreen"
                >
                  <Maximize2 className="w-4 h-4" />
                </Button>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {selectedPost ? (
              <div className="space-y-4">
                <div className="flex gap-2 flex-wrap items-center">
                  {selectedPost.status === 'ready' && (
                    <Button size="sm" onClick={() => handlePublish(selectedPost.id)}>
                      <Send className="w-4 h-4 mr-1" />
                      Publish
                    </Button>
                  )}
                  <Button size="sm" variant="outline" onClick={() => handleCopy(selectedPost.content)}>
                    <Copy className="w-4 h-4 mr-1" />
                    Copy
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => handleDelete(selectedPost.id)}>
                    <Trash2 className="w-4 h-4 mr-1" />
                    Delete
                  </Button>
                  <div className="ml-auto flex gap-1">
                    <Button 
                      size="sm" 
                      variant={previewMode === 'preview' ? 'default' : 'outline'}
                      onClick={() => setPreviewMode('preview')}
                      title="Preview"
                    >
                      <Eye className="w-4 h-4" />
                    </Button>
                    <Button 
                      size="sm" 
                      variant={previewMode === 'code' ? 'default' : 'outline'}
                      onClick={() => setPreviewMode('code')}
                      title="Code View"
                    >
                      <Code className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
                <ScrollArea className="h-[400px] pr-4">
                  {previewMode === 'preview' ? (
                    <article className="prose prose-invert prose-sm max-w-none">
                      <h1 className="text-xl font-bold mb-4">{selectedPost.title}</h1>
                      <div 
                        className="whitespace-pre-wrap text-muted-foreground"
                        dangerouslySetInnerHTML={{ 
                          __html: selectedPost.content?.replace(/\n/g, '<br />') || 'No content available' 
                        }}
                      />
                    </article>
                  ) : (
                    <pre className="bg-muted/50 p-4 rounded-lg overflow-x-auto text-sm font-mono border border-border">
                      <code className="text-foreground whitespace-pre-wrap break-words">
                        {selectedPost.content || 'No content available'}
                      </code>
                    </pre>
                  )}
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

      {/* Fullscreen Preview Dialog */}
      <Dialog open={!!fullscreenPost} onOpenChange={() => setFullscreenPost(null)}>
        <DialogContent className="max-w-4xl h-[90vh] flex flex-col">
          <DialogHeader className="flex-shrink-0">
            <DialogTitle className="flex items-center justify-between pr-8">
              <span className="truncate">{fullscreenPost?.title}</span>
              <div className="flex items-center gap-2">
                {fullscreenPost && (
                  <Badge className={statusColors[fullscreenPost.status]}>
                    {fullscreenPost.status}
                  </Badge>
                )}
              </div>
            </DialogTitle>
          </DialogHeader>
          
          {/* Preview Mode Tabs */}
          <Tabs value={previewMode} onValueChange={(v) => setPreviewMode(v as 'preview' | 'code')} className="flex-1 flex flex-col min-h-0">
            <TabsList className="grid w-full grid-cols-2 flex-shrink-0">
              <TabsTrigger value="preview" className="flex items-center gap-2">
                <Eye className="w-4 h-4" />
                Preview
              </TabsTrigger>
              <TabsTrigger value="code" className="flex items-center gap-2">
                <Code className="w-4 h-4" />
                Code View
              </TabsTrigger>
            </TabsList>
            
            <TabsContent value="preview" className="flex-1 mt-4 min-h-0">
              <ScrollArea className="h-full pr-4">
                <article className="prose prose-invert max-w-none">
                  <div 
                    className="whitespace-pre-wrap"
                    dangerouslySetInnerHTML={{ 
                      __html: fullscreenPost?.content?.replace(/\n/g, '<br />') || 'No content available' 
                    }}
                  />
                </article>
              </ScrollArea>
            </TabsContent>
            
            <TabsContent value="code" className="flex-1 mt-4 min-h-0">
              <ScrollArea className="h-full">
                <pre className="bg-muted/50 p-4 rounded-lg overflow-x-auto text-sm font-mono border border-border">
                  <code className="text-foreground whitespace-pre-wrap break-words">
                    {fullscreenPost?.content || 'No content available'}
                  </code>
                </pre>
              </ScrollArea>
            </TabsContent>
          </Tabs>

          {fullscreenPost && (
            <div className="flex gap-2 pt-4 border-t flex-shrink-0">
              {fullscreenPost.status === 'ready' && (
                <Button onClick={() => handlePublish(fullscreenPost.id)}>
                  <Send className="w-4 h-4 mr-2" />
                  Publish
                </Button>
              )}
              <Button variant="outline" onClick={() => handleCopy(fullscreenPost.content)}>
                <Copy className="w-4 h-4 mr-2" />
                Copy Content
              </Button>
              <Button 
                variant="outline" 
                onClick={() => {
                  handleDelete(fullscreenPost.id);
                  setFullscreenPost(null);
                }}
                className="text-destructive hover:text-destructive"
              >
                <Trash2 className="w-4 h-4 mr-2" />
                Delete
              </Button>
              <Button variant="outline" onClick={() => setFullscreenPost(null)} className="ml-auto">
                Close
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
