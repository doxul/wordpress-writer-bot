import { useState } from 'react';
import { Tags, Plus, Trash2, Save, Sparkles } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useToast } from '@/hooks/use-toast';

interface Topic {
  id: string;
  name: string;
  keywords: string[];
  postsCount: number;
}

export function Topics() {
  const { toast } = useToast();
  const [topics, setTopics] = useState<Topic[]>([
    { id: '1', name: 'Gift Ideas', keywords: ['gifts', 'presents', 'birthday'], postsCount: 5 },
    { id: '2', name: 'Product Reviews', keywords: ['review', 'best', 'top'], postsCount: 3 },
  ]);
  const [newTopicName, setNewTopicName] = useState('');
  const [newKeywords, setNewKeywords] = useState('');

  const handleAddTopic = () => {
    if (!newTopicName.trim()) {
      toast({ title: 'Topic name required', variant: 'destructive' });
      return;
    }

    const topic: Topic = {
      id: crypto.randomUUID(),
      name: newTopicName,
      keywords: newKeywords.split(',').map(k => k.trim()).filter(Boolean),
      postsCount: 0,
    };

    setTopics([...topics, topic]);
    setNewTopicName('');
    setNewKeywords('');
    toast({ title: 'Topic added', description: `"${newTopicName}" has been added.` });
  };

  const handleDeleteTopic = (id: string) => {
    setTopics(topics.filter(t => t.id !== id));
    toast({ title: 'Topic deleted' });
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Add Topic */}
        <Card variant="glow" className="animate-fade-in">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Plus className="w-5 h-5 text-primary" />
              Add New Topic
            </CardTitle>
            <CardDescription>Create topics to organize your content</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label>Topic Name</Label>
              <Input
                placeholder="e.g., Gift Ideas for Elderly"
                value={newTopicName}
                onChange={(e) => setNewTopicName(e.target.value)}
                className="bg-input"
              />
            </div>
            <div className="space-y-2">
              <Label>Keywords (comma separated)</Label>
              <Input
                placeholder="e.g., gifts, elderly, seniors, presents"
                value={newKeywords}
                onChange={(e) => setNewKeywords(e.target.value)}
                className="bg-input"
              />
            </div>
            <Button variant="gradient" className="w-full" onClick={handleAddTopic}>
              <Plus className="w-4 h-4 mr-2" />
              Add Topic
            </Button>
          </CardContent>
        </Card>

        {/* Topics List */}
        <Card className="animate-fade-in" style={{ animationDelay: '100ms' }}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Tags className="w-5 h-5" />
              Your Topics ({topics.length})
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ScrollArea className="h-[350px] pr-4">
              {topics.length === 0 ? (
                <div className="text-center py-12 text-muted-foreground">
                  <Tags className="w-12 h-12 mx-auto mb-3 opacity-50" />
                  <p>No topics yet</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {topics.map((topic) => (
                    <div
                      key={topic.id}
                      className="p-4 rounded-lg border border-border bg-secondary/30 hover:bg-secondary/50 transition-colors"
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <h4 className="font-medium">{topic.name}</h4>
                          <div className="flex flex-wrap gap-1 mt-2">
                            {topic.keywords.map((keyword) => (
                              <Badge key={keyword} variant="secondary" className="text-xs">
                                {keyword}
                              </Badge>
                            ))}
                          </div>
                          <p className="text-xs text-muted-foreground mt-2">
                            {topic.postsCount} posts
                          </p>
                        </div>
                        <Button variant="ghost" size="icon" onClick={() => handleDeleteTopic(topic.id)}>
                          <Trash2 className="w-4 h-4 text-destructive" />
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

      {/* AI Suggestions */}
      <Card className="animate-fade-in" style={{ animationDelay: '200ms' }}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-accent" />
            AI Topic Suggestions
          </CardTitle>
          <CardDescription>Popular niches that perform well</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              'Tech Gadgets', 'Home Decor', 'Fitness Equipment', 'Kitchen Tools',
              'Pet Products', 'Baby Essentials', 'Outdoor Gear', 'Office Supplies'
            ].map((suggestion) => (
              <Button
                key={suggestion}
                variant="outline"
                className="justify-start"
                onClick={() => setNewTopicName(suggestion)}
              >
                <Plus className="w-4 h-4 mr-2" />
                {suggestion}
              </Button>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
