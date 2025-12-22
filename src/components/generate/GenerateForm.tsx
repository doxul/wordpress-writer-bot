import { useState, useEffect } from 'react';
import { Sparkles, Wand2, RefreshCw, Globe, LayoutTemplate, Tags } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAppStore } from '@/stores/appStore';
import { useToast } from '@/hooks/use-toast';
import type { AIProvider, MistralModel, GeminiModel, GeneratedPost } from '@/types';

const mistralModels: { value: MistralModel; label: string }[] = [
  { value: 'mistral-large-latest', label: 'Mistral Large (Latest)' },
  { value: 'mistral-small-latest', label: 'Mistral Small (Latest)' },
  { value: 'open-mistral-nemo', label: 'Mistral Nemo' },
  { value: 'codestral-latest', label: 'Codestral (Latest)' },
];

const geminiModels: { value: GeminiModel; label: string }[] = [
  { value: 'gemini-1.5-flash', label: 'Gemini 1.5 Flash (Free)' },
  { value: 'gemini-1.5-pro', label: 'Gemini 1.5 Pro' },
  { value: 'gemini-1.0-pro', label: 'Gemini 1.0 Pro' },
];

export function GenerateForm() {
  const { aiSettings, wordpressConfig, templates, topics, addPost, isGenerating, setIsGenerating } = useAppStore();
  const { toast } = useToast();
  
  const [topic, setTopic] = useState('');
  const [keywords, setKeywords] = useState('');
  const [selectedTopicId, setSelectedTopicId] = useState<string>('');
  const [selectedSiteId, setSelectedSiteId] = useState<string>(wordpressConfig?.defaultSiteId || '');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(templates?.[0]?.id || '');
  const [provider, setProvider] = useState<AIProvider>(aiSettings.defaultProvider);
  const [mistralModel, setMistralModel] = useState<MistralModel>(aiSettings.defaultMistralModel);
  const [geminiModel, setGeminiModel] = useState<GeminiModel>(aiSettings.defaultGeminiModel);
  const [itemCount, setItemCount] = useState('10');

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

  const handleGenerate = async () => {
    if (!topic.trim()) {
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

    if (!selectedTemplateId) {
      toast({
        title: 'Template required',
        description: 'Please select a content template.',
        variant: 'destructive',
      });
      return;
    }

    const apiKey = provider === 'mistral' ? aiSettings.mistralApiKey : aiSettings.geminiApiKey;
    if (!apiKey) {
      toast({
        title: 'API Key required',
        description: `Please add your ${provider === 'mistral' ? 'Mistral' : 'Google Gemini'} API key in Settings.`,
        variant: 'destructive',
      });
      return;
    }

    setIsGenerating(true);

    // Create a placeholder post
    const newPost: Omit<GeneratedPost, 'id' | 'createdAt'> = {
      title: `Generating: ${topic}...`,
      content: '',
      excerpt: '',
      keywords: keywords.split(',').map(k => k.trim()).filter(Boolean),
      status: 'generating',
      aiProvider: provider,
      aiModel: provider === 'mistral' ? mistralModel : geminiModel,
    };

    await addPost(newPost);

    // Simulate AI generation (will be replaced with real API calls)
    setTimeout(() => {
      const generatedContent = generateMockContent(topic, selectedTemplate?.type || 'listicle', parseInt(itemCount));
      
      const posts = useAppStore.getState().posts;
      const generatingPost = posts.find(p => p.status === 'generating');
      if (generatingPost) {
        useAppStore.getState().updatePost(generatingPost.id, {
          title: generatedContent.title,
          content: generatedContent.content,
          excerpt: generatedContent.excerpt,
          status: 'ready',
        });
      }

      setIsGenerating(false);
      toast({
        title: 'Content generated!',
        description: `Your blog post is ready for review. Target: ${selectedSite?.name}`,
      });
    }, 3000);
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
            Enter your topic and let AI create engaging content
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

          <div className="space-y-2">
            <Label htmlFor="topic">Topic / Title Idea</Label>
            <Input
              id="topic"
              placeholder="e.g., Best Gift Ideas for 90 Year Old Man"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              className="bg-input"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="keywords">Keywords (comma separated)</Label>
            <Input
              id="keywords"
              placeholder="e.g., gift ideas, elderly, birthday, presents"
              value={keywords}
              onChange={(e) => setKeywords(e.target.value)}
              className="bg-input"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="itemCount">Number of Items</Label>
            <Input
              id="itemCount"
              type="number"
              min="5"
              max="25"
              value={itemCount}
              onChange={(e) => setItemCount(e.target.value)}
              className="bg-input"
            />
          </div>
        </CardContent>
      </Card>

      {/* AI Settings */}
      <Card variant="glow" className="animate-fade-in animation-delay-100">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-accent" />
            AI Configuration
          </CardTitle>
          <CardDescription>
            Select your AI provider and model
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-2">
            <Label>AI Provider</Label>
            <Select value={provider} onValueChange={(v) => setProvider(v as AIProvider)}>
              <SelectTrigger className="bg-input">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="mistral">
                  <span className="flex items-center gap-2">
                    🔷 Mistral AI
                  </span>
                </SelectItem>
                <SelectItem value="gemini">
                  <span className="flex items-center gap-2">
                    🌟 Google Gemini (Free)
                  </span>
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          {provider === 'mistral' && (
            <div className="space-y-2">
              <Label>Mistral Model</Label>
              <Select value={mistralModel} onValueChange={(v) => setMistralModel(v as MistralModel)}>
                <SelectTrigger className="bg-input">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {mistralModels.map((model) => (
                    <SelectItem key={model.value} value={model.value}>
                      {model.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {provider === 'gemini' && (
            <div className="space-y-2">
              <Label>Gemini Model</Label>
              <Select value={geminiModel} onValueChange={(v) => setGeminiModel(v as GeminiModel)}>
                <SelectTrigger className="bg-input">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {geminiModels.map((model) => (
                    <SelectItem key={model.value} value={model.value}>
                      {model.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <Button 
            variant="gradient" 
            size="lg" 
            className="w-full"
            onClick={handleGenerate}
            disabled={isGenerating}
          >
            {isGenerating ? (
              <>
                <RefreshCw className="w-5 h-5 animate-spin" />
                Generating...
              </>
            ) : (
              <>
                <Sparkles className="w-5 h-5" />
                Generate Content
              </>
            )}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

// Mock content generator (will be replaced with real AI API calls)
function generateMockContent(topic: string, type: string, itemCount: number) {
  const title = `Best ${topic} in ${new Date().getFullYear()}`;
  const intro = `When it comes to ${topic.toLowerCase()}, finding the perfect option can be challenging. I've spent countless hours researching and testing to bring you this comprehensive guide. Here are the top picks that actually deliver on their promises.`;
  
  let items = '';
  for (let i = 1; i <= itemCount; i++) {
    items += `\n### ${i}. Item ${i} for ${topic}\n\nThis is an excellent choice because it offers great value and quality. Many users have praised its durability and effectiveness. It's perfect for those looking for a reliable option.\n\n**Why we love it:**\n- High quality materials\n- Excellent reviews\n- Great value for money\n\n[Buy on Amazon](#)\n`;
  }

  const conclusion = `\n## Final Thoughts\n\nFinding the right ${topic.toLowerCase()} doesn't have to be overwhelming. Each option on this list has been carefully vetted to ensure you're getting the best possible choice. Whether you prioritize quality, value, or specific features, there's something here for everyone.`;

  return {
    title,
    content: `${intro}\n\n## Top ${itemCount} ${topic}\n${items}${conclusion}`,
    excerpt: intro.substring(0, 160) + '...',
  };
}
