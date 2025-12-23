import { useState, useEffect, useMemo } from 'react';
import { FileStack, Play, Clock, Sparkles, Globe, LayoutTemplate, Check, X, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Progress } from '@/components/ui/progress';
import { useAppStore } from '@/stores/appStore';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import type { AIProvider } from '@/types';

const mistralModels = [
  { value: 'mistral-large-latest', label: 'Mistral Large' },
  { value: 'mistral-small-latest', label: 'Mistral Small' },
  { value: 'open-mistral-nemo', label: 'Mistral Nemo' },
];

const geminiModels = [
  { value: 'gemini-1.5-flash', label: 'Gemini 1.5 Flash' },
  { value: 'gemini-1.5-pro', label: 'Gemini 1.5 Pro' },
];

interface TopicStatus {
  id: string;
  name: string;
  selected: boolean;
  status: 'pending' | 'generating' | 'publishing' | 'done' | 'error';
  error?: string;
}

export function BulkGenerator() {
  const { aiSettings, wordpressConfig, templates, topics, addPost, updatePost, isGenerating, setIsGenerating } = useAppStore();
  const { toast } = useToast();
  
  const [topicStatuses, setTopicStatuses] = useState<TopicStatus[]>([]);
  const [selectedSiteId, setSelectedSiteId] = useState<string>('');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(templates?.[0]?.id || '');
  const [provider, setProvider] = useState<AIProvider>(aiSettings.defaultProvider);
  const [model, setModel] = useState<string>(provider === 'mistral' ? aiSettings.defaultMistralModel : aiSettings.defaultGeminiModel);
  const [autoPublish, setAutoPublish] = useState(true);
  const [currentProgress, setCurrentProgress] = useState(0);
  const [processingTopic, setProcessingTopic] = useState<string | null>(null);

  const sites = wordpressConfig?.sites || [];
  const selectedSite = sites.find(s => s.id === selectedSiteId);
  const selectedTemplate = templates?.find(t => t.id === selectedTemplateId);

  // Get topics filtered by selected site
  const filteredTopics = useMemo(() => {
    if (!selectedSiteId) return [];
    return topics.filter(t => t.siteId === selectedSiteId);
  }, [topics, selectedSiteId]);

  // Update topic statuses when site changes
  useEffect(() => {
    setTopicStatuses(filteredTopics.map(t => ({
      id: t.id,
      name: t.name,
      selected: true,
      status: 'pending',
    })));
  }, [filteredTopics]);

  const toggleTopicSelection = (topicId: string) => {
    setTopicStatuses(prev => prev.map(t => 
      t.id === topicId ? { ...t, selected: !t.selected } : t
    ));
  };

  const selectAllTopics = () => {
    setTopicStatuses(prev => prev.map(t => ({ ...t, selected: true })));
  };

  const deselectAllTopics = () => {
    setTopicStatuses(prev => prev.map(t => ({ ...t, selected: false })));
  };

  const handleProviderChange = (newProvider: AIProvider) => {
    setProvider(newProvider);
    setModel(newProvider === 'mistral' ? 'mistral-large-latest' : 'gemini-1.5-flash');
  };

  const updateTopicStatus = (topicId: string, status: TopicStatus['status'], error?: string) => {
    setTopicStatuses(prev => prev.map(t => 
      t.id === topicId ? { ...t, status, error } : t
    ));
  };

  const handleBulkGenerate = async () => {
    const selectedTopics = topicStatuses.filter(t => t.selected);
    
    if (selectedTopics.length === 0) {
      toast({
        title: 'No topics selected',
        description: 'Please select at least one topic.',
        variant: 'destructive',
      });
      return;
    }

    if (!selectedSiteId || !selectedSite) {
      toast({
        title: 'Website required',
        description: 'Please select a WordPress site.',
        variant: 'destructive',
      });
      return;
    }

    if (!selectedTemplateId || !selectedTemplate) {
      toast({
        title: 'Template required',
        description: 'Please select a content template.',
        variant: 'destructive',
      });
      return;
    }

    setIsGenerating(true);
    setCurrentProgress(0);
    
    // Reset statuses
    setTopicStatuses(prev => prev.map(t => ({ ...t, status: 'pending', error: undefined })));

    toast({
      title: 'Bulk generation started',
      description: `Processing ${selectedTopics.length} topics for ${selectedSite.name}...`,
    });

    let successCount = 0;
    let errorCount = 0;

    for (let i = 0; i < selectedTopics.length; i++) {
      const topic = selectedTopics[i];
      setProcessingTopic(topic.name);
      
      try {
        // Update status to generating
        updateTopicStatus(topic.id, 'generating');
        
        // Call the generate-post edge function
        const { data: generateData, error: generateError } = await supabase.functions.invoke('generate-post', {
          body: {
            topic: topic.name,
            keywords: [],
            itemCount: selectedTemplate.itemCount || 10,
            templateType: selectedTemplate.type,
            introPrompt: selectedTemplate.introPrompt || '',
            productPrompt: selectedTemplate.productPrompt || '',
            contentPrompt: selectedTemplate.contentPrompt || '',
            tone: selectedTemplate.tone || 'friendly',
            includeImages: selectedTemplate.includeImages ?? true,
            includeAffiliateLinks: selectedTemplate.includeAffiliateLinks ?? true,
          },
        });

        if (generateError) throw new Error(generateError.message);
        if (!generateData.success) throw new Error(generateData.error || 'Generation failed');

        // Save the post
        await addPost({
          title: generateData.title,
          content: generateData.content,
          excerpt: generateData.excerpt,
          keywords: [],
          status: autoPublish ? 'generating' : 'ready',
          aiProvider: provider,
          aiModel: model,
        });

        // Get the newly added post
        const posts = useAppStore.getState().posts;
        const newPost = posts.find(p => p.title === generateData.title);

        if (autoPublish && newPost) {
          // Update status to publishing
          updateTopicStatus(topic.id, 'publishing');

          // Call the publish-post edge function
          const { data: publishData, error: publishError } = await supabase.functions.invoke('publish-post', {
            body: {
              postId: newPost.id,
              siteId: selectedSiteId,
              title: generateData.title,
              content: generateData.content,
              status: 'publish',
            },
          });

          if (publishError) throw new Error(publishError.message);
          if (!publishData.success) throw new Error(publishData.error || 'Publishing failed');

          // Update post status
          await updatePost(newPost.id, {
            status: 'published',
            publishedAt: new Date(),
            wordpressPostId: publishData.postId,
          });
        }

        updateTopicStatus(topic.id, 'done');
        successCount++;
      } catch (error) {
        console.error(`Error processing topic "${topic.name}":`, error);
        updateTopicStatus(topic.id, 'error', error instanceof Error ? error.message : 'Unknown error');
        errorCount++;
      }

      setCurrentProgress(((i + 1) / selectedTopics.length) * 100);
    }

    setIsGenerating(false);
    setProcessingTopic(null);

    toast({
      title: 'Bulk generation complete!',
      description: `${successCount} successful, ${errorCount} failed out of ${selectedTopics.length} topics.`,
    });
  };

  const models = provider === 'mistral' ? mistralModels : geminiModels;
  const selectedCount = topicStatuses.filter(t => t.selected).length;

  const getStatusIcon = (status: TopicStatus['status']) => {
    switch (status) {
      case 'generating':
      case 'publishing':
        return <Loader2 className="w-4 h-4 animate-spin text-primary" />;
      case 'done':
        return <Check className="w-4 h-4 text-green-500" />;
      case 'error':
        return <X className="w-4 h-4 text-destructive" />;
      default:
        return null;
    }
  };

  const getStatusBadge = (status: TopicStatus['status']) => {
    switch (status) {
      case 'generating':
        return <Badge variant="secondary" className="text-xs">Generating...</Badge>;
      case 'publishing':
        return <Badge variant="secondary" className="text-xs">Publishing...</Badge>;
      case 'done':
        return <Badge className="text-xs bg-green-500/20 text-green-500 border-green-500/30">Done</Badge>;
      case 'error':
        return <Badge variant="destructive" className="text-xs">Error</Badge>;
      default:
        return <Badge variant="outline" className="text-xs">Pending</Badge>;
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Topics List - Filtered by selected site */}
        <Card variant="glow" className="lg:col-span-2 animate-fade-in">
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <FileStack className="w-5 h-5 text-primary" />
                  Topics to Generate
                </CardTitle>
                <CardDescription>
                  {selectedSiteId 
                    ? `Topics assigned to ${selectedSite?.name || 'selected site'}` 
                    : 'Select a website to see its topics'}
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="secondary">
                  {selectedCount} / {topicStatuses.length} selected
                </Badge>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {!selectedSiteId ? (
              <div className="text-center py-12 text-muted-foreground">
                <Globe className="w-12 h-12 mx-auto mb-3 opacity-50" />
                <p>Select a website first</p>
                <p className="text-sm mt-1">Topics are grouped by website</p>
              </div>
            ) : topicStatuses.length === 0 ? (
              <div className="text-center py-12 text-muted-foreground">
                <FileStack className="w-12 h-12 mx-auto mb-3 opacity-50" />
                <p>No topics for this website</p>
                <p className="text-sm mt-1">Go to Topics to add topics for this site</p>
              </div>
            ) : (
              <>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={selectAllTopics}>
                    Select All
                  </Button>
                  <Button variant="outline" size="sm" onClick={deselectAllTopics}>
                    Deselect All
                  </Button>
                </div>
                
                <ScrollArea className="h-[350px] pr-4">
                  <div className="space-y-2">
                    {topicStatuses.map((topic, index) => (
                      <div 
                        key={topic.id} 
                        className="flex items-center gap-3 p-3 rounded-lg border border-border bg-secondary/30 hover:bg-secondary/50 transition-colors animate-fade-in"
                        style={{ animationDelay: `${index * 30}ms` }}
                      >
                        <Checkbox
                          checked={topic.selected}
                          onCheckedChange={() => toggleTopicSelection(topic.id)}
                          disabled={isGenerating}
                        />
                        <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-secondary text-sm font-medium">
                          {index + 1}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-medium truncate">{topic.name}</p>
                          {topic.error && (
                            <p className="text-xs text-destructive truncate">{topic.error}</p>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          {getStatusIcon(topic.status)}
                          {getStatusBadge(topic.status)}
                        </div>
                      </div>
                    ))}
                  </div>
                </ScrollArea>
              </>
            )}
            
            {isGenerating && (
              <div className="space-y-2 pt-4 border-t border-border">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Processing: {processingTopic}</span>
                  <span className="font-medium">{Math.round(currentProgress)}%</span>
                </div>
                <Progress value={currentProgress} className="h-2" />
              </div>
            )}
          </CardContent>
        </Card>

        {/* Settings */}
        <Card variant="glow" className="animate-fade-in" style={{ animationDelay: '100ms' }}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-accent" />
              Settings
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            {/* Website Selection - This now controls which topics are shown */}
            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <Globe className="w-4 h-4" />
                Select Website (Topic List)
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
              <p className="text-xs text-muted-foreground">
                Topics assigned to this site will appear in the list
              </p>
            </div>

            {/* Template Selection */}
            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <LayoutTemplate className="w-4 h-4" />
                Content Template
              </Label>
              <Select value={selectedTemplateId} onValueChange={setSelectedTemplateId}>
                <SelectTrigger className="bg-input">
                  <SelectValue placeholder="Select a template..." />
                </SelectTrigger>
                <SelectContent>
                  {templates.map((template) => (
                    <SelectItem key={template.id} value={template.id}>
                      {template.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>AI Provider</Label>
              <Select value={provider} onValueChange={(v) => handleProviderChange(v as AIProvider)}>
                <SelectTrigger className="bg-input">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="mistral">🔷 Mistral AI</SelectItem>
                  <SelectItem value="gemini">🌟 Google Gemini</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Model</Label>
              <Select value={model} onValueChange={setModel}>
                <SelectTrigger className="bg-input">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {models.map((m) => (
                    <SelectItem key={m.value} value={m.value}>
                      {m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-4 pt-4 border-t border-border">
              <div className="flex items-center justify-between">
                <div>
                  <Label>Auto-Publish</Label>
                  <p className="text-xs text-muted-foreground mt-1">
                    Publish immediately after generation
                  </p>
                </div>
                <Switch
                  checked={autoPublish}
                  onCheckedChange={setAutoPublish}
                />
              </div>
            </div>

            <Button
              variant="gradient"
              size="lg"
              className="w-full"
              onClick={handleBulkGenerate}
              disabled={isGenerating || selectedCount === 0 || !selectedSiteId}
            >
              {isGenerating ? (
                <>
                  <Clock className="w-5 h-5 animate-spin" />
                  Processing...
                </>
              ) : (
                <>
                  <Play className="w-5 h-5" />
                  Generate & Publish ({selectedCount})
                </>
              )}
            </Button>

            {selectedSite && (
              <p className="text-xs text-muted-foreground text-center">
                Posts will be published to <strong>{selectedSite.name}</strong>
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}