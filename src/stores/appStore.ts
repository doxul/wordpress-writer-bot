import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { GeneratedPost, WordPressConfig, WordPressSite, AISettings, ContentTemplate } from '@/types';

interface AppState {
  // Posts
  posts: GeneratedPost[];
  addPost: (post: GeneratedPost) => void;
  updatePost: (id: string, updates: Partial<GeneratedPost>) => void;
  removePost: (id: string) => void;
  clearPosts: () => void;

  // WordPress Config
  wordpressConfig: WordPressConfig;
  addWordPressSite: (site: WordPressSite) => void;
  updateWordPressSite: (id: string, updates: Partial<WordPressSite>) => void;
  removeWordPressSite: (id: string) => void;
  setDefaultSite: (id: string | null) => void;

  // Templates
  templates: ContentTemplate[];
  addTemplate: (template: ContentTemplate) => void;
  updateTemplate: (id: string, updates: Partial<ContentTemplate>) => void;
  removeTemplate: (id: string) => void;

  // AI Settings
  aiSettings: AISettings;
  setAISettings: (settings: Partial<AISettings>) => void;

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
    name: 'Gift Guide Listicle',
    type: 'listicle',
    itemCount: 10,
    includeImages: true,
    includeAffiliateLinks: true,
    tone: 'friendly',
  },
  {
    id: 'default-howto',
    name: 'How-To Guide',
    type: 'howto',
    itemCount: 5,
    includeImages: true,
    includeAffiliateLinks: false,
    tone: 'professional',
  },
  {
    id: 'default-review',
    name: 'Product Review',
    type: 'review',
    itemCount: 1,
    includeImages: true,
    includeAffiliateLinks: true,
    tone: 'authoritative',
  },
  {
    id: 'default-comparison',
    name: 'Product Comparison',
    type: 'comparison',
    itemCount: 3,
    includeImages: true,
    includeAffiliateLinks: true,
    tone: 'professional',
  },
];

const defaultAISettings: AISettings = {
  mistralApiKey: '',
  geminiApiKey: '',
  defaultProvider: 'mistral',
  defaultMistralModel: 'mistral-large-latest',
  defaultGeminiModel: 'gemini-1.5-flash',
};

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      // Posts
      posts: [],
      addPost: (post) => set((state) => ({ posts: [post, ...state.posts] })),
      updatePost: (id, updates) =>
        set((state) => ({
          posts: state.posts.map((post) =>
            post.id === id ? { ...post, ...updates } : post
          ),
        })),
      removePost: (id) =>
        set((state) => ({
          posts: state.posts.filter((post) => post.id !== id),
        })),
      clearPosts: () => set({ posts: [] }),

      // WordPress Config
      wordpressConfig: defaultWordPressConfig,
      addWordPressSite: (site) =>
        set((state) => ({
          wordpressConfig: {
            ...state.wordpressConfig,
            sites: [...state.wordpressConfig.sites, site],
            defaultSiteId: state.wordpressConfig.sites.length === 0 ? site.id : state.wordpressConfig.defaultSiteId,
          },
        })),
      updateWordPressSite: (id, updates) =>
        set((state) => ({
          wordpressConfig: {
            ...state.wordpressConfig,
            sites: state.wordpressConfig.sites.map((site) =>
              site.id === id ? { ...site, ...updates } : site
            ),
          },
        })),
      removeWordPressSite: (id) =>
        set((state) => ({
          wordpressConfig: {
            ...state.wordpressConfig,
            sites: state.wordpressConfig.sites.filter((site) => site.id !== id),
            defaultSiteId: state.wordpressConfig.defaultSiteId === id ? null : state.wordpressConfig.defaultSiteId,
          },
        })),
      setDefaultSite: (id) =>
        set((state) => ({
          wordpressConfig: { ...state.wordpressConfig, defaultSiteId: id },
        })),

      // Templates
      templates: defaultTemplates,
      addTemplate: (template) =>
        set((state) => ({ templates: [...state.templates, template] })),
      updateTemplate: (id, updates) =>
        set((state) => ({
          templates: state.templates.map((t) =>
            t.id === id ? { ...t, ...updates } : t
          ),
        })),
      removeTemplate: (id) =>
        set((state) => ({
          templates: state.templates.filter((t) => t.id !== id),
        })),

      // AI Settings
      aiSettings: defaultAISettings,
      setAISettings: (settings) =>
        set((state) => ({
          aiSettings: { ...state.aiSettings, ...settings },
        })),

      // UI State
      activeTab: 'dashboard',
      setActiveTab: (tab) => set({ activeTab: tab }),
      isGenerating: false,
      setIsGenerating: (generating) => set({ isGenerating: generating }),
    }),
    {
      name: 'wp-ai-publisher-storage',
      partialize: (state) => ({
        wordpressConfig: state.wordpressConfig,
        aiSettings: state.aiSettings,
        posts: state.posts,
        templates: state.templates,
      }),
    }
  )
);
