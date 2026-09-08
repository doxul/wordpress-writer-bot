import { useState, useEffect } from 'react';
import { Sparkles, Wand2, RefreshCw, Globe, LayoutTemplate, Tags } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAppStore } from '@/stores/appStore';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import type { GeneratedPost } from '@/types';

export function GenerateForm() {
  const { wordpressConfig, templates, topics, aiSettings, addPost, isGenerating, setIsGenerating } = useAppStore();
  const { toast } = useToast();
  
  const [topic, setTopic] = useState('');
  const [keywords, setKeywords] = useState('');
  const [selectedTopicId, setSelectedTopicId] = useState<string>('');
  const [selectedSiteId, setSelectedSiteId] = useState<string>(wordpressConfig?.defaultSiteId || '');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(templates?.[0]?.id || '');
  const [itemCount, setItemCount] = useState('10');
  const [factsModel, setFactsModel] = useState<string>('mistral-large-2512');

  const selectedTemplate = templates?.find(t => t.id === selectedTemplateId);
  const selectedSite = wordpressConfig?.sites?.find(s => s.id === selectedSiteId);
  const selectedTopic = topics?.find(t => t.id === selectedTopicId);

  // Auto-fill topic and keywords when a saved topic is selected
  useEffect(() => {
    if (selectedTopic) {
      setTopic(selectedTopic.name);
      setKeywords(selectedTopic.keywords.join(', '));
    }
  }, [selectedTopic]);

  const isFashionNews = selectedTemplate?.type === 'fashion_news';

  const handleGenerate = async () => {
    if (!isFashionNews && !topic.trim()) {
      toast({
        title: 'Topic required',
        description: 'Please enter a topic for your blog post.',
        variant: 'destructive',
      });
      return;
    }

    if (!selectedSiteId) {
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

    // Fashion News flow: invoke fashion-news-generate, then reload posts
    if (isFashionNews) {
      try {
        const { data, error } = await supabase.functions.invoke('fashion-news-generate', {
          body: {
            templateId: selectedTemplateId,
            siteId: selectedSiteId,
            count: selectedTemplate?.itemCount || 5,
          },
        });
        if (error) throw error;
        if (!data?.success) throw new Error(data?.error || 'Failed');
        toast({
          title: `Generated ${data.created?.length || 0} fashion posts`,
          description: `Skipped ${(data.totalFetched || 0) - (data.newAvailable || 0)} duplicates. ${data.failed?.length || 0} failed.`,
        });
        // Refresh posts list
        const { data: latest } = await supabase.from('posts').select('*').order('created_at', { ascending: false }).limit(50);
        if (latest) {
          useAppStore.getState().setPosts(latest.map((p: any) => ({
            id: p.id, title: p.title, content: p.content ?? '', excerpt: p.excerpt ?? '',
            keywords: p.keywords ?? [], status: p.status, aiProvider: p.ai_provider,
            aiModel: p.ai_model, createdAt: new Date(p.created_at),
            scheduledTime: p.scheduled_time ? new Date(p.scheduled_time) : undefined,
            publishedAt: p.published_at ? new Date(p.published_at) : undefined,
            wordpressPostId: p.wordpress_post_id ?? undefined, error: p.error ?? undefined,
            siteId: p.site_id ?? undefined,
          })));
        }
      } catch (err) {
        toast({ title: 'Fashion news failed', description: err instanceof Error ? err.message : String(err), variant: 'destructive' });
      } finally {
        setIsGenerating(false);
      }
      return;
    }

    // Create a placeholder post with site_id
    const newPost: Omit<GeneratedPost, 'id' | 'createdAt'> = {
      title: `Generating: ${topic}...`,
      content: '',
      excerpt: '',
      keywords: keywords.split(',').map(k => k.trim()).filter(Boolean),
      status: 'generating',
      aiProvider: aiSettings.defaultProvider,
      aiModel: aiSettings.defaultProvider === 'mistral' ? aiSettings.defaultMistralModel :
               aiSettings.defaultProvider === 'deepseek' ? aiSettings.defaultDeepSeekModel :
               aiSettings.defaultClaudeModel,
      siteId: selectedSiteId,
    };

    await addPost(newPost);

    try {
      // Log what we're sending for debugging
      console.log('Selected template:', selectedTemplate);
      console.log('Template type:', selectedTemplate.type);

      // Call the generate-post edge function
      const { data, error } = await supabase.functions.invoke('generate-post', {
        body: {
          topic: topic.trim(),
          keywords: keywords.split(',').map(k => k.trim()).filter(Boolean),
          itemCount: Math.min(parseInt(itemCount) || 10, selectedTemplate.type === 'infolist' ? 20 : 10),
          templateType: selectedTemplate.type,
          introPrompt: selectedTemplate.introPrompt || '',
          productPrompt: selectedTemplate.productPrompt || '',
          contentPrompt: selectedTemplate.contentPrompt || '',
          section1Prompt: selectedTemplate.section1Prompt || '',
          section2Prompt: selectedTemplate.section2Prompt || '',
          conclusionPrompt: selectedTemplate.conclusionPrompt || '',
          headingPrompt: selectedTemplate.headingPrompt || '',
          tone: selectedTemplate.tone || 'friendly',
          includeImages: selectedTemplate.includeImages ?? true,
          includeAffiliateLinks: selectedTemplate.includeAffiliateLinks ?? true,
          amazonAffiliateTag: selectedSite?.amazonAffiliateTag || '',
          themeColor: selectedTemplate.themeColor || '',
          fontFamily: selectedTemplate.fontFamily || '',
          customTopImageUrl: selectedTemplate.customTopImageUrl || '',
          aiProvider: aiSettings.defaultProvider,
          aiModel: aiSettings.defaultProvider === 'mistral' ? aiSettings.defaultMistralModel :
                   aiSettings.defaultProvider === 'deepseek' ? aiSettings.defaultDeepSeekModel :
                   aiSettings.defaultClaudeModel,
          factsModel,
        },
      });

      if (!data.success) {
        throw new Error(data.error || 'Failed to generate content');
      }

      // Update the generating post with the result
      const posts = useAppStore.getState().posts;
      const generatingPost = posts.find(p => p.status === 'generating');
      if (generatingPost) {
        useAppStore.getState().updatePost(generatingPost.id, {
          title: data.title,
          content: data.content,
          excerpt: data.excerpt,
          status: 'ready',
        });
      }

      toast({
        title: 'Content generated!',
        description: `Your blog post with ${data.products?.length || 0} Amazon products is ready. Target: ${selectedSite?.name}`,
      });
    } catch (error) {
      console.error('Generation error:', error);
      
      // Update the post to show error
      const posts = useAppStore.getState().posts;
      const generatingPost = posts.find(p => p.status === 'generating');
      if (generatingPost) {
        useAppStore.getState().updatePost(generatingPost.id, {
          status: 'error',
          error: error instanceof Error ? error.message : 'Failed to generate content',
        });
      }

      toast({
        title: 'Generation failed',
        description: error instanceof Error ? error.message : 'Failed to generate content. Please try again.',
        variant: 'destructive',
      });
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Input Form */}
      <Card variant="glow" className="animate-fade-in">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Wand2 className="w-5 h-5 text-primary" />
            Content Generator
          </CardTitle>
          <CardDescription>
            Enter your topic and let AI create engaging content with Amazon products
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Website Selection */}
          <div className="space-y-2">
            <Label className="flex items-center gap-2">
              <Globe className="w-4 h-4" />
              Target Website
            </Label>
            <Select value={selectedSiteId} onValueChange={setSelectedSiteId}>
              <SelectTrigger className="bg-input">
                <SelectValue placeholder="Select a website..." />
              </SelectTrigger>
              <SelectContent>
                {!wordpressConfig?.sites?.length ? (
                  <SelectItem value="none" disabled>No sites added</SelectItem>
                ) : (
                  wordpressConfig.sites.map((site) => (
                    <SelectItem key={site.id} value={site.id}>
                      {site.name} ({site.siteUrl})
                    </SelectItem>
                  ))
                )}
              </SelectContent>
            </Select>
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
                    {template.name} ({template.type})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Topic Selection from saved topics */}
          <div className="space-y-2">
            <Label className="flex items-center gap-2">
              <Tags className="w-4 h-4" />
              Select from Saved Topics
            </Label>
            <Select value={selectedTopicId} onValueChange={setSelectedTopicId}>
              <SelectTrigger className="bg-input">
                <SelectValue placeholder="Choose a saved topic (optional)..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="custom">Custom Topic</SelectItem>
                {topics.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {!isFashionNews && (
            <>
              <div className="space-y-2">
                <Label htmlFor="topic">Topic / Title Idea</Label>
                <Input id="topic" placeholder="e.g., Best Gift Ideas for 90 Year Old Man" value={topic} onChange={(e) => setTopic(e.target.value)} className="bg-input" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="keywords">Keywords (comma separated)</Label>
                <Input id="keywords" placeholder="e.g., gift ideas, elderly, birthday, presents" value={keywords} onChange={(e) => setKeywords(e.target.value)} className="bg-input" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="itemCount">Number of Amazon Products (max 10)</Label>
                <Input id="itemCount" type="number" min="1" max="10" value={itemCount} onChange={(e) => setItemCount(e.target.value)} className="bg-input" />
              </div>
              <div className="space-y-2">
                <Label>Facts model</Label>
                <p className="text-xs text-muted-foreground">
                  Used only for the fact-checking steps (birth date, birth place, height, family). A cheaper model that comes back empty is retried once on Mistral Large.
                </p>
                <Select value={factsModel} onValueChange={setFactsModel}>
                  <SelectTrigger className="bg-input">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="mistral-large-2512">Mistral Large (recommended)</SelectItem>
                    <SelectItem value="mistral-small-latest">Mistral Small</SelectItem>
                    <SelectItem value="ministral-8b-latest">Ministral 8B</SelectItem>
                    <SelectItem value="ministral-3b-latest">Ministral 3B</SelectItem>
                    <SelectItem value="glm-5.3-flash">Z.ai GLM 5.3 Flash (Recommended)</SelectItem>
                    <SelectItem value="glm-4.7-flash">Z.ai GLM 4.7 Flash (Free — experimental)</SelectItem>
                    <SelectItem value="glm-4.5-flash">Z.ai GLM 4.5 Flash (Free — experimental)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </>
          )}

          {isFashionNews && (
            <div className="p-4 rounded-lg border border-border/50 bg-muted/30 text-sm text-muted-foreground">
              Pulls the latest <strong>{selectedTemplate?.itemCount || 5}</strong> articles from your configured RSS feeds, rewrites each with Mistral, and saves them as drafts. Already-published items are skipped.
            </div>
          )}

          <Button variant="gradient" size="lg" className="w-full" onClick={handleGenerate} disabled={isGenerating}>
            {isGenerating ? (
              <><RefreshCw className="w-5 h-5 animate-spin" />{isFashionNews ? 'Pulling articles...' : 'Generating with AI...'}</>
            ) : (
              <><Sparkles className="w-5 h-5" />{isFashionNews ? `Pull Latest ${selectedTemplate?.itemCount || 5} Articles` : 'Generate Content'}</>
            )}
          </Button>

          {selectedTemplate && (
            <p className="text-xs text-muted-foreground text-center">
              Using template: <strong>{selectedTemplate.name}</strong> with your custom prompts
            </p>
          )}
        </CardContent>
      </Card>

      {/* Template Preview */}
      <Card variant="glow" className="animate-fade-in animation-delay-100">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-accent" />
            What Will Be Generated
          </CardTitle>
          <CardDescription>
            Preview of the post structure based on your template
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {selectedTemplate ? (
            <div className="space-y-4 text-sm">
              <div className="p-3 rounded-md bg-muted/50 border border-border/50">
                <h4 className="font-semibold mb-1">1. Title</h4>
                <p className="text-muted-foreground">SEO title for "{topic || 'your topic'}"</p>
              </div>
              
              <div className="p-3 rounded-md bg-muted/50 border border-border/50">
                <h4 className="font-semibold mb-1">2. Feature Image</h4>
                <p className="text-muted-foreground">
                  {selectedTemplate.type === 'infolist' ? 'Google/Bing image search' : 'Placeholder (upload your own)'}
                </p>
              </div>
              
              <div className="p-3 rounded-md bg-muted/50 border border-border/50">
                <h4 className="font-semibold mb-1">3. Intro Paragraphs</h4>
                <p className="text-muted-foreground">2 paragraphs using your intro prompt</p>
                <p className="text-xs text-primary mt-1">Tone: {selectedTemplate.tone}</p>
              </div>

              {selectedTemplate.type === 'infolist' ? (
                <>
                  <div className="p-3 rounded-md bg-muted/50 border border-border/50">
                    <h4 className="font-semibold mb-1">4. Table of Contents</h4>
                    <p className="text-muted-foreground">Auto-generated from list items</p>
                  </div>
                  <div className="p-3 rounded-md bg-muted/50 border border-border/50">
                    <h4 className="font-semibold mb-1">5. List Items (×{Math.min(parseInt(itemCount) || 10, 20)})</h4>
                    <ul className="text-muted-foreground space-y-1 ml-4 list-disc">
                      <li>Numbered heading + item name</li>
                      <li>Screenshot/image from web</li>
                      <li>Detailed description paragraphs</li>
                      <li>Features bullet list</li>
                      <li>Pricing information</li>
                    </ul>
                  </div>
                  <div className="p-3 rounded-md bg-muted/50 border border-border/50">
                    <h4 className="font-semibold mb-1">6. FAQ Section</h4>
                    <p className="text-muted-foreground">AI-generated frequently asked questions</p>
                  </div>
                  <div className="p-3 rounded-md bg-muted/50 border border-border/50">
                    <h4 className="font-semibold mb-1">7. Conclusion</h4>
                    <p className="text-muted-foreground">AI-generated closing paragraph</p>
                  </div>
                </>
              ) : (
                <>
                  <div className="p-3 rounded-md bg-muted/50 border border-border/50">
                    <h4 className="font-semibold mb-1">4. Product Blocks (×{Math.min(parseInt(itemCount) || 10, 10)})</h4>
                    <ul className="text-muted-foreground space-y-1 ml-4 list-disc">
                      <li>Product title from Amazon</li>
                      {selectedTemplate.includeImages && <li>Product image (left)</li>}
                      <li>AI description using your product prompt (right)</li>
                      <li>Price from Amazon</li>
                      {selectedTemplate.includeAffiliateLinks && <li>Affiliate link</li>}
                    </ul>
                  </div>
                  <div className="p-3 rounded-md bg-muted/50 border border-border/50">
                    <h4 className="font-semibold mb-1">5. Conclusion</h4>
                    <p className="text-muted-foreground">AI-generated summary</p>
                  </div>
                </>
              )}
            </div>
          ) : (
            <p className="text-muted-foreground">Select a template to see the post structure</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
