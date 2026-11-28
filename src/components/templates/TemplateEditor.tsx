import { useState, useEffect } from 'react';
import { Save, X, Info, Upload, ImageIcon } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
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

const defaultContentPrompt = `Write a comprehensive, informative blog article about {{TOPIC}}.

Structure:
- Engaging introduction that hooks the reader
- Well-organized body paragraphs with helpful information
- Use clear headings (H2, H3) to structure the content
- Thoughtful conclusion with key takeaways

Requirements:
- 800-1200 words
- Write in a friendly, conversational tone
- Include practical tips and actionable advice
- Use short paragraphs for easy reading`;

const defaultRecipePrompt = `Generate a complete recipe for {{TOPIC}} and return ONLY a valid JSON object (no markdown, no code fences) with this exact structure:
{
  "title": "Recipe display title",
  "description": "2-3 sentence description of the dish",
  "prepTime": "15 mins",
  "cookTime": "30 mins",
  "totalTime": "45 mins",
  "servings": "4",
  "calories": "350 kcal",
  "ingredientGroups": [
    { "heading": "For the Dough", "items": ["2 cups flour", "1 tsp salt"] },
    { "heading": "For the Sauce", "items": ["1 cup tomato sauce", "2 cloves garlic"] }
  ],
  "equipment": ["Mixing bowl", "Baking sheet", "Oven"],
  "instructions": [
    { "step": 1, "text": "Preheat oven to 425°F." },
    { "step": 2, "text": "Mix flour and salt in a bowl." }
  ],
  "nutrition": {
    "calories": "350",
    "totalFat": "12g",
    "saturatedFat": "5g",
    "cholesterol": "30mg",
    "sodium": "600mg",
    "totalCarbs": "45g",
    "dietaryFiber": "3g",
    "sugars": "5g",
    "protein": "15g"
  },
  "notes": "Tips: You can substitute whole wheat flour for a healthier option."
}`;

const defaultJokePrompt = `Write exactly 50 ORIGINAL short jokes about {{TOPIC}}. Output ONLY a JSON array of strings, no setup numbering, no markdown code fences, no commentary. Each string is one complete joke (setup + punchline together, max 280 chars). If you have already given me jokes earlier in this conversation, do NOT repeat any of them and do NOT rephrase them. If you genuinely cannot produce 50 more unique high-quality jokes about {{TOPIC}}, return the JSON literal "DONE" instead of an array.`;

const defaultFashionFeeds = [
  'https://www.vogue.com/feed/rss',
  'https://www.harpersbazaar.com/rss/all.xml/',
  'https://www.elle.com/rss/all.xml/',
  'https://wwd.com/feed/',
  'https://www.businessoffashion.com/arc/outboundfeeds/rss/',
  'https://www.theguardian.com/fashion/rss',
  'https://rss.nytimes.com/services/xml/rss/nyt/FashionandStyle.xml',
  'https://hypebeast.com/fashion/feed',
  'https://www.dazeddigital.com/rss',
];

