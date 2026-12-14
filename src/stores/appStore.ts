import { create } from 'zustand';
import { supabase } from '@/integrations/supabase/client';
import type { GeneratedPost, WordPressConfig, WordPressSite, AISettings, ContentTemplate, Topic } from '@/types';
import { toast } from '@/hooks/use-toast';
import { applyTopicDisplayOrder } from '@/lib/topicOrder';

export interface PostCounts {
  total: number;
  published: number;
  scheduled: number;
  ready: number;
  draft: number;
}

interface AppState {
  // Posts
  posts: GeneratedPost[];
  postCounts: PostCounts;
  setPostCounts: (counts: PostCounts) => void;
  addPost: (post: Omit<GeneratedPost, 'id' | 'createdAt'>) => Promise<void>;
  updatePost: (id: string, updates: Partial<GeneratedPost>) => Promise<void>;
  removePost: (id: string) => Promise<void>;
  clearPosts: () => Promise<void>;
  setPosts: (posts: GeneratedPost[]) => void;

  // WordPress Config
  wordpressConfig: WordPressConfig;
  addWordPressSite: (site: Omit<WordPressSite, 'id'>) => Promise<void>;
  updateWordPressSite: (id: string, updates: Partial<WordPressSite>) => Promise<void>;
  removeWordPressSite: (id: string) => Promise<void>;
  setDefaultSite: (id: string | null) => void;
  setWordPressSites: (sites: WordPressSite[]) => void;
  setDefaultSiteId: (id: string | null) => void;

  // Templates
  templates: ContentTemplate[];
  addTemplate: (template: Omit<ContentTemplate, 'id'>) => Promise<void>;
  updateTemplate: (id: string, updates: Partial<ContentTemplate>) => Promise<boolean>;
  removeTemplate: (id: string) => Promise<void>;
  setTemplates: (templates: ContentTemplate[]) => void;

  // Topics
  topics: Topic[];
  topicCountTotal: number;
  topicCountsBySite: Record<string, number>;
  remainingTopicCountsBySite: Record<string, number>;
  setTopicCountTotal: (n: number) => void;
  setTopicCountsBySite: (counts: Record<string, number>) => void;
  setRemainingTopicCountsBySite: (counts: Record<string, number>) => void;
  addTopic: (topic: Omit<Topic, 'id'>) => Promise<void>;
  addTopicsBulk: (topics: Omit<Topic, 'id'>[]) => Promise<void>;
  updateTopic: (id: string, updates: Partial<Topic>) => Promise<void>;
  removeTopic: (id: string) => Promise<void>;
  removeTopicsBulk: (ids: string[]) => Promise<void>;
  setTopics: (topics: Topic[]) => void;
  loadTopicCounts: () => Promise<void>;
  loadTopicsForSite: (siteId: string, page?: number, pageSize?: number) => Promise<number>;
  dedupeAgainstSlugCache: (siteId: string) => Promise<number>;
  deleteAllTopicsForSite: (siteId: string) => Promise<number>;

  // AI Settings
  aiSettings: AISettings;
  setAISettings: (settings: Partial<AISettings>) => Promise<void>;
  setAISettingsFromCloud: (settings: AISettings) => void;

  // UI State
  activeTab: string;
  setActiveTab: (tab: string) => void;
  isGenerating: boolean;
  setIsGenerating: (generating: boolean) => void;
}

const defaultWordPressConfig: WordPressConfig = {
  sites: [],
  defaultSiteId: null,
};

