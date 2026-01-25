import { useState, useMemo, useCallback } from 'react';
import { Tags, Plus, Trash2, Sparkles, FileText, Globe, CheckSquare, XSquare, Loader2, AlertCircle, ChevronLeft, ChevronRight } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { useToast } from '@/hooks/use-toast';
import { useAppStore } from '@/stores/appStore';
import { supabase } from '@/integrations/supabase/client';

interface ExistingPost {
  topicName: string;
  postTitle: string;
  postId: number;
}

export function Topics() {
  const { toast } = useToast();
  const { topics, addTopic, addTopicsBulk, removeTopic, removeTopicsBulk, wordpressConfig } = useAppStore();
  const [newTopicName, setNewTopicName] = useState('');
  const [newKeywords, setNewKeywords] = useState('');
  const [selectedSiteId, setSelectedSiteId] = useState<string>('');
  const [bulkTopics, setBulkTopics] = useState('');
  const [bulkSiteId, setBulkSiteId] = useState<string>('');
  const [isBulkAdding, setIsBulkAdding] = useState(false);
  const [selectedTopicIds, setSelectedTopicIds] = useState<Set<string>>(new Set());
  const [isDeleting, setIsDeleting] = useState(false);
  const [isCheckingWP, setIsCheckingWP] = useState(false);
  const [skippedTopics, setSkippedTopics] = useState<ExistingPost[]>([]);

  const sites = wordpressConfig?.sites || [];

  // Check WordPress for existing posts
  const checkWordPressForPosts = async (siteId: string, topicNames: string[]): Promise<ExistingPost[]> => {
    try {
      const { data, error } = await supabase.functions.invoke('check-wordpress-posts', {
        body: { siteId, topicNames }
      });
      
      if (error) {
        console.error('Error checking WordPress:', error);
        return [];
      }
      
      return data?.existingPosts || [];
    } catch (err) {
      console.error('Failed to check WordPress:', err);
      return [];
    }
  };

  const handleAddTopic = async () => {
    if (!newTopicName.trim()) {
      toast({ title: 'Topic name required', variant: 'destructive' });
      return;
    }

    if (!selectedSiteId) {
      toast({ title: 'Please select a website', variant: 'destructive' });
      return;
    }

    setIsCheckingWP(true);
    
    // Check if topic already exists on WordPress
    const existingPosts = await checkWordPressForPosts(selectedSiteId, [newTopicName.trim()]);
    
    setIsCheckingWP(false);
    
    if (existingPosts.length > 0) {
      toast({ 
        title: 'Topic already published', 
        description: `"${existingPosts[0].postTitle}" already exists on this WordPress site.`,
        variant: 'destructive' 
      });
      return;
    }

    await addTopic({
      name: newTopicName,
      keywords: newKeywords.split(',').map(k => k.trim()).filter(Boolean),
      postsCount: 0,
      siteId: selectedSiteId,
    });

    setNewTopicName('');
    setNewKeywords('');
    toast({ title: 'Topic added', description: `"${newTopicName}" has been added.` });
  };

  const handleBulkAddTopics = async () => {
    const topicLines = bulkTopics.split('\n').map(t => t.trim()).filter(Boolean);
    
    if (topicLines.length === 0) {
      toast({ title: 'No topics entered', variant: 'destructive' });
      return;
    }

    if (!bulkSiteId) {
      toast({ title: 'Please select a website', variant: 'destructive' });
      return;
    }

    setIsBulkAdding(true);
    setSkippedTopics([]);
    
    // WordPress duplicate check disabled for performance
    // TODO: Re-enable when needed by uncommenting the check below
    // toast({ title: 'Checking WordPress...', description: 'Verifying which topics already exist on the site.' });
    // const existingPosts = await checkWordPressForPosts(bulkSiteId, topicLines);
    // const existingTopicNames = new Set(existingPosts.map(p => p.topicName.toLowerCase()));
    // const topicsToAdd = topicLines.filter(t => !existingTopicNames.has(t.toLowerCase()));
    
    // Add all topics directly without WordPress check
    await addTopicsBulk(topicLines.map(name => ({
      name,
      keywords: [],
      postsCount: 0,
      siteId: bulkSiteId,
    })));

    setBulkTopics('');
    setIsBulkAdding(false);
    
    toast({ 
      title: 'Bulk topics added', 
      description: `${topicLines.length} topics have been added.` 
    });
  };

  const handleDeleteTopic = async (id: string) => {
    await removeTopic(id);
    setSelectedTopicIds(prev => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    toast({ title: 'Topic deleted' });
  };

  const handleBulkDelete = async () => {
    if (selectedTopicIds.size === 0) {
      toast({ title: 'No topics selected', variant: 'destructive' });
      return;
    }

    setIsDeleting(true);
    const count = selectedTopicIds.size;
    
    // Use bulk delete instead of one-by-one
    await removeTopicsBulk(Array.from(selectedTopicIds));
    
    setSelectedTopicIds(new Set());
    setIsDeleting(false);
    toast({ title: 'Topics deleted', description: `${count} topics have been deleted.` });
  };

  const toggleTopicSelection = (id: string) => {
    setSelectedTopicIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const selectAllTopics = () => {
    setSelectedTopicIds(new Set(topics.map(t => t.id)));
  };

  const deselectAllTopics = () => {
    setSelectedTopicIds(new Set());
  };

  const selectAllTopicsForSite = (siteId: string) => {
    const siteTopics = topicsBySite[siteId] || [];
    setSelectedTopicIds(prev => {
      const next = new Set(prev);
      siteTopics.forEach(t => next.add(t.id));
      return next;
    });
  };

  const deselectAllTopicsForSite = (siteId: string) => {
    const siteTopics = topicsBySite[siteId] || [];
    setSelectedTopicIds(prev => {
      const next = new Set(prev);
      siteTopics.forEach(t => next.delete(t.id));
      return next;
    });
  };

  const isAllSiteTopicsSelected = (siteId: string) => {
    const siteTopics = topicsBySite[siteId] || [];
    return siteTopics.length > 0 && siteTopics.every(t => selectedTopicIds.has(t.id));
  };

  const isSomeSiteTopicsSelected = (siteId: string) => {
    const siteTopics = topicsBySite[siteId] || [];
    return siteTopics.some(t => selectedTopicIds.has(t.id));
  };

  const getSiteName = (siteId?: string) => {
    if (!siteId) return 'No site';
    const site = sites.find(s => s.id === siteId);
    return site?.name || 'Unknown site';
  };

  // Pagination state - per site
  const [sitePages, setSitePages] = useState<Record<string, number>>({});
  const TOPICS_PER_PAGE = 100;

  // Group topics by site
  const topicsBySite = useMemo(() => topics.reduce((acc, topic) => {
    const siteId = topic.siteId || 'unassigned';
    if (!acc[siteId]) {
      acc[siteId] = [];
    }
    acc[siteId].push(topic);
    return acc;
  }, {} as Record<string, typeof topics>), [topics]);

  // Get current page for a site
  const getPageForSite = useCallback((siteId: string) => {
    return sitePages[siteId] || 0;
  }, [sitePages]);

  // Get paginated topics for a site
  const getPaginatedTopics = useCallback((siteId: string, siteTopics: typeof topics) => {
    const page = getPageForSite(siteId);
    const start = page * TOPICS_PER_PAGE;
    const end = start + TOPICS_PER_PAGE;
    return siteTopics.slice(start, end);
  }, [getPageForSite]);

  // Get total pages for a site
  const getTotalPages = useCallback((siteTopics: typeof topics) => {
    return Math.ceil(siteTopics.length / TOPICS_PER_PAGE);
  }, []);

  // Navigate to a page for a site
  const goToPage = useCallback((siteId: string, page: number) => {
    setSitePages(prev => ({ ...prev, [siteId]: page }));
  }, []);

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Add Single Topic */}
        <Card variant="glow" className="animate-fade-in">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Plus className="w-5 h-5 text-primary" />
              Add Single Topic
            </CardTitle>
            <CardDescription>Create a topic with keywords for a specific site</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <Globe className="w-4 h-4" />
                Website
              </Label>
              <Select value={selectedSiteId} onValueChange={setSelectedSiteId}>
                <SelectTrigger className="bg-input">
                  <SelectValue placeholder="Select a website..." />
                </SelectTrigger>
                <SelectContent>
                  {sites.length === 0 ? (
                    <SelectItem value="none" disabled>No sites added</SelectItem>
                  ) : (
                    sites.map((site) => (
                      <SelectItem key={site.id} value={site.id}>
                        {site.name}
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </div>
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
            <Button variant="gradient" className="w-full" onClick={handleAddTopic} disabled={isCheckingWP}>
              {isCheckingWP ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Checking WordPress...
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4 mr-2" />
                  Add Topic
                </>
              )}
            </Button>
          </CardContent>
        </Card>

        {/* Bulk Add Topics */}
        <Card variant="glow" className="animate-fade-in" style={{ animationDelay: '50ms' }}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileText className="w-5 h-5 text-primary" />
              Bulk Add Topics
            </CardTitle>
            <CardDescription>Add multiple topics at once for a specific site</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <Globe className="w-4 h-4" />
                Website
              </Label>
              <Select value={bulkSiteId} onValueChange={setBulkSiteId}>
                <SelectTrigger className="bg-input">
                  <SelectValue placeholder="Select a website..." />
                </SelectTrigger>
                <SelectContent>
                  {sites.length === 0 ? (
                    <SelectItem value="none" disabled>No sites added</SelectItem>
                  ) : (
                    sites.map((site) => (
                      <SelectItem key={site.id} value={site.id}>
                        {site.name}
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Topics (one per line)</Label>
              <Textarea
                placeholder={"Best Kitchen Gadgets\nGift Ideas for Mom\nHome Office Setup\nTravel Accessories"}
                value={bulkTopics}
                onChange={(e) => setBulkTopics(e.target.value)}
                className="bg-input min-h-[100px]"
              />
            </div>
            <div className="flex items-center justify-between text-sm text-muted-foreground">
              <span>{bulkTopics.split('\n').filter(t => t.trim()).length} topics</span>
            </div>
            <Button 
              variant="gradient" 
              className="w-full" 
              onClick={handleBulkAddTopics}
              disabled={isBulkAdding}
            >
              {isBulkAdding ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Checking & Adding...
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4 mr-2" />
                  Add All Topics
                </>
              )}
            </Button>
            
            {/* Show skipped topics */}
            {skippedTopics.length > 0 && (
              <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20">
                <div className="flex items-center gap-2 text-destructive text-sm font-medium mb-2">
                  <AlertCircle className="w-4 h-4" />
                  {skippedTopics.length} topic(s) skipped (already published)
                </div>
                <div className="space-y-1 text-xs text-muted-foreground">
                  {skippedTopics.slice(0, 5).map((post, idx) => (
                    <div key={idx} className="truncate">
                      "{post.topicName}" → "{post.postTitle}"
                    </div>
                  ))}
                  {skippedTopics.length > 5 && (
                    <div className="text-muted-foreground">
                      ...and {skippedTopics.length - 5} more
                    </div>
                  )}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Topics List */}
        <Card className="animate-fade-in" style={{ animationDelay: '100ms' }}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Tags className="w-5 h-5" />
              Your Topics ({topics.length})
            </CardTitle>
            {topics.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={selectAllTopics}
                  className="text-xs"
                >
                  <CheckSquare className="w-3 h-3 mr-1" />
                  Select All
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={deselectAllTopics}
                  className="text-xs"
                  disabled={selectedTopicIds.size === 0}
                >
                  <XSquare className="w-3 h-3 mr-1" />
                  Deselect
                </Button>
                {selectedTopicIds.size > 0 && (
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={handleBulkDelete}
                    disabled={isDeleting}
                    className="text-xs"
                  >
                    <Trash2 className="w-3 h-3 mr-1" />
                    {isDeleting ? 'Deleting...' : `Delete ${selectedTopicIds.size} Selected`}
                  </Button>
                )}
              </div>
            )}
          </CardHeader>
          <CardContent>
            <ScrollArea className="h-[300px] pr-4">
              {topics.length === 0 ? (
                <div className="text-center py-12 text-muted-foreground">
                  <Tags className="w-12 h-12 mx-auto mb-3 opacity-50" />
                  <p>No topics yet</p>
                </div>
              ) : (
                <div className="space-y-4">
                  {Object.entries(topicsBySite).map(([siteId, siteTopics]) => {
                    const currentPage = getPageForSite(siteId);
                    const totalPages = getTotalPages(siteTopics);
                    const paginatedTopics = getPaginatedTopics(siteId, siteTopics);
                    
                    return (
                      <div key={siteId} className="space-y-2">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                            <Globe className="w-4 h-4" />
                            {siteId === 'unassigned' ? 'Unassigned' : getSiteName(siteId)}
                            <Badge variant="secondary" className="text-xs">{siteTopics.length}</Badge>
                          </div>
                          <div className="flex items-center gap-1">
                            {isAllSiteTopicsSelected(siteId) ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => deselectAllTopicsForSite(siteId)}
                                className="text-xs h-6 px-2"
                              >
                                <XSquare className="w-3 h-3 mr-1" />
                                Deselect Site
                              </Button>
                            ) : (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => selectAllTopicsForSite(siteId)}
                                className="text-xs h-6 px-2"
                              >
                                <CheckSquare className="w-3 h-3 mr-1" />
                                Select Site
                              </Button>
                            )}
                          </div>
                        </div>
                        
                        {/* Pagination controls - only show if more than 1 page */}
                        {totalPages > 1 && (
                          <div className="flex items-center justify-between ml-4 py-2 px-3 bg-secondary/20 rounded-lg">
                            <span className="text-xs text-muted-foreground">
                              Showing {currentPage * TOPICS_PER_PAGE + 1}-{Math.min((currentPage + 1) * TOPICS_PER_PAGE, siteTopics.length)} of {siteTopics.length}
                            </span>
                            <div className="flex items-center gap-1">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => goToPage(siteId, currentPage - 1)}
                                disabled={currentPage === 0}
                                className="h-7 w-7 p-0"
                              >
                                <ChevronLeft className="w-4 h-4" />
                              </Button>
                              <span className="text-xs text-muted-foreground px-2">
                                Page {currentPage + 1} of {totalPages}
                              </span>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => goToPage(siteId, currentPage + 1)}
                                disabled={currentPage >= totalPages - 1}
                                className="h-7 w-7 p-0"
                              >
                                <ChevronRight className="w-4 h-4" />
                              </Button>
                            </div>
                          </div>
                        )}
                        
                        {paginatedTopics.map((topic) => (
                          <div
                            key={topic.id}
                            className={`p-4 rounded-lg border transition-colors ml-4 ${
                              selectedTopicIds.has(topic.id) 
                                ? 'border-primary bg-primary/10' 
                                : 'border-border bg-secondary/30 hover:bg-secondary/50'
                            }`}
                          >
                            <div className="flex items-start gap-3">
                              <Checkbox
                                checked={selectedTopicIds.has(topic.id)}
                                onCheckedChange={() => toggleTopicSelection(topic.id)}
                                className="mt-1"
                              />
                              <div className="flex-1">
                                <h4 className="font-medium">{topic.name}</h4>
                                {topic.keywords.length > 0 && (
                                  <div className="flex flex-wrap gap-1 mt-2">
                                    {topic.keywords.map((keyword) => (
                                      <Badge key={keyword} variant="secondary" className="text-xs">
                                        {keyword}
                                      </Badge>
                                    ))}
                                  </div>
                                )}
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
                    );
                  })}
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