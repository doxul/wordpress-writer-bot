import { create } from 'zustand';
import { supabase } from '@/integrations/supabase/client';
import type { GeneratedPost, WordPressConfig, WordPressSite, AISettings, ContentTemplate, Topic } from '@/types';

interface AppState {
  // Posts
  posts: GeneratedPost[];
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
  updateTemplate: (id: string, updates: Partial<ContentTemplate>) => Promise<void>;
  removeTemplate: (id: string) => Promise<void>;
  setTemplates: (templates: ContentTemplate[]) => void;

  // Topics
  topics: Topic[];
  addTopic: (topic: Omit<Topic, 'id'>) => Promise<void>;
  updateTopic: (id: string, updates: Partial<Topic>) => Promise<void>;
  removeTopic: (id: string) => Promise<void>;
  setTopics: (topics: Topic[]) => void;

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
    id: 'default-howto',
    name: 'How-To Guide',
    type: 'howto',
    itemCount: 5,
    includeImages: true,
    includeAffiliateLinks: false,
    tone: 'professional',
    introPrompt: 'Write a professional 2-paragraph introduction for a how-to guide about {{TOPIC}}. Explain why this guide is valuable and what the reader will learn. Be clear and authoritative.',
    productPrompt: 'Write a helpful 2-3 sentence description explaining how {{PRODUCT_TITLE}} can help with {{TOPIC}}. Focus on practical benefits and ease of use.',
  },
  {
    id: 'default-review',
    name: 'Product Review',
    type: 'review',
    itemCount: 1,
    includeImages: true,
    includeAffiliateLinks: true,
    tone: 'authoritative',
    introPrompt: 'Write an authoritative 2-paragraph introduction for an in-depth review about {{TOPIC}}. Establish credibility and explain what criteria you used for evaluation.',
    productPrompt: 'Write a detailed 3-4 sentence review of {{PRODUCT_TITLE}} for someone interested in {{TOPIC}}. Cover pros, cons, and who this product is best suited for.',
  },
  {
    id: 'default-comparison',
    name: 'Product Comparison',
    type: 'comparison',
    itemCount: 3,
    includeImages: true,
    includeAffiliateLinks: true,
    tone: 'professional',
    introPrompt: 'Write a professional 2-paragraph introduction for a comparison article about {{TOPIC}}. Explain why comparing options is important and what factors you will consider.',
    productPrompt: 'Write a balanced 2-3 sentence comparison description for {{PRODUCT_TITLE}} in the context of {{TOPIC}}. Highlight what makes this option stand out compared to alternatives.',
  },
  {
    id: 'default-article',
    name: 'Simple Info Article',
    type: 'article',
    itemCount: 0,
    includeImages: false,
    includeAffiliateLinks: false,
    tone: 'friendly',
    contentPrompt: 'Write a comprehensive, informative blog article about {{TOPIC}}. Include an engaging introduction, well-organized body paragraphs with helpful information, and a thoughtful conclusion. Use clear headings to structure the content. Write in a friendly, conversational tone. Aim for 800-1200 words.',
  },
];

const defaultAISettings: AISettings = {
  mistralApiKey: '',
  geminiApiKey: '',
  defaultProvider: 'mistral',
  defaultMistralModel: 'mistral-large-latest',
  defaultGeminiModel: 'gemini-1.5-flash',
};

const getUserId = async () => {
  const { data: { user } } = await supabase.auth.getUser();
  return user?.id;
};

export const useAppStore = create<AppState>()((set, get) => ({
  // Posts
  posts: [],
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
    wordpressConfig: { ...state.wordpressConfig, sites },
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
      };
      set((state) => ({
        wordpressConfig: {
          ...state.wordpressConfig,
          sites: [...state.wordpressConfig.sites, newSite],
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

    const { error } = await supabase
      .from('wordpress_sites')
      .update(dbUpdates)
      .eq('id', id);

    if (!error) {
      set((state) => ({
        wordpressConfig: {
          ...state.wordpressConfig,
          sites: state.wordpressConfig.sites.map((site) =>
            site.id === id ? { ...site, ...updates } : site
          ),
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
      })
      .select()
      .single();

    if (!error && data) {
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
      };
      set((state) => ({ templates: [...state.templates, newTemplate] }));
    }
  },

  updateTemplate: async (id, updates) => {
    // Skip if it's a default template (not in cloud)
    if (id.startsWith('default-')) {
      set((state) => ({
        templates: state.templates.map((t) =>
          t.id === id ? { ...t, ...updates } : t
        ),
      }));
      return;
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

    const { error } = await supabase
      .from('content_templates')
      .update(dbUpdates)
      .eq('id', id);

    if (!error) {
      set((state) => ({
        templates: state.templates.map((t) =>
          t.id === id ? { ...t, ...updates } : t
        ),
      }));
    }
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
  setTopics: (topics) => set({ topics }),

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
      })
      .select()
      .single();

    if (!error && data) {
      const newTopic: Topic = {
        id: data.id,
        name: data.name,
        keywords: data.keywords ?? [],
        postsCount: data.posts_count ?? 0,
        siteId: data.site_id ?? undefined,
      };
      set((state) => ({ topics: [...state.topics, newTopic] }));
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
        gemini_api_key: newSettings.geminiApiKey,
        default_provider: newSettings.defaultProvider,
        default_mistral_model: newSettings.defaultMistralModel,
        default_gemini_model: newSettings.defaultGeminiModel,
      }, {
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
