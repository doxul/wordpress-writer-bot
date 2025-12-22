import { useState } from 'react';
import { Eye, Copy, Trash2, Maximize2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAppStore } from '@/stores/appStore';
import { useToast } from '@/hooks/use-toast';
import type { GeneratedPost, PostStatus } from '@/types';

const statusColors: Record<PostStatus, string> = {
  draft: 'bg-muted text-muted-foreground',
  generating: 'bg-warning/20 text-warning',
  ready: 'bg-success/20 text-success',
  scheduled: 'bg-info/20 text-info',
  published: 'bg-primary/20 text-primary',
  failed: 'bg-destructive/20 text-destructive',
  error: 'bg-destructive/20 text-destructive',
};

const statusLabels: Record<PostStatus, string> = {
  draft: 'Draft',
  generating: 'Generating...',
  ready: 'Ready',
  scheduled: 'Scheduled',
  published: 'Published',
  failed: 'Failed',
  error: 'Error',
};

export function PostPreview() {
  const { posts, removePost } = useAppStore();
  const { toast } = useToast();
  const [selectedPost, setSelectedPost] = useState<GeneratedPost | null>(null);
  const [fullscreenPost, setFullscreenPost] = useState<GeneratedPost | null>(null);

  const recentPosts = posts.slice(0, 5);

  const handleCopy = (content: string) => {
    navigator.clipboard.writeText(content);
    toast({
      title: 'Copied!',
      description: 'Content copied to clipboard.',
    });
  };

  const handleDelete = async (id: string) => {
    await removePost(id);
    if (selectedPost?.id === id) setSelectedPost(null);
    if (fullscreenPost?.id === id) setFullscreenPost(null);
    toast({
      title: 'Deleted',
      description: 'Post has been removed.',
    });
  };

  if (recentPosts.length === 0) {
    return (
      <Card className="mt-6 animate-fade-in animation-delay-200">
        <CardContent className="py-12 text-center">
          <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-secondary flex items-center justify-center">
            <Eye className="w-8 h-8 text-muted-foreground" />
          </div>
          <h3 className="text-lg font-medium mb-2">No posts yet</h3>
          <p className="text-muted-foreground">
            Generate your first post using the form above
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      <div className="mt-6 grid gap-6 lg:grid-cols-2 animate-fade-in animation-delay-200">
        {/* Post List */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between">
              <span>Recent Posts</span>
              <Badge variant="secondary">{posts.length} total</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ScrollArea className="h-[400px] pr-4">
              <div className="space-y-3">
                {recentPosts.map((post) => (
                  <div
                    key={post.id}
                    onClick={() => setSelectedPost(post)}
                    className={`p-4 rounded-lg border cursor-pointer transition-all duration-200 ${
                      selectedPost?.id === post.id
                        ? 'border-primary bg-primary/5'
                        : 'border-border hover:border-muted-foreground/50 hover:bg-secondary/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <h4 className="font-medium truncate">{post.title}</h4>
                        <div className="flex items-center gap-2 mt-2 text-xs text-muted-foreground">
                          <Badge className={statusColors[post.status]}>
                            {statusLabels[post.status]}
                          </Badge>
                          <span>•</span>
                          <span className="capitalize">{post.aiProvider}</span>
                          <span>•</span>
                          <span>{new Date(post.createdAt).toLocaleDateString()}</span>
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
            </ScrollArea>
          </CardContent>
        </Card>

        {/* Preview Panel */}
        <Card>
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
              <ScrollArea className="h-[400px] pr-4">
                <article className="prose prose-invert prose-sm max-w-none">
                  <h1 className="text-xl font-bold mb-4">{selectedPost.title}</h1>
                  <div className="whitespace-pre-wrap text-muted-foreground">
                    {selectedPost.content || 'Content is being generated...'}
                  </div>
                </article>
              </ScrollArea>
            ) : (
              <div className="h-[400px] flex items-center justify-center text-muted-foreground">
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
                    {statusLabels[fullscreenPost.status]}
                  </Badge>
                )}
              </div>
            </DialogTitle>
          </DialogHeader>
          <ScrollArea className="flex-1 pr-4">
            <article className="prose prose-invert max-w-none">
              <div className="whitespace-pre-wrap">
                {fullscreenPost?.content || 'No content available'}
              </div>
            </article>
          </ScrollArea>
          {fullscreenPost && (
            <div className="flex gap-2 pt-4 border-t flex-shrink-0">
              <Button variant="outline" onClick={() => handleCopy(fullscreenPost.content)}>
                <Copy className="w-4 h-4 mr-2" />
                Copy Content
              </Button>
              <Button variant="outline" onClick={() => setFullscreenPost(null)} className="ml-auto">
                Close
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
