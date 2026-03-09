import { useState } from 'react';
import { Sparkles, Key, Eye, EyeOff, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAppStore } from '@/stores/appStore';
import { useToast } from '@/hooks/use-toast';
import type { AIProvider, MistralModel, GeminiModel, DeepSeekModel } from '@/types';

const mistralModels = [
  { value: 'mistral-large-2512', label: 'Mistral Large 3 v25.12 (Most Capable)' },
  { value: 'mistral-large-latest', label: 'Mistral Large (Latest)' },
  { value: 'mistral-small-latest', label: 'Mistral Small (Fast & Efficient)' },
  { value: 'open-mistral-nemo', label: 'Mistral Nemo (12B Open Weight)' },
  { value: 'codestral-latest', label: 'Codestral (Code Focused)' },
  { value: 'ministral-3b-latest', label: 'Ministral 3B (Latest)' },
];

const geminiModels = [
  { value: 'gemini-1.5-flash', label: 'Gemini 1.5 Flash (Free & Fast)' },
  { value: 'gemini-1.5-pro', label: 'Gemini 1.5 Pro (Most Capable)' },
  { value: 'gemini-1.0-pro', label: 'Gemini 1.0 Pro (Stable)' },
];

const deepseekModels = [
  { value: 'deepseek-chat', label: 'DeepSeek V3 (Chat)' },
  { value: 'deepseek-reasoner', label: 'DeepSeek R1 (Reasoner)' },
];

export function AISettings() {
  const { aiSettings, setAISettings } = useAppStore();
  const { toast } = useToast();
  
  const [showMistralKey, setShowMistralKey] = useState(false);
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [showDeepseekKey, setShowDeepseekKey] = useState(false);
  const [mistralKey, setMistralKey] = useState(aiSettings.mistralApiKey);
  const [geminiKey, setGeminiKey] = useState(aiSettings.geminiApiKey);
  const [deepseekKey, setDeepseekKey] = useState(aiSettings.deepseekApiKey);

  const handleSave = () => {
    setAISettings({
      mistralApiKey: mistralKey,
      geminiApiKey: geminiKey,
      deepseekApiKey: deepseekKey,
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

      {/* Google Gemini */}
      <Card variant="glow" className="animate-fade-in" style={{ animationDelay: '100ms' }}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-warning/20 flex items-center justify-center">🌟</div>
            Google Gemini
            <span className="ml-2 text-xs bg-success/20 text-success px-2 py-0.5 rounded-full">Free Tier</span>
          </CardTitle>
          <CardDescription>Configure your Google Gemini API key for free AI content generation</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="geminiKey">API Key</Label>
              {geminiKey && (<span className="flex items-center gap-1 text-xs text-success"><CheckCircle2 className="w-3 h-3" />Configured</span>)}
            </div>
            <div className="relative">
              <Input id="geminiKey" type={showGeminiKey ? 'text' : 'password'} placeholder="Enter your Gemini API key" value={geminiKey} onChange={(e) => setGeminiKey(e.target.value)} className="bg-input pr-10" />
              <Button type="button" variant="ghost" size="icon" className="absolute right-0 top-0 h-full px-3 hover:bg-transparent" onClick={() => setShowGeminiKey(!showGeminiKey)}>
                {showGeminiKey ? <EyeOff className="w-4 h-4 text-muted-foreground" /> : <Eye className="w-4 h-4 text-muted-foreground" />}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">Get your free API key from{' '}<a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">Google AI Studio</a></p>
          </div>

          <div className="space-y-2">
            <Label>Default Model</Label>
            <Select value={aiSettings.defaultGeminiModel} onValueChange={(v) => setAISettings({ defaultGeminiModel: v as GeminiModel })}>
              <SelectTrigger className="bg-input"><SelectValue /></SelectTrigger>
              <SelectContent>{geminiModels.map((model) => (<SelectItem key={model.value} value={model.value}>{model.label}</SelectItem>))}</SelectContent>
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

      {/* Default Provider */}
      <Card className="animate-fade-in" style={{ animationDelay: '200ms' }}>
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
                <SelectItem value="gemini">🌟 Google Gemini (Free)</SelectItem>
                <SelectItem value="deepseek">🐋 DeepSeek AI</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button variant="gradient" size="lg" className="w-full" onClick={handleSave}><Key className="w-5 h-5" />Save API Keys</Button>
        </CardContent>
      </Card>
    </div>
  );
}