const defaultTemplates: ContentTemplate[] = [
  {
    id: 'default-listicle',
    name: 'Listicle Template',
    type: 'listicle',
    itemCount: 10,
    includeImages: true,
    includeAffiliateLinks: true,
    tone: 'friendly',
    introPrompt: 'write 2 intro paragraphs on {{TOPIC}} Be straight forward and dont use any idioms or scenarios. Never use AI dashes or out long double hyphens or em dashes or double asterisks or stupid cheesy AI communication points or inverted commas and answer like a human in an actual conversation, not an LLM. Write like you are a 40 year old American blog mom and blog writer and strictly do not go above 200 words total.',
    productPrompt: 'Write 2 small paragraphs about {{PRODUCT_TITLE}} in the context of {{TOPIC}}. Do not say the phrase "the product". Be straight forward and dont use any idioms or scenarios. Never use AI dashes or long double hyphens or em-dashes or double asterisks or stupid cheesy AI communication points or inverted commas and answer like a human in an actual conversation, not an LLM. Do not link to or mention any sources just output the text only without any external links. Do not mention the numbers or versions when it comes to mentioning product names. Write like you are a 40 year old American blog writer. Strictly do not go above 50 words total and just go straight into defining the benefits and usefulness of {{PRODUCT_TITLE}} in the context of {{TOPIC}}.',
  },
  {
    id: 'default-article',
    name: 'Simple Info Article',
    type: 'article',
    itemCount: 0,
    includeImages: false,
    includeAffiliateLinks: false,
    tone: 'friendly',
    contentPrompt: `Act as a skilled content writer who is proficient in SEO writing and has excellent English language skills. To get started, please create two tables. The first table should contain an outline of the article, and the second table should contain the article itself. Please use Markdown language to bold the heading of the second table.
Before writing the article, please compose an outline that includes at least 10 headings and subheadings (including H1, H2, H3, and H4 headings). Then, proceed to write the article based on the outline step-by-step. The article should be 1500 words long, unique, SEO-optimized, and human-written in English. It should cover the given topic and include at least 10 headings and subheadings (including H1, H2, H3, and H4 headings). Please compose the article in your own words, avoiding copying and pasting from other sources.
When producing content, please consider complexity and burstiness, striving to achieve high levels of both without sacrificing specificity or context. Use paragraphs that fully engage the reader, and write in a conversational style that is human-like. This means employing an informal tone, utilizing personal pronouns, keeping it simple, engaging the reader, utilizing the active voice, keeping it brief, asking rhetorical questions, and incorporating analogies and metaphors. Please end the article with a conclusion paragraph and 5 unique FAQs after the conclusion. Additionally, remember to bold the title and all headings of the article and use appropriate headings for H tags.
Now, please write an article on {{TOPIC}} and out put the text with complete HTML with h1,h2 etc tags ready to be published to a website. Give the headings h2 tags and subheadings h3 tags and so forth. Do not output table one with outline just out put table two with proper html.`,
    section1Prompt: '',
    section2Prompt: '',
  },
  {
    id: 'default-joke',
    name: 'Joke Article',
    type: 'joke',
    itemCount: 0,
    includeImages: false,
    includeAffiliateLinks: false,
    tone: 'casual',
    fontFamily: 'Delius',
    jokePrompt: `Write exactly 50 ORIGINAL short jokes about {{TOPIC}}. Output ONLY a JSON array of strings, no setup numbering, no markdown code fences, no commentary. Each string is one complete joke (setup + punchline together, max 280 chars). If you have already given me jokes earlier in this conversation, do NOT repeat any of them and do NOT rephrase them. If you genuinely cannot produce 50 more unique high-quality jokes about {{TOPIC}}, return the JSON literal "DONE" instead of an array.`,
  },
];

const defaultAISettings: AISettings = {
  mistralApiKey: '',
  claudeApiKey: '',
  deepseekApiKey: '',
  openaiApiKeys: [],
  defaultProvider: 'mistral',
  defaultMistralModel: 'mistral-large-2512',
  defaultClaudeModel: 'claude-sonnet-4-20250514',
  defaultDeepSeekModel: 'deepseek-chat',
  defaultOpenAIModel: 'openai/gpt-5-mini',
};

const getUserId = async () => {
  const { data: { user } } = await supabase.auth.getUser();
  return user?.id;
};

