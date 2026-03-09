export type AIProvider = 'mistral' | 'gemini' | 'deepseek' | 'lovable-ai';

export type MistralModel = 
  | 'mistral-large-2512'
  | 'mistral-large-latest'
  | 'mistral-small-latest'
  | 'open-mistral-nemo'
  | 'codestral-latest'
  | 'ministral-3b-latest'
  | 'mistral-embed';

export type GeminiModel = 
  | 'gemini-1.5-flash'
  | 'gemini-1.5-pro'
  | 'gemini-1.0-pro';

export type DeepSeekModel =
  | 'deepseek-chat'
  | 'deepseek-reasoner';

export type PostStatus = 'draft' | 'generating' | 'ready' | 'scheduled' | 'published' | 'failed' | 'error';

export interface GeneratedPost {
  id: string;
  title: string;
  content: string;
  excerpt: string;
  keywords: string[];
  status: PostStatus;
  scheduledTime?: Date;
  publishedAt?: Date;
  aiProvider: AIProvider;
  aiModel: string;
  createdAt: Date;
  wordpressPostId?: number;
  error?: string;
  siteId?: string;
}

export interface WordPressSite {
  id: string;
  name: string;
  siteUrl: string;
  username: string;
  applicationPassword: string;
  isConnected: boolean;
  amazonAffiliateTag?: string;
}

export interface WordPressConfig {
  sites: WordPressSite[];
  defaultSiteId: string | null;
}

export interface BulkGenerationConfig {
  topics: string[];
  aiProvider: AIProvider;
  aiModel: string;
  scheduleInterval: number; // in minutes
  startImmediately: boolean;
  publishDirectly: boolean;
}

export interface AISettings {
  mistralApiKey: string;
  geminiApiKey: string;
  deepseekApiKey: string;
  defaultProvider: AIProvider;
  defaultMistralModel: MistralModel;
  defaultGeminiModel: GeminiModel;
  defaultDeepSeekModel: DeepSeekModel;
}

export interface ContentTemplate {
  id: string;
  name: string;
  type: 'listicle' | 'howto' | 'review' | 'comparison' | 'article';
  itemCount: number;
  includeImages: boolean;
  includeAffiliateLinks: boolean;
  tone: 'professional' | 'casual' | 'friendly' | 'authoritative';
  description?: string;
  introPrompt?: string;
  productPrompt?: string;
  contentPrompt?: string; // For article type - simple content generation prompt
  section1Prompt?: string; // For article type - section 1 prompt
  section2Prompt?: string; // For article type - section 2 prompt
}

export interface Topic {
  id: string;
  name: string;
  keywords: string[];
  postsCount: number;
  siteId?: string;
}
