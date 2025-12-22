import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { GeneratedPost, WordPressConfig, AISettings, AIProvider, MistralModel, GeminiModel } from '@/types';

interface AppState {
  // Posts
  posts: GeneratedPost[];
  addPost: (post: GeneratedPost) => void;
  updatePost: (id: string, updates: Partial<GeneratedPost>) => void;
  removePost: (id: string) => void;
  clearPosts: () => void;

  // WordPress Config
  wordpressConfig: WordPressConfig;
  setWordPressConfig: (config: Partial<WordPressConfig>) => void;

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
  siteUrl: '',
  username: '',
  applicationPassword: '',
  isConnected: false,
};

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
      setWordPressConfig: (config) =>
        set((state) => ({
          wordpressConfig: { ...state.wordpressConfig, ...config },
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
      }),
    }
  )
);