const defaultRewritePrompt = `You are an opinionated fashion editor. Rewrite the news article below in your own editorial voice with added cultural commentary, context and a clear opinion. 600-900 words, SEO-friendly H2 subheadings, engaging intro hook, strong closing take. Do NOT copy sentences verbatim. Output clean HTML (no <html>/<body> wrapper, just article tags like <h2>, <p>, <ul>).

Original title: {title}
Original source: {source}
Original URL: {url}
Original content: {description}

Return ONLY a JSON object (no markdown fences) with this exact shape:
{"title": "punchy SEO title under 70 chars", "excerpt": "1-sentence summary under 160 chars", "content": "<p>...HTML body...</p>"}`;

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
  const [contentPrompt, setContentPrompt] = useState(defaultContentPrompt);
  const [recipePrompt, setRecipePrompt] = useState(defaultRecipePrompt);
  const [section1Prompt, setSection1Prompt] = useState('');
  const [section2Prompt, setSection2Prompt] = useState('');
  const [headingPrompt, setHeadingPrompt] = useState('');
  const [conclusionPrompt, setConclusionPrompt] = useState('');
  const [useCustomThemeColor, setUseCustomThemeColor] = useState(false);
  const [themeColor, setThemeColor] = useState('#6666AA');
  const [fontFamily, setFontFamily] = useState('Delius');
  const [useCustomTopImage, setUseCustomTopImage] = useState(false);
  const [customTopImageUrl, setCustomTopImageUrl] = useState('');
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [jokePrompt, setJokePrompt] = useState(defaultJokePrompt);
  const [rssFeeds, setRssFeeds] = useState<string>(defaultFashionFeeds.join('\n'));
  const [rewritePrompt, setRewritePrompt] = useState(defaultRewritePrompt);

  const isArticleType = type === 'article';
  const isRecipeType = type === 'recipe';
  const isInfolistType = type === 'infolist';
  const isJokeType = type === 'joke';
  const isFashionNewsType = type === 'fashion_news';
  const isListicleTop3Type = type === 'listicle_top3' || type === 'listicle_2027';
  const isNonProductType = isArticleType || isRecipeType || isInfolistType || isJokeType || isFashionNewsType;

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
      setContentPrompt(template.contentPrompt || defaultContentPrompt);
      setRecipePrompt(template.recipePrompt || defaultRecipePrompt);
      setSection1Prompt(template.section1Prompt || '');
      setSection2Prompt(template.section2Prompt || '');
      setHeadingPrompt(template.headingPrompt || '');
      setConclusionPrompt(template.conclusionPrompt || '');
      setThemeColor(template.themeColor || '#6666AA');
      setUseCustomThemeColor(!!template.themeColor);
      setFontFamily(template.fontFamily || 'Delius');
      setCustomTopImageUrl(template.customTopImageUrl || '');
      setUseCustomTopImage(!!template.customTopImageUrl);
      setJokePrompt(template.jokePrompt || defaultJokePrompt);
      setRssFeeds((template.rssFeeds && template.rssFeeds.length ? template.rssFeeds : defaultFashionFeeds).join('\n'));
      setRewritePrompt(template.rewritePrompt || defaultRewritePrompt);
    }
  }, [template]);

  // Reset settings when switching to non-product type
  useEffect(() => {
    if (isFashionNewsType) {
      setItemCount(template?.itemCount || 5);
      setIncludeImages(false);
      setIncludeAffiliateLinks(false);
    } else if (isJokeType) {
      setItemCount(0);
      setIncludeImages(false);
      setIncludeAffiliateLinks(false);
    } else if (isNonProductType && !isInfolistType) {
      setItemCount(0);
      setIncludeImages(false);
      setIncludeAffiliateLinks(false);
    } else if (isInfolistType) {
      setItemCount(template?.itemCount || 10);
      setIncludeImages(false);
      setIncludeAffiliateLinks(false);
    }
  }, [isNonProductType, isInfolistType, isJokeType, isFashionNewsType]);

  const handleSave = () => {
    if (!name.trim()) {
      toast({ title: 'Please enter a template name', variant: 'destructive' });
      return;
    }

    onSave({
      name: name.trim(),
      type,
      description: description.trim(),
      itemCount: isFashionNewsType ? itemCount : (isNonProductType ? (isInfolistType ? itemCount : 0) : itemCount),
      includeImages: isNonProductType ? false : includeImages,
      includeAffiliateLinks: isNonProductType ? false : includeAffiliateLinks,
      tone,
      introPrompt: (isArticleType || isInfolistType || (!isNonProductType)) ? introPrompt.trim() : undefined,
      productPrompt: isNonProductType ? undefined : productPrompt.trim(),
      contentPrompt: (isArticleType || isRecipeType || isInfolistType) ? contentPrompt.trim() : undefined,
      section1Prompt: (isArticleType || isRecipeType) ? section1Prompt.trim() : undefined,
      section2Prompt: (isArticleType || isRecipeType || isInfolistType) ? section2Prompt.trim() : undefined,
      headingPrompt: isArticleType ? headingPrompt.trim() : undefined,
      recipePrompt: isRecipeType ? recipePrompt.trim() : undefined,
      conclusionPrompt: (isRecipeType || isInfolistType) ? conclusionPrompt.trim() : undefined,
      themeColor: (isRecipeType || isArticleType || isListicleTop3Type) && useCustomThemeColor ? themeColor : undefined,
      fontFamily: (isRecipeType || isArticleType || isJokeType) ? fontFamily : undefined,
      customTopImageUrl: isInfolistType && useCustomTopImage ? customTopImageUrl : undefined,
      jokePrompt: isJokeType ? jokePrompt.trim() : undefined,
      rssFeeds: isFashionNewsType ? rssFeeds.split('\n').map(s => s.trim()).filter(Boolean) : undefined,
      rewritePrompt: isFashionNewsType ? rewritePrompt.trim() : undefined,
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
                    <SelectItem value="listicle_top3">Listicle with 3 Best Products</SelectItem>
                    <SelectItem value="listicle_2027">Listicle 2027 (banner cards + filters)</SelectItem>
                    <SelectItem value="howto">How-To Guide</SelectItem>
                    <SelectItem value="review">Product Review</SelectItem>
                    <SelectItem value="comparison">Comparison</SelectItem>
                    <SelectItem value="article">Simple Info Article</SelectItem>
                    <SelectItem value="recipe">Recipe</SelectItem>
                    <SelectItem value="infolist">Info List Article</SelectItem>
                    <SelectItem value="joke">Joke Article</SelectItem>
                    <SelectItem value="fashion_news">Fashion News (RSS)</SelectItem>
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
              {(!isNonProductType || isInfolistType || isFashionNewsType) && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <Label htmlFor="itemCount">{isFashionNewsType ? 'Articles per run' : (isInfolistType ? 'Number of List Items' : 'Number of Products')}</Label>
                    <Tooltip>
                      <TooltipTrigger>
                        <Info className="w-4 h-4 text-muted-foreground" />
                      </TooltipTrigger>
                      <TooltipContent>
                        <p>{isFashionNewsType ? 'How many fresh RSS articles to rewrite per run (max 10)' : (isInfolistType ? 'How many items to include in the list (max 20)' : 'How many Amazon products to include (max 10)')}</p>
                      </TooltipContent>
                    </Tooltip>
                  </div>
                  <Input
                    id="itemCount"
                    type="number"
                    min={1}
                    max={isInfolistType ? 20 : 10}
                    value={itemCount}
                    onChange={(e) => setItemCount(Math.min(isInfolistType ? 20 : 10, parseInt(e.target.value) || (isFashionNewsType ? 5 : 10)))}
                  />
                </div>
              )}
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

            {!isNonProductType && (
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
            )}

            {isListicleTop3Type && (
              <div className="space-y-3 p-4 rounded-lg border border-border/50 bg-muted/30">
                <h4 className="text-sm font-semibold">Amazon Button Color</h4>
                <div className="flex items-center gap-2">
                  <Switch id="useAmazonButtonColor" checked={useCustomThemeColor} onCheckedChange={setUseCustomThemeColor} />
                  <Label htmlFor="useAmazonButtonColor">Custom button color</Label>
                </div>
                {useCustomThemeColor && (
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      aria-label="Amazon button color"
                      value={/^#[0-9a-fA-F]{6}$/.test(themeColor) ? themeColor : '#FA5FAA'}
                      onChange={(e) => setThemeColor(e.target.value)}
                      className="h-9 w-12 cursor-pointer rounded border border-border bg-background p-0.5"
                    />
                    <Input value={themeColor} onChange={(e) => setThemeColor(e.target.value)} placeholder="#FA5FAA" className="w-32 font-mono text-sm" maxLength={7} />
                  </div>
                )}
                <p className="text-xs text-muted-foreground">Colors every "Buy on Amazon" button in new posts. Off = your site's usual button color.</p>
              </div>
            )}

            {/* Recipe Styling Options */}
            {(isRecipeType || isArticleType || isJokeType) && (
              <div className="space-y-4 p-4 rounded-lg border border-border/50 bg-muted/30">
                <h4 className="text-sm font-semibold">Template Styling</h4>
                <div className="flex flex-col gap-4 md:flex-row md:items-end">
                  {/* Theme Color Toggle - not shown for Joke (locked brand colors) */}
                  {!isJokeType && (
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <Switch
                          id="useCustomThemeColor"
                          checked={useCustomThemeColor}
                          onCheckedChange={setUseCustomThemeColor}
                        />
                        <Label htmlFor="useCustomThemeColor">Custom Theme Color</Label>
                      </div>
                      {useCustomThemeColor && (
                        <div className="flex items-center gap-2 mt-2">
                          <div
                            className="w-8 h-8 rounded border border-border"
                            style={{ backgroundColor: themeColor }}
                          />
                          <Input
                            value={themeColor}
                            onChange={(e) => setThemeColor(e.target.value)}
                            placeholder="#6666AA"
                            className="w-32 font-mono text-sm"
                            maxLength={7}
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Font Family Dropdown */}
                  <div className="space-y-2">
                    <Label htmlFor="fontFamily">Font</Label>
                    <Select value={fontFamily} onValueChange={setFontFamily}>
                      <SelectTrigger className="w-48">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Cabin">Cabin</SelectItem>
                        <SelectItem value="Delius">Delius</SelectItem>
                        <SelectItem value="Lora">Lora</SelectItem>
                        <SelectItem value="Merriweather">Merriweather</SelectItem>
                        <SelectItem value="Nunito">Nunito</SelectItem>
                        <SelectItem value="Open Sans">Open Sans</SelectItem>
                        <SelectItem value="Outfit">Outfit</SelectItem>
                        <SelectItem value="Playfair Display">Playfair Display</SelectItem>
                        <SelectItem value="Poppins">Poppins</SelectItem>
                        <SelectItem value="Roboto">Roboto</SelectItem>
                        <SelectItem value="Satisfy">Satisfy</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
            )}

            {/* Custom Top Image for Info List */}
            {isInfolistType && (
              <div className="space-y-4 p-4 rounded-lg border border-border/50 bg-muted/30">
                <h4 className="text-sm font-semibold flex items-center gap-2">
                  <ImageIcon className="w-4 h-4" />
                  Custom Top Image
                </h4>
                <p className="text-xs text-muted-foreground">
                  Upload a custom image to use below the title instead of the auto-generated banner.
                </p>
                <div className="flex items-center gap-2">
                  <Switch
                    id="useCustomTopImage"
                    checked={useCustomTopImage}
                    onCheckedChange={(checked) => {
                      setUseCustomTopImage(checked);
                      if (!checked) setCustomTopImageUrl('');
                    }}
                  />
                  <Label htmlFor="useCustomTopImage">Use Custom Image</Label>
                </div>
                {useCustomTopImage && (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      <Input
                        type="file"
                        accept="image/*"
                        disabled={isUploadingImage}
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          setIsUploadingImage(true);
                          try {
                            const fileExt = file.name.split('.').pop();
                            const fileName = `${crypto.randomUUID()}.${fileExt}`;
                            const { error: uploadError } = await supabase.storage
                              .from('template-images')
                              .upload(fileName, file);
                            if (uploadError) throw uploadError;
                            const { data: urlData } = supabase.storage
                              .from('template-images')
                              .getPublicUrl(fileName);
                            setCustomTopImageUrl(urlData.publicUrl);
                            toast({ title: 'Image uploaded successfully' });
                          } catch (err) {
                            console.error('Upload error:', err);
                            toast({ title: 'Failed to upload image', variant: 'destructive' });
                          } finally {
                            setIsUploadingImage(false);
                          }
                        }}
                        className="flex-1"
                      />
                      {isUploadingImage && <span className="text-xs text-muted-foreground">Uploading...</span>}
                    </div>
                    {customTopImageUrl && (
                      <div className="space-y-2">
                        <img
                          src={customTopImageUrl}
                          alt="Custom top image preview"
                          className="max-w-xs rounded border border-border"
                        />
                        <p className="text-xs text-muted-foreground truncate max-w-xs">{customTopImageUrl}</p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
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
            {isRecipeType ? (
              <ol className="text-sm text-muted-foreground space-y-2 list-decimal list-inside">
                <li><strong>Title</strong> — Picked from your saved Topics</li>
                <li><strong>Featured Image</strong> — Google Image search</li>
                <li><strong>Jump Buttons</strong> — "Jump to Recipe", "Jump to Video", "Print Recipe"</li>
                <li><strong>Blog Content</strong> — AI-generated using your content prompt</li>
                <li><strong>Recipe Card</strong> — AI-generated structured recipe:
                  <ul className="ml-6 mt-1 space-y-1 list-disc">
                    <li>Title + Description</li>
                    <li>Prep/Cook/Total Time, Servings, Calories</li>
                    <li>Ingredients (grouped)</li>
                    <li>Equipment</li>
                    <li>Instructions (numbered steps)</li>
                    <li>Nutrition info grid</li>
                    <li>Notes</li>
                  </ul>
                </li>
                <li><strong>YouTube Video</strong> — Embedded via search</li>
                <li><strong>FAQ Section</strong> — Optional, from Section 2 prompt</li>
              </ol>
            ) : isArticleType ? (
              <ol className="text-sm text-muted-foreground space-y-2 list-decimal list-inside">
                <li><strong>Title</strong> — Picked from your saved Topics</li>
                <li><strong>Intro Heading</strong> — AI-generated net worth figure (if prompt provided)</li>
                <li><strong>Content</strong> — AI-generated using your content prompt
                  <ul className="ml-6 mt-1 space-y-1 list-disc">
                    <li>Introduction</li>
                    <li>Body paragraphs with headings</li>
                    <li>Conclusion</li>
                  </ul>
                </li>
              </ol>
            ) : isJokeType ? (
              <ol className="text-sm text-muted-foreground space-y-2 list-decimal list-inside">
                <li><strong>Title</strong> — Picked from your saved Topics (the keyword)</li>
                <li><strong>Joke Cards</strong> — AI keeps writing 50 jokes per round until it has none left</li>
                <li><strong>Per-card UI</strong>:
                  <ul className="ml-6 mt-1 space-y-1 list-disc">
                    <li>Joke text (centered, large)</li>
                    <li>Upvote button (red) and downvote button (blue)</li>
                    <li>Counter pill (orange) — stored per-visitor in their browser</li>
                  </ul>
                </li>
                <li><strong>Theme</strong> — Joke Factory red / blue / orange, no external CSS</li>
              </ol>
            ) : isFashionNewsType ? (
              <ol className="text-sm text-muted-foreground space-y-2 list-decimal list-inside">
                <li><strong>RSS Fetch</strong> — Pulls newest articles from your configured feeds</li>
                <li><strong>Dedupe</strong> — Skips items already published</li>
                <li><strong>Mistral Rewrite</strong> — Editorial spin using your custom rewrite prompt</li>
                <li><strong>Featured Image</strong> — Original RSS thumbnail</li>
                <li><strong>Source Link</strong> — "Source: [Publication]" credit at the bottom</li>
                <li><strong>Output</strong> — Top {itemCount || 5} fresh posts ready to publish</li>
              </ol>
            ) : isInfolistType ? (
              <ol className="text-sm text-muted-foreground space-y-2 list-decimal list-inside">
                <li><strong>Title</strong> — Picked from your saved Topics</li>
                <li><strong>Featured Image</strong> — Google/Bing Image search</li>
                <li><strong>Intro</strong> — AI-generated intro paragraphs</li>
                <li><strong>Table of Contents</strong> — Auto-generated from list items</li>
                <li><strong>List Items (×{itemCount})</strong> — AI-researched content:
                  <ul className="ml-6 mt-1 space-y-1 list-disc">
                    <li>Numbered H3 heading</li>
                    <li>Screenshot/image from web</li>
                    <li>Description paragraphs</li>
                    <li>Features bullet list</li>
                    <li>Pricing info</li>
                  </ul>
                </li>
                <li><strong>FAQ Section</strong> — Optional, from Section 2 prompt</li>
                <li><strong>Conclusion</strong> — AI-generated closing paragraph</li>
              </ol>
            ) : (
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
            )}
          </CardContent>
        </Card>

        {/* Fashion News: RSS feeds + rewrite prompt */}
        {isFashionNewsType && (
          <>
            <Card className="animate-fade-in" style={{ animationDelay: '75ms' }}>
              <CardHeader>
                <CardTitle>RSS Feeds</CardTitle>
                <CardDescription>One feed URL per line. Defaults are loaded for top fashion publications — edit freely.</CardDescription>
              </CardHeader>
              <CardContent>
                <Textarea
                  value={rssFeeds}
                  onChange={(e) => setRssFeeds(e.target.value)}
                  placeholder="https://www.vogue.com/feed/rss"
                  className="min-h-[200px] font-mono text-xs"
                />
              </CardContent>
            </Card>

            <Card className="animate-fade-in" style={{ animationDelay: '100ms' }}>
              <CardHeader>
                <CardTitle>Rewrite Prompt</CardTitle>
                <CardDescription>
                  Mistral rewrites each article using this prompt. Placeholders: <code className="bg-muted px-1 rounded">{'{title}'}</code>, <code className="bg-muted px-1 rounded">{'{source}'}</code>, <code className="bg-muted px-1 rounded">{'{url}'}</code>, <code className="bg-muted px-1 rounded">{'{description}'}</code>. Must instruct AI to return JSON with title/excerpt/content.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Textarea
                  value={rewritePrompt}
                  onChange={(e) => setRewritePrompt(e.target.value)}
                  className="min-h-[280px] font-mono text-sm"
                />
              </CardContent>
            </Card>
          </>
        )}

        {/* Intro Heading Prompt (for article type only) */}
        {isArticleType && (
          <Card className="animate-fade-in" style={{ animationDelay: '75ms' }}>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle>Intro Heading Prompt</CardTitle>
                  <CardDescription>
                    AI prompt to generate a net worth figure. The result will be shown as an H5 heading before the article content.
                  </CardDescription>
                </div>
                <Tooltip>
                  <TooltipTrigger>
                    <Info className="w-4 h-4 text-muted-foreground" />
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs">
                    <p>Use <code className="bg-muted px-1 rounded">{'{{TOPIC}}'}</code> as a placeholder. AI should return just the figure (e.g. "$100 Million"). Output: a styled box with "Estimated Net Worth" heading and the figure displayed prominently.</p>
                  </TooltipContent>
                </Tooltip>
              </div>
            </CardHeader>
            <CardContent>
              <Textarea
                value={headingPrompt}
                onChange={(e) => setHeadingPrompt(e.target.value)}
                placeholder='e.g., What is the latest estimated net worth of {{TOPIC}}? Reply with ONLY the dollar figure, e.g. $100 Million'
                className="min-h-[100px] font-mono text-sm"
              />
            </CardContent>
          </Card>
        )}

        {/* Intro Section Prompt (for article type - generates content after net worth box) */}
        {isArticleType && (
          <Card className="animate-fade-in" style={{ animationDelay: '75ms' }}>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle>Intro Section Prompt</CardTitle>
                  <CardDescription>
                    Custom prompt to generate intro content that appears after the net worth box and before the "At a Glance" section
                  </CardDescription>
                </div>
                <Tooltip>
                  <TooltipTrigger>
                    <Info className="w-4 h-4 text-muted-foreground" />
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs">
                    <p>Use <code className="bg-muted px-1 rounded">{'{{TOPIC}}'}</code> and <code className="bg-muted px-1 rounded">{'{{NET_WORTH}}'}</code> as placeholders. Content is rendered as plain paragraphs with no heading.</p>
                  </TooltipContent>
                </Tooltip>
              </div>
            </CardHeader>
            <CardContent>
              <Textarea
                value={introPrompt}
                onChange={(e) => setIntroPrompt(e.target.value)}
                placeholder="e.g., Write 2-3 engaging intro paragraphs about {{TOPIC}} whose net worth is {{NET_WORTH}}..."
                className="min-h-[150px] font-mono text-sm"
              />
            </CardContent>
          </Card>
        )}

        {(isArticleType || isRecipeType || isInfolistType) && (
          <Card className="animate-fade-in" style={{ animationDelay: '100ms' }}>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle>{isRecipeType ? 'Blog Content Prompt' : 'Content Generation Prompt'}</CardTitle>
                  <CardDescription>
                    {isRecipeType 
                      ? 'Instructions for generating the blog intro text that appears before the recipe card'
                      : 'Instructions for generating the full article content'}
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
                value={contentPrompt}
                onChange={(e) => setContentPrompt(e.target.value)}
                placeholder={isRecipeType 
                  ? "Enter the prompt for generating the blog intro content before the recipe card..."
                  : "Enter the prompt for generating the full article..."}
                className="min-h-[250px] font-mono text-sm"
              />
            </CardContent>
          </Card>
        )}

        {/* Recipe Prompt (for recipe type only) */}
        {isRecipeType && (
          <Card className="animate-fade-in" style={{ animationDelay: '125ms' }}>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle>Recipe Card Prompt</CardTitle>
                  <CardDescription>
                    AI prompt to generate the structured recipe data (JSON). The AI will return ingredients, instructions, nutrition, etc.
                  </CardDescription>
                </div>
                <Tooltip>
                  <TooltipTrigger>
                    <Info className="w-4 h-4 text-muted-foreground" />
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs">
                    <p>Use <code className="bg-muted px-1 rounded">{'{{TOPIC}}'}</code> as a placeholder. AI must return valid JSON with recipe fields.</p>
                  </TooltipContent>
                </Tooltip>
              </div>
            </CardHeader>
            <CardContent>
              <Textarea
                value={recipePrompt}
                onChange={(e) => setRecipePrompt(e.target.value)}
                placeholder="Enter the prompt for generating structured recipe data..."
                className="min-h-[300px] font-mono text-sm"
              />
            </CardContent>
          </Card>
        )}

        {/* YouTube Search Keyword (for article and recipe types) */}
        {(isArticleType || isRecipeType) && (
          <Card className="animate-fade-in" style={{ animationDelay: '150ms' }}>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle>YouTube Video Search</CardTitle>
                  <CardDescription>
                    Enter a keyword to search YouTube and embed a relevant video
                  </CardDescription>
                </div>
                <Tooltip>
                  <TooltipTrigger>
                    <Info className="w-4 h-4 text-muted-foreground" />
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs">
                    <p>Searches YouTube for a matching video and embeds it. Leave empty to use the topic name as the search keyword.</p>
                  </TooltipContent>
                </Tooltip>
              </div>
            </CardHeader>
            <CardContent>
              <Input
                value={section1Prompt}
                onChange={(e) => setSection1Prompt(e.target.value)}
                placeholder="e.g., easy vegetable pizza recipe (defaults to topic name)"
              />
            </CardContent>
          </Card>
        )}

        {/* Section 2 Prompt (for article and recipe types) */}
        {(isArticleType || isRecipeType || isInfolistType) && (
          <Card className="animate-fade-in" style={{ animationDelay: '200ms' }}>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle>{isRecipeType ? 'FAQ / Additional Section Prompt' : 'Section 2 Prompt'}</CardTitle>
                  <CardDescription>
                    {isRecipeType 
                      ? 'Optional prompt for generating a FAQ section below the recipe'
                      : 'Additional prompt for generating another section of the article'}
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
                value={section2Prompt}
                onChange={(e) => setSection2Prompt(e.target.value)}
                placeholder={isRecipeType 
                  ? "Enter a prompt for generating FAQs about this recipe..."
                  : "Enter a prompt for section 2 of the article..."}
                className="min-h-[180px] font-mono text-sm"
              />
            </CardContent>
          </Card>
        )}

        {/* Conclusion Prompt (for recipe type only) */}
        {(isRecipeType || isInfolistType) && (
          <Card className="animate-fade-in" style={{ animationDelay: '225ms' }}>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle>Conclusion Prompt</CardTitle>
                  <CardDescription>
                    AI prompt for generating a conclusion section below the YouTube video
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
                value={conclusionPrompt}
                onChange={(e) => setConclusionPrompt(e.target.value)}
                placeholder="Enter a prompt for generating a conclusion paragraph about this recipe..."
                className="min-h-[180px] font-mono text-sm"
              />
            </CardContent>
          </Card>
        )}

        {/* Joke Prompt (for joke type only) */}
        {isJokeType && (
          <Card className="animate-fade-in" style={{ animationDelay: '100ms' }}>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle>Joke Generation Prompt</CardTitle>
                  <CardDescription>
                    The AI is re-prompted with this until it returns "DONE" — it will write up to ~500 jokes per topic.
                  </CardDescription>
                </div>
                <Tooltip>
                  <TooltipTrigger>
                    <Info className="w-4 h-4 text-muted-foreground" />
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs">
                    <p>Use <code className="bg-muted px-1 rounded">{'{{TOPIC}}'}</code> as a placeholder. The prompt MUST instruct the AI to return a JSON array of strings (one joke per string) and to return the literal <code className="bg-muted px-1 rounded">"DONE"</code> when it has no more jokes.</p>
                  </TooltipContent>
                </Tooltip>
              </div>
            </CardHeader>
            <CardContent>
              <Textarea
                value={jokePrompt}
                onChange={(e) => setJokePrompt(e.target.value)}
                placeholder="Enter the prompt for generating jokes..."
                className="min-h-[220px] font-mono text-sm"
              />
            </CardContent>
          </Card>
        )}

        {/* Intro Prompt (for listicle types only) */}
        {!isNonProductType && (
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
        )}

        {/* Intro Prompt (for infolist - no heading, just a text box) */}
        {isInfolistType && (
          <Card className="animate-fade-in" style={{ animationDelay: '100ms' }}>
            <CardContent className="pt-6">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-sm text-muted-foreground">
                    Custom intro prompt — use <code className="bg-muted px-1 rounded text-xs">{'{{TOPIC}}'}</code> as placeholder. No headings will be added to this section.
                  </Label>
                </div>
                <Textarea
                  value={introPrompt}
                  onChange={(e) => setIntroPrompt(e.target.value)}
                  placeholder="e.g., Write a 2-3 paragraph introduction about {{TOPIC}}. Explain why this matters and what readers will learn..."
                  className="min-h-[180px] font-mono text-sm"
                />
              </div>
            </CardContent>
          </Card>
        )}

        {/* Product Description Prompt (for listicle types only) */}
        {!isNonProductType && (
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
        )}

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