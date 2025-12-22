import { useState, useEffect } from 'react';
import { Save, X } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/hooks/use-toast';
import type { ContentTemplate } from '@/types';

interface TemplateEditorProps {
  template?: ContentTemplate | null;
  onSave: (template: Omit<ContentTemplate, 'id'>) => void;
  onCancel: () => void;
}

const defaultIntroPrompt = `Write an engaging introduction for a listicle article about [TOPIC]. 

Include:
- A hook that captures attention
- Brief context about why this topic matters
- A preview of what readers will discover
- 2-3 paragraphs total

Tone: Friendly and helpful`;

const defaultProductPrompt = `For each product in the listicle, write:

1. A compelling product heading (H3)
2. A brief introduction paragraph highlighting the key benefit
3. A detailed paragraph covering:
   - Main features and specifications
   - Who this product is best for
   - Any notable pros or considerations

End with a clear call-to-action for the affiliate link.

Tone: Informative yet conversational`;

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
    <div className="space-y-6">
      <Card className="animate-fade-in">
        <CardHeader>
          <CardTitle>{template ? 'Edit Template' : 'New Template'}</CardTitle>
          <CardDescription>
            Configure the template settings and AI prompts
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
              <Label htmlFor="itemCount">Number of Items</Label>
              <Input
                id="itemCount"
                type="number"
                min={1}
                max={50}
                value={itemCount}
                onChange={(e) => setItemCount(parseInt(e.target.value) || 10)}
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
              <Label htmlFor="includeImages">Include Images</Label>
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

      {/* Prompt Templates */}
      <Card className="animate-fade-in" style={{ animationDelay: '100ms' }}>
        <CardHeader>
          <CardTitle>Intro Prompt</CardTitle>
          <CardDescription>
            Instructions for generating the introduction paragraphs
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Textarea
            value={introPrompt}
            onChange={(e) => setIntroPrompt(e.target.value)}
            placeholder="Enter the prompt for generating intro content..."
            className="min-h-[200px] font-mono text-sm"
          />
        </CardContent>
      </Card>

      <Card className="animate-fade-in" style={{ animationDelay: '200ms' }}>
        <CardHeader>
          <CardTitle>Product Description Prompt</CardTitle>
          <CardDescription>
            Instructions for generating each product/item description
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Textarea
            value={productPrompt}
            onChange={(e) => setProductPrompt(e.target.value)}
            placeholder="Enter the prompt for generating product descriptions..."
            className="min-h-[200px] font-mono text-sm"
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
  );
}