export const useAppStore = create<AppState>()((set, get) => ({
  // Posts
  posts: [],
  postCounts: { total: 0, published: 0, scheduled: 0, ready: 0, draft: 0 },
  setPostCounts: (counts) => set({ postCounts: counts }),
  setPosts: (posts) => set({ posts }),
  
  
  addPost: async (post) => {
    const userId = await getUserId();
    if (!userId) return;

    const { data, error } = await supabase
      .from('posts')
      .insert({
        user_id: userId,
        title: post.title,
        content: post.content,
        excerpt: post.excerpt,
        keywords: post.keywords,
        status: post.status,
        scheduled_time: post.scheduledTime?.toISOString(),
        published_at: post.publishedAt?.toISOString(),
        ai_provider: post.aiProvider,
        ai_model: post.aiModel,
        wordpress_post_id: post.wordpressPostId,
        error: post.error,
        site_id: post.siteId,
      })
      .select()
      .single();

    if (!error && data) {
      const newPost: GeneratedPost = {
        id: data.id,
        title: data.title,
        content: data.content ?? '',
        excerpt: data.excerpt ?? '',
        keywords: data.keywords ?? [],
        status: data.status as GeneratedPost['status'],
        scheduledTime: data.scheduled_time ? new Date(data.scheduled_time) : undefined,
        publishedAt: data.published_at ? new Date(data.published_at) : undefined,
        aiProvider: data.ai_provider as GeneratedPost['aiProvider'],
        aiModel: data.ai_model,
        createdAt: new Date(data.created_at),
        wordpressPostId: data.wordpress_post_id ?? undefined,
        error: data.error ?? undefined,
        siteId: data.site_id ?? undefined,
      };
      set((state) => ({ posts: [newPost, ...state.posts] }));
    }
  },

  updatePost: async (id, updates) => {
    const dbUpdates: Record<string, unknown> = {};
    if (updates.title !== undefined) dbUpdates.title = updates.title;
    if (updates.content !== undefined) dbUpdates.content = updates.content;
    if (updates.excerpt !== undefined) dbUpdates.excerpt = updates.excerpt;
    if (updates.keywords !== undefined) dbUpdates.keywords = updates.keywords;
    if (updates.status !== undefined) dbUpdates.status = updates.status;
    if (updates.scheduledTime !== undefined) dbUpdates.scheduled_time = updates.scheduledTime?.toISOString();
    if (updates.publishedAt !== undefined) dbUpdates.published_at = updates.publishedAt?.toISOString();
    if (updates.wordpressPostId !== undefined) dbUpdates.wordpress_post_id = updates.wordpressPostId;
    if (updates.error !== undefined) dbUpdates.error = updates.error;

    const { error } = await supabase
      .from('posts')
      .update(dbUpdates)
      .eq('id', id);

    if (!error) {
      set((state) => ({
        posts: state.posts.map((post) =>
          post.id === id ? { ...post, ...updates } : post
        ),
      }));
    }
  },

  removePost: async (id) => {
    const { error } = await supabase.from('posts').delete().eq('id', id);
    if (!error) {
      set((state) => ({
        posts: state.posts.filter((post) => post.id !== id),
      }));
    }
  },

  clearPosts: async () => {
    const userId = await getUserId();
    if (!userId) return;
    
    const { error } = await supabase.from('posts').delete().eq('user_id', userId);
    if (!error) {
      set({ posts: [] });
    }
  },

  // WordPress Config
  wordpressConfig: defaultWordPressConfig,
  setWordPressSites: (sites) => set((state) => ({
    wordpressConfig: {
      ...state.wordpressConfig,
      sites: [...sites].sort((a, b) => a.name.localeCompare(b.name)),
    },
  })),
  setDefaultSiteId: (id) => set((state) => ({
    wordpressConfig: { ...state.wordpressConfig, defaultSiteId: id },
  })),

  addWordPressSite: async (site) => {
    const userId = await getUserId();
    if (!userId) return;

    const { data, error } = await supabase
      .from('wordpress_sites')
      .insert({
        user_id: userId,
        name: site.name,
        site_url: site.siteUrl,
        username: site.username,
        application_password: site.applicationPassword,
        is_connected: site.isConnected,
        amazon_affiliate_tag: site.amazonAffiliateTag,
      })
      .select()
      .single();

    if (!error && data) {
      const newSite: WordPressSite = {
        id: data.id,
        name: data.name,
        siteUrl: data.site_url,
        username: data.username,
        applicationPassword: data.application_password,
        isConnected: data.is_connected ?? true,
        amazonAffiliateTag: data.amazon_affiliate_tag ?? undefined,
      };
      set((state) => ({
        wordpressConfig: {
          ...state.wordpressConfig,
          sites: [...state.wordpressConfig.sites, newSite].sort((a, b) => a.name.localeCompare(b.name)),
          defaultSiteId: state.wordpressConfig.sites.length === 0 ? newSite.id : state.wordpressConfig.defaultSiteId,
        },
      }));
    }
  },

  updateWordPressSite: async (id, updates) => {
    const dbUpdates: Record<string, unknown> = {};
    if (updates.name !== undefined) dbUpdates.name = updates.name;
    if (updates.siteUrl !== undefined) dbUpdates.site_url = updates.siteUrl;
    if (updates.username !== undefined) dbUpdates.username = updates.username;
    if (updates.applicationPassword !== undefined) dbUpdates.application_password = updates.applicationPassword;
    if (updates.isConnected !== undefined) dbUpdates.is_connected = updates.isConnected;
    if (updates.amazonAffiliateTag !== undefined) dbUpdates.amazon_affiliate_tag = updates.amazonAffiliateTag;

    const { error } = await supabase
      .from('wordpress_sites')
      .update(dbUpdates)
      .eq('id', id);

    if (!error) {
      set((state) => ({
        wordpressConfig: {
          ...state.wordpressConfig,
          sites: state.wordpressConfig.sites
            .map((site) => (site.id === id ? { ...site, ...updates } : site))
            .sort((a, b) => a.name.localeCompare(b.name)),
        },
      }));
    }
  },

  removeWordPressSite: async (id) => {
    const { error } = await supabase.from('wordpress_sites').delete().eq('id', id);
    if (!error) {
      set((state) => ({
        wordpressConfig: {
          ...state.wordpressConfig,
          sites: state.wordpressConfig.sites.filter((site) => site.id !== id),
          defaultSiteId: state.wordpressConfig.defaultSiteId === id ? null : state.wordpressConfig.defaultSiteId,
        },
      }));
    }
  },

  setDefaultSite: (id) => set((state) => ({
    wordpressConfig: { ...state.wordpressConfig, defaultSiteId: id },
  })),

  // Templates
  templates: defaultTemplates,
  setTemplates: (templates) => set({ templates }),

  addTemplate: async (template) => {
    const userId = await getUserId();
    if (!userId) return;

    const { data, error } = await supabase
      .from('content_templates')
      .insert({
        user_id: userId,
        name: template.name,
        type: template.type,
        item_count: template.itemCount,
        include_images: template.includeImages,
        include_affiliate_links: template.includeAffiliateLinks,
        tone: template.tone,
        description: template.description,
        intro_prompt: template.introPrompt,
        product_prompt: template.productPrompt,
        content_prompt: template.contentPrompt,
        section_1_prompt: template.section1Prompt,
        section_2_prompt: template.section2Prompt,
        heading_prompt: template.headingPrompt,
        recipe_prompt: template.recipePrompt,
        conclusion_prompt: template.conclusionPrompt,
        theme_color: template.themeColor || null,
           font_family: template.fontFamily || null,
           custom_top_image_url: template.customTopImageUrl || null,
           joke_prompt: template.jokePrompt ?? null,
           rss_feeds: template.rssFeeds ?? null,
           rewrite_prompt: template.rewritePrompt ?? null,
       } as any)
      .select()
      .single();

    if (error) {
      console.error('Failed to save template:', error);
      return;
    }

    if (data) {
      const newTemplate: ContentTemplate = {
        id: data.id,
        name: data.name,
        type: data.type as ContentTemplate['type'],
        itemCount: data.item_count ?? 10,
        includeImages: data.include_images ?? true,
        includeAffiliateLinks: data.include_affiliate_links ?? true,
        tone: (data.tone ?? 'friendly') as ContentTemplate['tone'],
        description: data.description ?? undefined,
        introPrompt: data.intro_prompt ?? undefined,
        productPrompt: data.product_prompt ?? undefined,
        contentPrompt: data.content_prompt ?? undefined,
        section1Prompt: (data as any).section_1_prompt ?? undefined,
        section2Prompt: (data as any).section_2_prompt ?? undefined,
        headingPrompt: (data as any).heading_prompt ?? undefined,
        recipePrompt: (data as any).recipe_prompt ?? undefined,
        conclusionPrompt: (data as any).conclusion_prompt ?? undefined,
         themeColor: (data as any).theme_color ?? undefined,
         fontFamily: (data as any).font_family ?? undefined,
         customTopImageUrl: (data as any).custom_top_image_url ?? undefined,
         jokePrompt: (data as any).joke_prompt ?? undefined,
         rssFeeds: (data as any).rss_feeds ?? undefined,
         rewritePrompt: (data as any).rewrite_prompt ?? undefined,
       };
       set((state) => ({ templates: [...state.templates, newTemplate] }));
    }
  },

  updateTemplate: async (id, updates) => {
    const userId = await getUserId();
    if (!userId) {
      toast({ title: 'Not signed in', description: 'Please reload the page and try again.', variant: 'destructive' });
      return false;
    }

    // Joke-template-only edit-in-place: upsert a single is_default=true row of type='joke'
    if (id === 'default-joke') {
      const currentTemplate = get().templates.find(t => t.id === id);
      if (!currentTemplate) return false;
      const merged = { ...currentTemplate, ...updates };

      // Look for existing joke override row
      const { data: existing, error: lookupError } = await supabase
        .from('content_templates')
        .select('id')
        .eq('user_id', userId)
        .eq('type', 'joke')
        .eq('is_default', true)
        .maybeSingle();

      if (lookupError) {
        console.error('Failed to look up joke override:', lookupError);
        toast({ title: 'Could not save joke template', description: lookupError.message, variant: 'destructive' });
        return false;
      }

      const payload: any = {
        user_id: userId,
        name: merged.name,
        type: 'joke',
        is_default: true,
        item_count: merged.itemCount ?? 0,
        include_images: false,
        include_affiliate_links: false,
        tone: merged.tone,
        description: merged.description,
        font_family: merged.fontFamily || null,
        joke_prompt: merged.jokePrompt ?? null,
      };

      const { error: writeError } = existing
        ? await supabase.from('content_templates').update(payload).eq('id', existing.id)
        : await supabase.from('content_templates').insert(payload);

      if (writeError) {
        console.error('Failed to save joke template:', writeError);
        toast({ title: 'Could not save joke template', description: writeError.message, variant: 'destructive' });
        return false;
      }

      // Read-back verification — confirm the prompt actually persisted
      const { data: confirm, error: confirmError } = await supabase
        .from('content_templates')
        .select('joke_prompt')
        .eq('user_id', userId)
        .eq('type', 'joke')
        .eq('is_default', true)
        .maybeSingle();

      if (confirmError || !confirm || (confirm.joke_prompt || '') !== (merged.jokePrompt || '')) {
        console.error('Joke template read-back mismatch', { confirmError, confirm });
        toast({
          title: 'Joke template save did not persist',
          description: 'The backend did not store the new prompt. Please try again.',
          variant: 'destructive',
        });
        return false;
      }

      // Keep id as 'default-joke' locally so the seed stays visible as a single entry
      set((state) => ({
        templates: state.templates.map((t) => (t.id === id ? { ...t, ...updates } : t)),
      }));
      return true;
    }

    // If it's a default template, save as NEW template to database
    if (id.startsWith('default-')) {
      const currentTemplate = get().templates.find(t => t.id === id);
      if (!currentTemplate) return false;

      const mergedTemplate = { ...currentTemplate, ...updates };
      
      const { data, error } = await supabase
        .from('content_templates')
        .insert({
          user_id: userId,
          name: mergedTemplate.name,
          type: mergedTemplate.type,
          item_count: mergedTemplate.itemCount,
          include_images: mergedTemplate.includeImages,
          include_affiliate_links: mergedTemplate.includeAffiliateLinks,
          tone: mergedTemplate.tone,
          description: mergedTemplate.description,
          intro_prompt: mergedTemplate.introPrompt,
          product_prompt: mergedTemplate.productPrompt,
          content_prompt: mergedTemplate.contentPrompt,
           section_1_prompt: mergedTemplate.section1Prompt,
          section_2_prompt: mergedTemplate.section2Prompt,
          heading_prompt: mergedTemplate.headingPrompt,
           recipe_prompt: mergedTemplate.recipePrompt,
          conclusion_prompt: mergedTemplate.conclusionPrompt,
          theme_color: mergedTemplate.themeColor || null,
          font_family: mergedTemplate.fontFamily || null,
          custom_top_image_url: mergedTemplate.customTopImageUrl || null,
          joke_prompt: mergedTemplate.jokePrompt ?? null,
          rss_feeds: mergedTemplate.rssFeeds ?? null,
          rewrite_prompt: mergedTemplate.rewritePrompt ?? null,
        } as any)
        .select()
        .single();

      if (error || !data) {
        console.error('Failed to save default template to cloud:', error);
        toast({ title: 'Could not save template', description: error?.message || 'Unknown error', variant: 'destructive' });
        return false;
      }

      const newTemplate: ContentTemplate = {
        id: data.id,
        name: data.name,
        type: data.type as ContentTemplate['type'],
        itemCount: data.item_count ?? 10,
        includeImages: data.include_images ?? true,
        includeAffiliateLinks: data.include_affiliate_links ?? true,
        tone: (data.tone ?? 'friendly') as ContentTemplate['tone'],
        description: data.description ?? undefined,
        introPrompt: data.intro_prompt ?? undefined,
        productPrompt: data.product_prompt ?? undefined,
        contentPrompt: data.content_prompt ?? undefined,
        section1Prompt: (data as any).section_1_prompt ?? undefined,
        section2Prompt: (data as any).section_2_prompt ?? undefined,
        headingPrompt: (data as any).heading_prompt ?? undefined,
        recipePrompt: (data as any).recipe_prompt ?? undefined,
        conclusionPrompt: (data as any).conclusion_prompt ?? undefined,
         themeColor: (data as any).theme_color ?? undefined,
         fontFamily: (data as any).font_family ?? undefined,
         customTopImageUrl: (data as any).custom_top_image_url ?? undefined,
         jokePrompt: (data as any).joke_prompt ?? undefined,
         rssFeeds: (data as any).rss_feeds ?? undefined,
         rewritePrompt: (data as any).rewrite_prompt ?? undefined,
       };
      set((state) => ({
        templates: state.templates.map((t) =>
          t.id === id ? newTemplate : t
        ),
      }));
      return true;
    }

    const dbUpdates: Record<string, unknown> = {};
    if (updates.name !== undefined) dbUpdates.name = updates.name;
    if (updates.type !== undefined) dbUpdates.type = updates.type;
    if (updates.itemCount !== undefined) dbUpdates.item_count = updates.itemCount;
    if (updates.includeImages !== undefined) dbUpdates.include_images = updates.includeImages;
    if (updates.includeAffiliateLinks !== undefined) dbUpdates.include_affiliate_links = updates.includeAffiliateLinks;
    if (updates.tone !== undefined) dbUpdates.tone = updates.tone;
    if (updates.description !== undefined) dbUpdates.description = updates.description;
    if (updates.introPrompt !== undefined) dbUpdates.intro_prompt = updates.introPrompt;
    if (updates.productPrompt !== undefined) dbUpdates.product_prompt = updates.productPrompt;
    if (updates.contentPrompt !== undefined) dbUpdates.content_prompt = updates.contentPrompt;
    if (updates.section1Prompt !== undefined) dbUpdates.section_1_prompt = updates.section1Prompt;
    if (updates.section2Prompt !== undefined) dbUpdates.section_2_prompt = updates.section2Prompt;
    if (updates.headingPrompt !== undefined) dbUpdates.heading_prompt = updates.headingPrompt;
    if (updates.recipePrompt !== undefined) dbUpdates.recipe_prompt = updates.recipePrompt;
    if (updates.conclusionPrompt !== undefined) dbUpdates.conclusion_prompt = updates.conclusionPrompt;
    if (updates.themeColor !== undefined) dbUpdates.theme_color = updates.themeColor;
    if (updates.fontFamily !== undefined) dbUpdates.font_family = updates.fontFamily;
    if (updates.customTopImageUrl !== undefined) dbUpdates.custom_top_image_url = updates.customTopImageUrl;
    if (updates.jokePrompt !== undefined) dbUpdates.joke_prompt = updates.jokePrompt;
    if (updates.rssFeeds !== undefined) dbUpdates.rss_feeds = updates.rssFeeds;
    if (updates.rewritePrompt !== undefined) dbUpdates.rewrite_prompt = updates.rewritePrompt;

    const { error } = await supabase
      .from('content_templates')
      .update(dbUpdates)
      .eq('id', id);

    if (error) {
      console.error('Failed to update template:', error);
      toast({ title: 'Could not save template', description: error.message, variant: 'destructive' });
      return false;
    }

    set((state) => ({
      templates: state.templates.map((t) =>
        t.id === id ? { ...t, ...updates } : t
      ),
    }));
    return true;
  },

  removeTemplate: async (id) => {
    // Skip if it's a default template (not in cloud)
    if (id.startsWith('default-')) {
      set((state) => ({
        templates: state.templates.filter((t) => t.id !== id),
      }));
      return;
    }

    const { error } = await supabase.from('content_templates').delete().eq('id', id);
    if (!error) {
      set((state) => ({
        templates: state.templates.filter((t) => t.id !== id),
      }));
    }
  },

  // Topics
  topics: [],
  topicCountTotal: 0,
  topicCountsBySite: {},
  remainingTopicCountsBySite: {},
  setTopicCountTotal: (n) => set({ topicCountTotal: n }),
  setTopicCountsBySite: (counts) => set({ topicCountsBySite: counts }),
  setRemainingTopicCountsBySite: (counts) => set({ remainingTopicCountsBySite: counts }),
  setTopics: (topics) => set({ topics }),

  loadTopicCounts: async () => {
    const { data, error } = await supabase.rpc('get_remaining_topic_counts');
    if (error) {
      console.warn('loadTopicCounts failed', error);
      return;
    }
    const totals: Record<string, number> = {};
    const remaining: Record<string, number> = {};
    let grandTotal = 0;
    (data ?? []).forEach((row: { site_id: string; total: number | string; remaining: number | string }) => {
      const t = Number(row.total) || 0;
      const r = Number(row.remaining) || 0;
      totals[row.site_id] = t;
      remaining[row.site_id] = r;
      grandTotal += t;
    });
    set({
      topicCountsBySite: totals,
      remainingTopicCountsBySite: remaining,
      topicCountTotal: grandTotal,
    });
  },

  loadTopicsForSite: async (siteId, page = 0, pageSize = 100) => {
    const from = page * pageSize;
    const to = from + pageSize - 1;
    const { data, error } = await applyTopicDisplayOrder(
      supabase
        .from('topics')
        .select('*')
        .eq('site_id', siteId),
    ).range(from, to);
    if (error || !data) return 0;
    const mapped: Topic[] = data.map((t) => ({
      id: t.id,
      name: t.name,
      keywords: t.keywords ?? [],
      postsCount: t.posts_count ?? 0,
      siteId: t.site_id ?? undefined,
      isSkip: (t as any).is_skip ?? false,
    }));
    set((state) => {
      const existing = new Set(state.topics.map((t) => t.id));
      const fresh = mapped.filter((t) => !existing.has(t.id));
      return { topics: [...state.topics, ...fresh] };
    });
    return mapped.length;
  },

  dedupeAgainstSlugCache: async (siteId) => {
    // Variant-aware: same rules as bulk generation (plurals, filler, name order).
    const { loadAllSiteSlugs } = await import('@/components/topics/Topics');
    const { findTopicDuplicate } = await import('@/lib/topicDuplicates');
    const { requestUrlCorrection } = await import('@/lib/topicUrlCorrection');
    const { data: rules, error: rulesError } = await supabase.from('wordpress_sites').select('niche').eq('id', siteId).single();
    if (rulesError) throw rulesError;
    const existing = await loadAllSiteSlugs(siteId);
    const dupIds: string[] = [];
    const PAGE = 1000;
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase
        .from('topics')
        .select('id, name, is_skip')
        .eq('site_id', siteId)
        .order('id')
        .range(from, from + PAGE - 1);
      if (error) throw error;
      for (const t of data ?? []) {
        if (t.is_skip) continue;
        const hit = findTopicDuplicate(t.name, existing, rules.niche || '');
        if (hit) {
          // A failed URL change must not stop the cleanup; the topic is still a duplicate.
          try { await requestUrlCorrection(siteId, hit, t.name); } catch (e) { console.warn('URL correction failed', t.name, e); }
          dupIds.push(t.id);
        }
      }
      if (!data || data.length < PAGE) break;
    }
    for (let i = 0; i < dupIds.length; i += 200) {
      const { error } = await supabase.from('topics').delete().in('id', dupIds.slice(i, i + 200));
      if (error) throw error;
    }
    const deleted = dupIds.length;
    await get().loadTopicCounts();
    set((state) => ({
      topics: state.topics.filter((t) => t.siteId !== siteId),
    }));
    return deleted;
  },

  deleteAllTopicsForSite: async (siteId) => {
    const { data, error } = await supabase.rpc('delete_all_topics_for_site', {
      p_site_id: siteId,
    });
    if (error) {
      console.warn('deleteAllTopicsForSite failed', error);
      throw error;
    }
    const deleted = Number(data) || 0;
    await get().loadTopicCounts();
    set((state) => ({
      topics: state.topics.filter((t) => t.siteId !== siteId),
    }));
    return deleted;
  },

  addTopic: async (topic) => {
    const userId = await getUserId();
    if (!userId) return;

    const { data, error } = await supabase
      .from('topics')
      .insert({
        user_id: userId,
        name: topic.name,
        keywords: topic.keywords,
        posts_count: topic.postsCount,
        site_id: topic.siteId || null,
        sort_order: Date.now() * 1000,
        is_skip: topic.isSkip ?? false,
      } as any)
      .select()
      .single();

    if (!error && data) {
      const newTopic: Topic = {
        id: data.id,
        name: data.name,
        keywords: data.keywords ?? [],
        postsCount: data.posts_count ?? 0,
        siteId: data.site_id ?? undefined,
        isSkip: (data as any).is_skip ?? false,
      };
      set((state) => ({ topics: [...state.topics, newTopic] }));
    }
  },

  addTopicsBulk: async (topicsToAdd) => {
    const userId = await getUserId();
    if (!userId || topicsToAdd.length === 0) return;

    // Insert in batches of 500 for better performance
    const batchSize = 500;
    const allNewTopics: Topic[] = [];

    for (let i = 0; i < topicsToAdd.length; i += batchSize) {
      const batch = topicsToAdd.slice(i, i + batchSize);
      const base = Date.now() * 1000 + i;
      const insertData = batch.map((topic, idx) => ({
        user_id: userId,
        name: topic.name,
        keywords: topic.keywords,
        posts_count: topic.postsCount,
        site_id: topic.siteId || null,
        sort_order: base + idx,
        is_skip: topic.isSkip ?? false,
      }));

      const { data, error } = await supabase
        .from('topics')
        .insert(insertData as any)
        .select();

      if (!error && data) {
        const mappedTopics: Topic[] = data.map(d => ({
          id: d.id,
          name: d.name,
          keywords: d.keywords ?? [],
          postsCount: d.posts_count ?? 0,
          siteId: d.site_id ?? undefined,
          isSkip: (d as any).is_skip ?? false,
        }));
        allNewTopics.push(...mappedTopics);
      }
    }

    if (allNewTopics.length > 0) {
      set((state) => ({ topics: [...state.topics, ...allNewTopics] }));
    }
  },

  updateTopic: async (id, updates) => {
    const dbUpdates: Record<string, unknown> = {};
    if (updates.name !== undefined) dbUpdates.name = updates.name;
    if (updates.keywords !== undefined) dbUpdates.keywords = updates.keywords;
    if (updates.postsCount !== undefined) dbUpdates.posts_count = updates.postsCount;
    if (updates.siteId !== undefined) dbUpdates.site_id = updates.siteId;

    const { error } = await supabase
      .from('topics')
      .update(dbUpdates)
      .eq('id', id);

    if (!error) {
      set((state) => ({
        topics: state.topics.map((t) =>
          t.id === id ? { ...t, ...updates } : t
        ),
      }));
    }
  },

  removeTopic: async (id) => {
    const { error } = await supabase.from('topics').delete().eq('id', id);
    if (!error) {
      set((state) => ({
        topics: state.topics.filter((t) => t.id !== id),
      }));
    }
  },

  removeTopicsBulk: async (ids) => {
    if (ids.length === 0) return;

    // Delete in batches of 500 for better performance
    const batchSize = 500;
    const deletedIds: string[] = [];

    for (let i = 0; i < ids.length; i += batchSize) {
      const batch = ids.slice(i, i + batchSize);
      const { error } = await supabase
        .from('topics')
        .delete()
        .in('id', batch);

      if (!error) {
        deletedIds.push(...batch);
      }
    }

    if (deletedIds.length > 0) {
      const deletedSet = new Set(deletedIds);
      set((state) => ({
        topics: state.topics.filter((t) => !deletedSet.has(t.id)),
      }));
    }
  },

  // AI Settings
  aiSettings: defaultAISettings,
  setAISettingsFromCloud: (settings) => set({ aiSettings: settings }),

  setAISettings: async (settings) => {
    const userId = await getUserId();
    if (!userId) return;

    const newSettings = { ...get().aiSettings, ...settings };
    
    // Upsert AI settings
    const { error } = await supabase
      .from('ai_settings')
      .upsert({
        user_id: userId,
        mistral_api_key: newSettings.mistralApiKey,
        claude_api_key: newSettings.claudeApiKey,
        deepseek_api_key: newSettings.deepseekApiKey,
        openai_api_keys: newSettings.openaiApiKeys,
        default_provider: newSettings.defaultProvider,
        default_mistral_model: newSettings.defaultMistralModel,
        default_claude_model: newSettings.defaultClaudeModel,
        default_deepseek_model: newSettings.defaultDeepSeekModel,
        default_openai_model: newSettings.defaultOpenAIModel,
      } as any, {
        onConflict: 'user_id',
      });

    if (!error) {
      set({ aiSettings: newSettings });
    }
  },

  // UI State
  activeTab: 'dashboard',
  setActiveTab: (tab) => set({ activeTab: tab }),
  isGenerating: false,
  setIsGenerating: (generating) => set({ isGenerating: generating }),
}));
