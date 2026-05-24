export type AIProvider = 'mistral' | 'claude' | 'deepseek' | 'lovable-ai' | 'perplexity' | 'openai';

export type OpenAIModel =
  | 'openai/gpt-5'
  | 'openai/gpt-5-mini'
  | 'openai/gpt-5-nano'
  | 'openai/gpt-5.4'
  | 'openai/gpt-5.4-mini'
  | 'openai/gpt-5.5';

export type MistralModel = 
  | 'mistral-large-2512'
  | 'mistral-large-latest'
  | 'mistral-small-latest'
  | 'open-mistral-nemo'
  | 'codestral-latest'
  | 'ministral-3b-latest'
  | 'mistral-embed';

export type ClaudeModel = 
  | 'claude-sonnet-4-20250514'
  | 'claude-opus-4-20250514'
  | 'claude-haiku-4-5-20251001'
  | 'claude-3-5-sonnet-20241022';

export type DeepSeekModel =
  | 'deepseek-chat'
  | 'deepseek-reasoner'
  | 'deepseek-v4-flash';

export type PerplexityModel =
  | 'sonar'
  | 'sonar-pro';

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
  claudeApiKey: string;
  deepseekApiKey: string;
  openaiApiKeys: string[];
  defaultProvider: AIProvider;
  defaultMistralModel: MistralModel;
  defaultClaudeModel: ClaudeModel;
  defaultDeepSeekModel: DeepSeekModel;
  defaultPerplexityModel: PerplexityModel;
  defaultOpenAIModel: OpenAIModel;
}

export interface ContentTemplate {
  id: string;
  name: string;
  type: 'listicle' | 'howto' | 'review' | 'comparison' | 'article' | 'recipe' | 'infolist' | 'joke' | 'fashion_news';
  itemCount: number;
  includeImages: boolean;
  includeAffiliateLinks: boolean;
  tone: 'professional' | 'casual' | 'friendly' | 'authoritative';
  description?: string;
  introPrompt?: string;
  productPrompt?: string;
  contentPrompt?: string;
  section1Prompt?: string;
  section2Prompt?: string;
  headingPrompt?: string;
  recipePrompt?: string;
  conclusionPrompt?: string;
  themeColor?: string;
  fontFamily?: string;
  customTopImageUrl?: string;
  jokePrompt?: string;
  rssFeeds?: string[];
  rewritePrompt?: string;
}

export interface Topic {
  id: string;
  name: string;
  keywords: string[];
  postsCount: number;
  siteId?: string;
}
