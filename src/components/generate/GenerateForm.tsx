import { useState } from 'react';
import { Sparkles, Wand2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAppStore } from '@/stores/appStore';
import { useToast } from '@/hooks/use-toast';
import type { AIProvider, MistralModel, GeminiModel, GeneratedPost, ContentTemplate } from '@/types';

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

const contentTypes = [
  { value: 'listicle', label: 'Listicle (Gift Guide Style)' },
  { value: 'howto', label: 'How-To Guide' },
  { value: 'review', label: 'Product Review' },
  { value: 'comparison', label: 'Comparison Article' },
];

export function GenerateForm() {
  const { aiSettings, addPost, isGenerating, setIsGenerating } = useAppStore();
  const { toast } = useToast();
  
  const [topic, setTopic] = useState('');
  const [keywords, setKeywords] = useState('');
  const [provider, setProvider] = useState<AIProvider>(aiSettings.defaultProvider);
  const [mistralModel, setMistralModel] = useState<MistralModel>(aiSettings.defaultMistralModel);
  const [geminiModel, setGeminiModel] = useState<GeminiModel>(aiSettings.defaultGeminiModel);
  const [contentType, setContentType] = useState<ContentTemplate['type']>('listicle');
  const [itemCount, setItemCount] = useState('10');

  const handleGenerate = async () => {
    if (!topic.trim()) {
      toast({
        title: 'Topic required',
        description: 'Please enter a topic for your blog post.',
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
    const newPost: GeneratedPost = {
      id: crypto.randomUUID(),
      title: `Generating: ${topic}...`,
      content: '',
      excerpt: '',
      keywords: keywords.split(',').map(k => k.trim()).filter(Boolean),
      status: 'generating',
      aiProvider: provider,
      aiModel: provider === 'mistral' ? mistralModel : geminiModel,
      createdAt: new Date(),
    };

    addPost(newPost);

    // Simulate AI generation (will be replaced with real API calls)
    setTimeout(() => {
      const generatedContent = generateMockContent(topic, contentType, parseInt(itemCount));
      
      useAppStore.getState().updatePost(newPost.id, {
        title: generatedContent.title,
        content: generatedContent.content,
        excerpt: generatedContent.excerpt,
        status: 'ready',
      });

      setIsGenerating(false);
      toast({
        title: 'Content generated!',
        description: 'Your blog post is ready for review.',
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

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Content Type</Label>
              <Select value={contentType} onValueChange={(v) => setContentType(v as ContentTemplate['type'])}>
                <SelectTrigger className="bg-input">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {contentTypes.map((type) => (
                    <SelectItem key={type.value} value={type.value}>
                      {type.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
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
