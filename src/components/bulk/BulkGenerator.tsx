import { useState } from 'react';
import { FileStack, Plus, Trash2, Play, Clock, Sparkles, Globe, LayoutTemplate } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { useAppStore } from '@/stores/appStore';
import { useToast } from '@/hooks/use-toast';
import type { AIProvider, MistralModel, GeminiModel } from '@/types';

const mistralModels = [
  { value: 'mistral-large-latest', label: 'Mistral Large' },
  { value: 'mistral-small-latest', label: 'Mistral Small' },
  { value: 'open-mistral-nemo', label: 'Mistral Nemo' },
];

const geminiModels = [
  { value: 'gemini-1.5-flash', label: 'Gemini 1.5 Flash' },
  { value: 'gemini-1.5-pro', label: 'Gemini 1.5 Pro' },
];

export function BulkGenerator() {
  const { aiSettings, wordpressConfig, templates, addPost, isGenerating, setIsGenerating } = useAppStore();
  const { toast } = useToast();
  
  const [topics, setTopics] = useState<string[]>(['']);
  const [selectedSiteId, setSelectedSiteId] = useState<string>(wordpressConfig?.defaultSiteId || '');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(templates?.[0]?.id || '');
  const [provider, setProvider] = useState<AIProvider>(aiSettings.defaultProvider);
  const [model, setModel] = useState<string>(provider === 'mistral' ? aiSettings.defaultMistralModel : aiSettings.defaultGeminiModel);
  const [scheduleInterval, setScheduleInterval] = useState('60');
  const [useSchedule, setUseSchedule] = useState(false);

  const selectedSite = wordpressConfig?.sites?.find(s => s.id === selectedSiteId);
  const selectedTemplate = templates?.find(t => t.id === selectedTemplateId);

  const addTopic = () => {
    if (topics.length < 20) {
      setTopics([...topics, '']);
    }
  };

  const removeTopic = (index: number) => {
    setTopics(topics.filter((_, i) => i !== index));
  };

  const updateTopic = (index: number, value: string) => {
    const newTopics = [...topics];
    newTopics[index] = value;
    setTopics(newTopics);
  };

  const handleProviderChange = (newProvider: AIProvider) => {
    setProvider(newProvider);
    setModel(newProvider === 'mistral' ? 'mistral-large-latest' : 'gemini-1.5-flash');
  };

  const handleBulkGenerate = async () => {
    const validTopics = topics.filter(t => t.trim());
    
    if (validTopics.length === 0) {
      toast({
        title: 'No topics',
        description: 'Please add at least one topic.',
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
    toast({
      title: 'Bulk generation started',
      description: `Generating ${validTopics.length} posts for ${selectedSite?.name}...`,
    });

    // Create placeholder posts
    const interval = parseInt(scheduleInterval);
    validTopics.forEach((topic, index) => {
      const scheduledTime = useSchedule
        ? new Date(Date.now() + (index * interval * 60 * 1000))
        : undefined;

      setTimeout(() => {
        const post = {
          id: crypto.randomUUID(),
          title: `Best ${topic} in ${new Date().getFullYear()}`,
          content: generateBulkContent(topic),
          excerpt: `A comprehensive guide to ${topic.toLowerCase()}...`,
          keywords: topic.split(' ').filter(Boolean),
          status: useSchedule ? 'scheduled' as const : 'ready' as const,
          scheduledTime,
          aiProvider: provider,
          aiModel: model,
          createdAt: new Date(),
        };

        addPost(post);

        if (index === validTopics.length - 1) {
          setIsGenerating(false);
          toast({
            title: 'Bulk generation complete!',
            description: `${validTopics.length} posts have been created.`,
          });
        }
      }, (index + 1) * 1000);
    });
  };

  const models = provider === 'mistral' ? mistralModels : geminiModels;

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Topics List */}
        <Card variant="glow" className="lg:col-span-2 animate-fade-in">
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <FileStack className="w-5 h-5 text-primary" />
                  Bulk Topics
                </CardTitle>
                <CardDescription>
                  Add up to 20 topics for bulk generation
                </CardDescription>
              </div>
              <Badge variant="secondary">
                {topics.filter(t => t.trim()).length} / 20
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {topics.map((topic, index) => (
              <div key={index} className="flex gap-2 animate-fade-in" style={{ animationDelay: `${index * 50}ms` }}>
                <div className="flex items-center justify-center w-8 h-10 rounded-lg bg-secondary text-sm font-medium">
                  {index + 1}
                </div>
                <Input
                  placeholder={`Topic ${index + 1} (e.g., Gift Ideas for Mom)`}
                  value={topic}
                  onChange={(e) => updateTopic(index, e.target.value)}
                  className="bg-input flex-1"
                />
                {topics.length > 1 && (
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => removeTopic(index)}
                  >
                    <Trash2 className="w-4 h-4 text-destructive" />
                  </Button>
                )}
              </div>
            ))}
            
            {topics.length < 20 && (
              <Button
                variant="outline"
                onClick={addTopic}
                className="w-full mt-4"
              >
                <Plus className="w-4 h-4 mr-2" />
                Add Topic
              </Button>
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
                        {site.name}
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
                  <Label>Schedule Posts</Label>
                  <p className="text-xs text-muted-foreground mt-1">
                    Publish at intervals
                  </p>
                </div>
                <Switch
                  checked={useSchedule}
                  onCheckedChange={setUseSchedule}
                />
              </div>

              {useSchedule && (
                <div className="space-y-2 animate-fade-in">
                  <Label>Interval (minutes)</Label>
                  <Select value={scheduleInterval} onValueChange={setScheduleInterval}>
                    <SelectTrigger className="bg-input">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="30">30 minutes</SelectItem>
                      <SelectItem value="60">1 hour</SelectItem>
                      <SelectItem value="120">2 hours</SelectItem>
                      <SelectItem value="180">3 hours</SelectItem>
                      <SelectItem value="360">6 hours</SelectItem>
                      <SelectItem value="720">12 hours</SelectItem>
                      <SelectItem value="1440">24 hours</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>

            <Button
              variant="gradient"
              size="lg"
              className="w-full"
              onClick={handleBulkGenerate}
              disabled={isGenerating}
            >
              {isGenerating ? (
                <>
                  <Clock className="w-5 h-5 animate-spin" />
                  Generating...
                </>
              ) : (
                <>
                  <Play className="w-5 h-5" />
                  Generate All
                </>
              )}
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function generateBulkContent(topic: string) {
  return `# Best ${topic} in ${new Date().getFullYear()}

Finding the perfect ${topic.toLowerCase()} can be challenging. This comprehensive guide will help you discover the best options available.

## Introduction

When it comes to ${topic.toLowerCase()}, quality matters. We've researched and compiled the top recommendations to save you time and effort.

## Our Top Picks

### 1. Premium Option
An excellent choice for those who want the best quality...

### 2. Budget-Friendly Pick
Great value without compromising on essential features...

### 3. Most Popular
The crowd favorite that consistently delivers...

## Conclusion

Choosing the right ${topic.toLowerCase()} depends on your specific needs and budget. We hope this guide helps you make an informed decision.`;
}
