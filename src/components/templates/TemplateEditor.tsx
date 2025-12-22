import { useState, useEffect } from 'react';
import { Save, X, Info } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useToast } from '@/hooks/use-toast';
import type { ContentTemplate } from '@/types';

interface TemplateEditorProps {
  template?: ContentTemplate | null;
  onSave: (template: Omit<ContentTemplate, 'id'>) => void;
  onCancel: () => void;
}

const defaultIntroPrompt = `Write an engaging introduction for a listicle article about {{TOPIC}}.

Structure:
- Paragraph 1: Hook that captures attention + brief context about why this topic matters
- Paragraph 2: Preview of what readers will discover + value proposition

Requirements:
- 2 paragraphs total
- Friendly and helpful tone
- Include relevant keywords naturally
- Make it compelling for the target audience`;

const defaultProductPrompt = `Write a compelling product description for "{{PRODUCT_TITLE}}" in a listicle article about {{TOPIC}}.

Structure:
- 2-3 sentences highlighting the key benefit and why it's great for the topic
- Mention 1-2 standout features
- Include who this product is best for

Requirements:
- Keep it concise (50-80 words)
- Friendly and informative tone
- Focus on benefits, not just features
- Natural transition to the affiliate link`;

export function TemplateEditor({ template, onSave, onCancel }: TemplateEditorProps) {
  const { toast } = useToast();
  const [name, setName] = useState('');
  const [type, setType] = useState<ContentTemplate['type']>('listicle');
  const [description, setDescription] = useState('');
  const [itemCount, setItemCount] = useState(10);
  const [includeImages, setIncludeImages] = useState(true);
  const [includeAffiliateLinks, setIncludeAffiliateLinks] = useState(true);
  const [tone, setTone] = useState<ContentTemplate['tone']>('friendly');
  const [introPrompt, setIntroPrompt] = useState(defaultIntroPrompt);
  const [productPrompt, setProductPrompt] = useState(defaultProductPrompt);

  useEffect(() => {
    if (template) {
      setName(template.name);
      setType(template.type);
      setDescription(template.description || '');
      setItemCount(template.itemCount);
      setIncludeImages(template.includeImages);
      setIncludeAffiliateLinks(template.includeAffiliateLinks);
      setTone(template.tone);
      setIntroPrompt(template.introPrompt || defaultIntroPrompt);
      setProductPrompt(template.productPrompt || defaultProductPrompt);
    }
  }, [template]);

  const handleSave = () => {
    if (!name.trim()) {
      toast({ title: 'Please enter a template name', variant: 'destructive' });
      return;
    }

    onSave({
      name: name.trim(),
      type,
      description: description.trim(),
      itemCount,
      includeImages,
      includeAffiliateLinks,
      tone,
      introPrompt: introPrompt.trim(),
      productPrompt: productPrompt.trim(),
    });
  };

  return (
    <TooltipProvider>
      <div className="space-y-6">
        <Card className="animate-fade-in">
          <CardHeader>
            <CardTitle>{template ? 'Edit Template' : 'New Template'}</CardTitle>
            <CardDescription>
              Configure the template settings and AI prompts for generating content
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {/* Basic Settings */}
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="name">Template Name</Label>
                <Input
                  id="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Listicle Products Template"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="type">Template Type</Label>
                <Select value={type} onValueChange={(v) => setType(v as ContentTemplate['type'])}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="listicle">Listicle</SelectItem>
                    <SelectItem value="howto">How-To Guide</SelectItem>
                    <SelectItem value="review">Product Review</SelectItem>
                    <SelectItem value="comparison">Comparison</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="description">Description</Label>
              <Input
                id="description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Brief description of this template"
              />
            </div>

            <div className="grid gap-4 md:grid-cols-3">
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Label htmlFor="itemCount">Number of Products</Label>
                  <Tooltip>
                    <TooltipTrigger>
                      <Info className="w-4 h-4 text-muted-foreground" />
                    </TooltipTrigger>
                    <TooltipContent>
                      <p>How many Amazon products to include (max 10)</p>
                    </TooltipContent>
                  </Tooltip>
                </div>
                <Input
                  id="itemCount"
                  type="number"
                  min={1}
                  max={10}
                  value={itemCount}
                  onChange={(e) => setItemCount(Math.min(10, parseInt(e.target.value) || 10))}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="tone">Tone</Label>
                <Select value={tone} onValueChange={(v) => setTone(v as ContentTemplate['tone'])}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="professional">Professional</SelectItem>
                    <SelectItem value="casual">Casual</SelectItem>
                    <SelectItem value="friendly">Friendly</SelectItem>
                    <SelectItem value="authoritative">Authoritative</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex gap-6">
              <div className="flex items-center gap-2">
                <Switch
                  id="includeImages"
                  checked={includeImages}
                  onCheckedChange={setIncludeImages}
                />
                <Label htmlFor="includeImages">Include Product Images</Label>
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  id="includeAffiliateLinks"
                  checked={includeAffiliateLinks}
                  onCheckedChange={setIncludeAffiliateLinks}
                />
                <Label htmlFor="includeAffiliateLinks">Include Affiliate Links</Label>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Post Structure Info */}
        <Card className="animate-fade-in border-primary/20 bg-primary/5" style={{ animationDelay: '50ms' }}>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Info className="w-4 h-4" />
              Post Structure
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ol className="text-sm text-muted-foreground space-y-2 list-decimal list-inside">
              <li><strong>Title</strong> — Picked from your saved Topics</li>
              <li><strong>Feature Image</strong> — Placeholder (upload your own)</li>
              <li><strong>Intro Paragraphs</strong> — AI-generated using your intro prompt</li>
              <li><strong>Product Blocks (×{itemCount})</strong> — Fetched from Amazon search:
                <ul className="ml-6 mt-1 space-y-1 list-disc">
                  <li>Product title (from Amazon)</li>
                  <li>Product image (left) + Description (right)</li>
                  <li>Affiliate link button</li>
                </ul>
              </li>
            </ol>
          </CardContent>
        </Card>

        {/* Intro Prompt */}
        <Card className="animate-fade-in" style={{ animationDelay: '100ms' }}>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle>Intro Paragraphs Prompt</CardTitle>
                <CardDescription>
                  Instructions for generating the introduction (2 paragraphs)
                </CardDescription>
              </div>
              <Tooltip>
                <TooltipTrigger>
                  <Info className="w-4 h-4 text-muted-foreground" />
                </TooltipTrigger>
                <TooltipContent className="max-w-xs">
                  <p>Use <code className="bg-muted px-1 rounded">{'{{TOPIC}}'}</code> as a placeholder for the topic title</p>
                </TooltipContent>
              </Tooltip>
            </div>
          </CardHeader>
          <CardContent>
            <Textarea
              value={introPrompt}
              onChange={(e) => setIntroPrompt(e.target.value)}
              placeholder="Enter the prompt for generating intro content..."
              className="min-h-[180px] font-mono text-sm"
            />
          </CardContent>
        </Card>

        {/* Product Description Prompt */}
        <Card className="animate-fade-in" style={{ animationDelay: '200ms' }}>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle>Product Description Prompt</CardTitle>
                <CardDescription>
                  Instructions for generating each product description
                </CardDescription>
              </div>
              <Tooltip>
                <TooltipTrigger>
                  <Info className="w-4 h-4 text-muted-foreground" />
                </TooltipTrigger>
                <TooltipContent className="max-w-xs">
                  <p>Available placeholders:</p>
                  <ul className="mt-1 space-y-1">
                    <li><code className="bg-muted px-1 rounded">{'{{TOPIC}}'}</code> — Topic title</li>
                    <li><code className="bg-muted px-1 rounded">{'{{PRODUCT_TITLE}}'}</code> — Amazon product name</li>
                  </ul>
                </TooltipContent>
              </Tooltip>
            </div>
          </CardHeader>
          <CardContent>
            <Textarea
              value={productPrompt}
              onChange={(e) => setProductPrompt(e.target.value)}
              placeholder="Enter the prompt for generating product descriptions..."
              className="min-h-[180px] font-mono text-sm"
            />
          </CardContent>
        </Card>

        {/* Actions */}
        <div className="flex gap-3 justify-end">
          <Button variant="outline" onClick={onCancel}>
            <X className="w-4 h-4 mr-2" />
            Cancel
          </Button>
          <Button variant="gradient" onClick={handleSave}>
            <Save className="w-4 h-4 mr-2" />
            Save Template
          </Button>
        </div>
      </div>
    </TooltipProvider>
  );
}
