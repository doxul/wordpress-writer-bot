import { useState } from 'react';
import { Sparkles, Key, Eye, EyeOff, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAppStore } from '@/stores/appStore';
import { useToast } from '@/hooks/use-toast';
import { Textarea } from '@/components/ui/textarea';
import type { AIProvider, MistralModel, ClaudeModel, DeepSeekModel, PerplexityModel, OpenAIModel } from '@/types';

const mistralModels = [
  { value: 'mistral-large-2512', label: 'Mistral Large 3 v25.12 (Most Capable)' },
  { value: 'mistral-large-latest', label: 'Mistral Large (Latest)' },
  { value: 'mistral-small-latest', label: 'Mistral Small (Fast & Efficient)' },
  { value: 'open-mistral-nemo', label: 'Mistral Nemo (12B Open Weight)' },
  { value: 'codestral-latest', label: 'Codestral (Code Focused)' },
  { value: 'ministral-3b-latest', label: 'Ministral 3B (Latest)' },
];

const claudeModels = [
  { value: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4 (Balanced)' },
  { value: 'claude-opus-4-20250514', label: 'Claude Opus 4 (Most Capable)' },
  { value: 'claude-haiku-4-5-20251001', label: 'Claude Haiku 4.5 (Fast & Cheap)' },
  { value: 'claude-3-5-sonnet-20241022', label: 'Claude 3.5 Sonnet (Previous Gen)' },
];

const deepseekModels = [
  { value: 'deepseek-chat', label: 'DeepSeek V3 (Chat)' },
  { value: 'deepseek-reasoner', label: 'DeepSeek R1 (Reasoner)' },
  { value: 'deepseek-v4-flash', label: 'DeepSeek V4 Flash (Fast)' },
];

const perplexityModels = [
  { value: 'sonar', label: 'Sonar (Fast Web Search)' },
  { value: 'sonar-pro', label: 'Sonar Pro (Multi-Step Reasoning)' },
];

const openaiModels = [
  { value: 'openai/gpt-5', label: 'GPT-5 (Most Capable)' },
  { value: 'openai/gpt-5-mini', label: 'GPT-5 Mini (Balanced)' },
  { value: 'openai/gpt-5-nano', label: 'GPT-5 Nano (Fastest)' },
  { value: 'openai/gpt-5.4', label: 'GPT-5.4 (Reasoning)' },
  { value: 'openai/gpt-5.4-mini', label: 'GPT-5.4 Mini' },
  { value: 'openai/gpt-5.5', label: 'GPT-5.5 (Latest)' },
];

export function AISettings() {
  const { aiSettings, setAISettings } = useAppStore();
  const { toast } = useToast();
  
  const [showMistralKey, setShowMistralKey] = useState(false);
  const [showClaudeKey, setShowClaudeKey] = useState(false);
  const [showDeepseekKey, setShowDeepseekKey] = useState(false);
  const [mistralKey, setMistralKey] = useState(aiSettings.mistralApiKey);
  const [claudeKey, setClaudeKey] = useState(aiSettings.claudeApiKey);
  const [deepseekKey, setDeepseekKey] = useState(aiSettings.deepseekApiKey);
  const [openaiKeysText, setOpenaiKeysText] = useState((aiSettings.openaiApiKeys || []).join('\n'));

  const parsedOpenaiKeys = openaiKeysText
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);

  const handleSave = () => {
    setAISettings({
      mistralApiKey: mistralKey,
      claudeApiKey: claudeKey,
      deepseekApiKey: deepseekKey,
      openaiApiKeys: parsedOpenaiKeys,
    });
    toast({
      title: 'Settings saved',
      description: 'Your AI settings have been updated.',
    });
  };

  return (
    <div className="space-y-6 max-w-2xl">
      {/* Mistral AI */}
      <Card variant="glow" className="animate-fade-in">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-primary/20 flex items-center justify-center">
              🔷
            </div>
            Mistral AI
          </CardTitle>
          <CardDescription>
            Configure your Mistral AI API key and default model
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="mistralKey">API Key</Label>
              {mistralKey && (
                <span className="flex items-center gap-1 text-xs text-success">
                  <CheckCircle2 className="w-3 h-3" />
                  Configured
                </span>
              )}
            </div>
            <div className="relative">
              <Input
                id="mistralKey"
                type={showMistralKey ? 'text' : 'password'}
                placeholder="Enter your Mistral API key"
                value={mistralKey}
                onChange={(e) => setMistralKey(e.target.value)}
                className="bg-input pr-10"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="absolute right-0 top-0 h-full px-3 hover:bg-transparent"
                onClick={() => setShowMistralKey(!showMistralKey)}
              >
                {showMistralKey ? (
                  <EyeOff className="w-4 h-4 text-muted-foreground" />
                ) : (
                  <Eye className="w-4 h-4 text-muted-foreground" />
                )}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Get your API key from{' '}
              <a href="https://console.mistral.ai/" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                console.mistral.ai
              </a>
            </p>
          </div>

          <div className="space-y-2">
            <Label>Default Model</Label>
            <Select
              value={aiSettings.defaultMistralModel}
              onValueChange={(v) => setAISettings({ defaultMistralModel: v as MistralModel })}
            >
              <SelectTrigger className="bg-input">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {mistralModels.map((model) => (
                  <SelectItem key={model.value} value={model.value}>{model.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* Anthropic Claude */}
      <Card variant="glow" className="animate-fade-in" style={{ animationDelay: '100ms' }}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-warning/20 flex items-center justify-center">🧠</div>
            Anthropic Claude
          </CardTitle>
          <CardDescription>Configure your Anthropic Claude API key and default model</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="claudeKey">API Key</Label>
              {claudeKey && (<span className="flex items-center gap-1 text-xs text-success"><CheckCircle2 className="w-3 h-3" />Configured</span>)}
            </div>
            <div className="relative">
              <Input id="claudeKey" type={showClaudeKey ? 'text' : 'password'} placeholder="Enter your Claude API key" value={claudeKey} onChange={(e) => setClaudeKey(e.target.value)} className="bg-input pr-10" />
              <Button type="button" variant="ghost" size="icon" className="absolute right-0 top-0 h-full px-3 hover:bg-transparent" onClick={() => setShowClaudeKey(!showClaudeKey)}>
                {showClaudeKey ? <EyeOff className="w-4 h-4 text-muted-foreground" /> : <Eye className="w-4 h-4 text-muted-foreground" />}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">Get your API key from{' '}<a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">console.anthropic.com</a></p>
          </div>

          <div className="space-y-2">
            <Label>Default Model</Label>
            <Select value={aiSettings.defaultClaudeModel} onValueChange={(v) => setAISettings({ defaultClaudeModel: v as ClaudeModel })}>
              <SelectTrigger className="bg-input"><SelectValue /></SelectTrigger>
              <SelectContent>{claudeModels.map((model) => (<SelectItem key={model.value} value={model.value}>{model.label}</SelectItem>))}</SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* DeepSeek */}
      <Card variant="glow" className="animate-fade-in" style={{ animationDelay: '150ms' }}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-accent/20 flex items-center justify-center">🐋</div>
            DeepSeek AI
          </CardTitle>
          <CardDescription>Configure your DeepSeek API key and default model</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="deepseekKey">API Key</Label>
              {deepseekKey && (<span className="flex items-center gap-1 text-xs text-success"><CheckCircle2 className="w-3 h-3" />Configured</span>)}
            </div>
            <div className="relative">
              <Input id="deepseekKey" type={showDeepseekKey ? 'text' : 'password'} placeholder="Enter your DeepSeek API key" value={deepseekKey} onChange={(e) => setDeepseekKey(e.target.value)} className="bg-input pr-10" />
              <Button type="button" variant="ghost" size="icon" className="absolute right-0 top-0 h-full px-3 hover:bg-transparent" onClick={() => setShowDeepseekKey(!showDeepseekKey)}>
                {showDeepseekKey ? <EyeOff className="w-4 h-4 text-muted-foreground" /> : <Eye className="w-4 h-4 text-muted-foreground" />}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">Get your API key from{' '}<a href="https://platform.deepseek.com/api_keys" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">platform.deepseek.com</a></p>
          </div>

          <div className="space-y-2">
            <Label>Default Model</Label>
            <Select value={aiSettings.defaultDeepSeekModel} onValueChange={(v) => setAISettings({ defaultDeepSeekModel: v as DeepSeekModel })}>
              <SelectTrigger className="bg-input"><SelectValue /></SelectTrigger>
              <SelectContent>{deepseekModels.map((model) => (<SelectItem key={model.value} value={model.value}>{model.label}</SelectItem>))}</SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* OpenAI */}
      <Card variant="glow" className="animate-fade-in" style={{ animationDelay: '175ms' }}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-success/20 flex items-center justify-center">🟢</div>
            OpenAI
          </CardTitle>
          <CardDescription>
            Paste multiple OpenAI API keys (one per line). Generations will rotate through them to spread load and avoid per-key rate limits.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="openaiKeys">API Keys (one per line)</Label>
              {parsedOpenaiKeys.length > 0 && (
                <span className="flex items-center gap-1 text-xs text-success">
                  <CheckCircle2 className="w-3 h-3" />
                  {parsedOpenaiKeys.length} key{parsedOpenaiKeys.length === 1 ? '' : 's'} configured
                </span>
              )}
            </div>
            <Textarea
              id="openaiKeys"
              placeholder={'sk-proj-...\nsk-proj-...\nsk-proj-...'}
              value={openaiKeysText}
              onChange={(e) => setOpenaiKeysText(e.target.value)}
              className="bg-input font-mono text-xs min-h-[120px]"
              rows={5}
            />
            <p className="text-xs text-muted-foreground">
              Get keys from{' '}
              <a href="https://platform.openai.com/api-keys" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                platform.openai.com
              </a>. Each line is treated as a separate key.
            </p>
          </div>

          <div className="space-y-2">
            <Label>Default Model</Label>
            <Select value={aiSettings.defaultOpenAIModel} onValueChange={(v) => setAISettings({ defaultOpenAIModel: v as OpenAIModel })}>
              <SelectTrigger className="bg-input"><SelectValue /></SelectTrigger>
              <SelectContent>{openaiModels.map((model) => (<SelectItem key={model.value} value={model.value}>{model.label}</SelectItem>))}</SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* Perplexity */}
      <Card variant="glow" className="animate-fade-in" style={{ animationDelay: '200ms' }}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-primary/20 flex items-center justify-center">🔍</div>
            Perplexity (Web Search)
          </CardTitle>
          <CardDescription>Perplexity Sonar generates content grounded in real-time web search. API key is managed via connector.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-2">
            <Label>Default Model</Label>
            <Select value={aiSettings.defaultPerplexityModel} onValueChange={(v) => setAISettings({ defaultPerplexityModel: v as PerplexityModel })}>
              <SelectTrigger className="bg-input"><SelectValue /></SelectTrigger>
              <SelectContent>{perplexityModels.map((model) => (<SelectItem key={model.value} value={model.value}>{model.label}</SelectItem>))}</SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* Default Provider */}
      <Card className="animate-fade-in" style={{ animationDelay: '250ms' }}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Sparkles className="w-5 h-5 text-accent" />Default Settings</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-2">
            <Label>Default AI Provider</Label>
            <Select value={aiSettings.defaultProvider} onValueChange={(v) => setAISettings({ defaultProvider: v as AIProvider })}>
              <SelectTrigger className="bg-input"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="mistral">🔷 Mistral AI</SelectItem>
                <SelectItem value="claude">🧠 Anthropic Claude</SelectItem>
                <SelectItem value="deepseek">🐋 DeepSeek AI</SelectItem>
                <SelectItem value="openai">🟢 OpenAI</SelectItem>
                <SelectItem value="perplexity">🔍 Perplexity (Web Search)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button variant="gradient" size="lg" className="w-full" onClick={handleSave}><Key className="w-5 h-5" />Save API Keys</Button>
        </CardContent>
      </Card>
    </div>
  );
}
