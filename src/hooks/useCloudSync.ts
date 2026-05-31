import { useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAppStore } from '@/stores/appStore';
import type { User } from '@supabase/supabase-js';
import type { GeneratedPost, WordPressSite, ContentTemplate, AISettings, Topic } from '@/types';

export function useCloudSync(user: User | null) {
  const {
    wordpressConfig,
    setPosts,
    setPostCounts,
    setWordPressSites,
    setTemplates,
    setTopics,
    setTopicCountTotal,
    setTopicCountsBySite,
    setAISettingsFromCloud,
    setDefaultSiteId,
  } = useAppStore();

  // Load data from cloud on user change
  useEffect(() => {
    if (!user) return;

    const loadFromCloud = async () => {
      try {
        // Load WordPress sites
        const { data: sites } = await supabase
          .from('wordpress_sites')
          .select('*')
          .order('created_at', { ascending: true });

        if (sites && sites.length > 0) {
          const mappedSites: WordPressSite[] = sites.map((s) => ({
            id: s.id,
            name: s.name,
            siteUrl: s.site_url,
            username: s.username,
            applicationPassword: s.application_password,
            isConnected: s.is_connected ?? true,
            amazonAffiliateTag: s.amazon_affiliate_tag ?? undefined,
          }));
          setWordPressSites(mappedSites);
          // Set first site as default if none set
          if (!wordpressConfig.defaultSiteId && mappedSites.length > 0) {
            setDefaultSiteId(mappedSites[0].id);
          }
        }

        // Load templates - merge cloud templates with defaults that aren't in cloud yet
        const { data: cloudTemplates } = await supabase
          .from('content_templates')
          .select('*')
          .order('created_at', { ascending: true });

        if (cloudTemplates && cloudTemplates.length > 0) {
          // Joke-only override: a row of type='joke' with is_default=true is merged onto the local default-joke seed
          const jokeOverride = cloudTemplates.find(
            (t) => t.type === 'joke' && (t as any).is_default === true
          );
          const regularRows = cloudTemplates.filter((t) => t !== jokeOverride);

          const mappedTemplates: ContentTemplate[] = regularRows.map((t) => ({
            id: t.id,
            name: t.name,
            type: t.type as ContentTemplate['type'],
            itemCount: t.item_count ?? 10,
            includeImages: t.include_images ?? true,
            includeAffiliateLinks: t.include_affiliate_links ?? true,
            tone: (t.tone ?? 'friendly') as ContentTemplate['tone'],
            description: t.description ?? undefined,
            introPrompt: t.intro_prompt ?? undefined,
            productPrompt: t.product_prompt ?? undefined,
            contentPrompt: t.content_prompt ?? undefined,
            section1Prompt: (t as any).section_1_prompt ?? undefined,
            section2Prompt: (t as any).section_2_prompt ?? undefined,
            headingPrompt: (t as any).heading_prompt ?? undefined,
            recipePrompt: (t as any).recipe_prompt ?? undefined,
            conclusionPrompt: (t as any).conclusion_prompt ?? undefined,
            themeColor: (t as any).theme_color ?? undefined,
            fontFamily: (t as any).font_family ?? undefined,
            customTopImageUrl: (t as any).custom_top_image_url ?? undefined,
            jokePrompt: (t as any).joke_prompt ?? undefined,
            rssFeeds: (t as any).rss_feeds ?? undefined,
            rewritePrompt: (t as any).rewrite_prompt ?? undefined,
          }));
          // Keep default templates that don't have a cloud counterpart (by type),
          // and ALWAYS keep the default-joke seed (merging joke override values into it).
          const cloudTypes = new Set(mappedTemplates.map(t => t.type));
          const { templates: currentTemplates } = useAppStore.getState();
          const defaultsToKeep = currentTemplates
            .filter((t) => t.id.startsWith('default-') && (t.id === 'default-joke' || !cloudTypes.has(t.type)))
            .map((t) => {
              if (t.id === 'default-joke' && jokeOverride) {
                return {
                  ...t,
                  name: jokeOverride.name ?? t.name,
                  tone: ((jokeOverride.tone ?? t.tone) as ContentTemplate['tone']),
                  description: jokeOverride.description ?? t.description,
                  fontFamily: (jokeOverride as any).font_family ?? t.fontFamily,
                  jokePrompt: (jokeOverride as any).joke_prompt ?? t.jokePrompt,
                };
              }
              return t;
            });
          setTemplates([...mappedTemplates, ...defaultsToKeep]);
        }

        // Load only a small slice of topics for fast UI rendering.
        // Real per-site counts are fetched via head-only count queries.
        const TOPICS_PREVIEW_LIMIT = 2000;
        const sitesForCounts = useAppStore.getState().wordpressConfig.sites;

        const [topicsSliceRes, topicTotalRes, ...siteCountResults] = await Promise.all([
          supabase
            .from('topics')
            .select('*')
            .order('sort_order', { ascending: true, nullsFirst: false })
            .order('created_at', { ascending: true })
            .limit(TOPICS_PREVIEW_LIMIT),
          supabase.from('topics').select('id', { count: 'exact', head: true }),
          ...sitesForCounts.map((s) =>
            supabase
              .from('topics')
              .select('id', { count: 'exact', head: true })
              .eq('site_id', s.id)
          ),
        ]);

        const cloudTopics = topicsSliceRes.data;
        if (cloudTopics && cloudTopics.length > 0) {
          const mappedTopics: Topic[] = cloudTopics.map((t) => ({
            id: t.id,
            name: t.name,
            keywords: t.keywords ?? [],
            postsCount: t.posts_count ?? 0,
            siteId: t.site_id ?? undefined,
          }));
          setTopics(mappedTopics);
        }

        setTopicCountTotal(topicTotalRes.count ?? 0);
        const countsBySite: Record<string, number> = {};
        sitesForCounts.forEach((s, i) => {
          countsBySite[s.id] = siteCountResults[i]?.count ?? 0;
        });
        setTopicCountsBySite(countsBySite);

        // Load only the 500 most recent posts (single request) +
        // lightweight aggregate counts in parallel. Loading all 100k+ posts
        // on every login was the main cause of app slowness.
        const [
          recentRes,
          totalRes,
          publishedRes,
          scheduledRes,
          readyRes,
          draftRes,
        ] = await Promise.all([
          supabase
            .from('posts')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(500),
          supabase.from('posts').select('id', { count: 'exact', head: true }),
          supabase.from('posts').select('id', { count: 'exact', head: true }).eq('status', 'published'),
          supabase.from('posts').select('id', { count: 'exact', head: true }).eq('status', 'scheduled'),
          supabase.from('posts').select('id', { count: 'exact', head: true }).eq('status', 'ready'),
          supabase.from('posts').select('id', { count: 'exact', head: true }).eq('status', 'draft'),
        ]);

        const cloudPosts = recentRes.data;
        if (cloudPosts && cloudPosts.length > 0) {
          const mappedPosts: GeneratedPost[] = cloudPosts.map((p) => ({
            id: p.id,
            title: p.title,
            content: p.content ?? '',
            excerpt: p.excerpt ?? '',
            keywords: p.keywords ?? [],
            status: p.status as GeneratedPost['status'],
            scheduledTime: p.scheduled_time ? new Date(p.scheduled_time) : undefined,
            publishedAt: p.published_at ? new Date(p.published_at) : undefined,
            aiProvider: p.ai_provider as GeneratedPost['aiProvider'],
            aiModel: p.ai_model,
            createdAt: new Date(p.created_at),
            wordpressPostId: p.wordpress_post_id ?? undefined,
            error: p.error ?? undefined,
          }));
          setPosts(mappedPosts);
        }

        setPostCounts({
          total: totalRes.count ?? 0,
          published: publishedRes.count ?? 0,
          scheduled: scheduledRes.count ?? 0,
          ready: readyRes.count ?? 0,
          draft: draftRes.count ?? 0,
        });

        // Load AI settings
        const { data: cloudSettings } = await supabase
          .from('ai_settings')
          .select('*')
          .maybeSingle();

        if (cloudSettings) {
          setAISettingsFromCloud({
            mistralApiKey: cloudSettings.mistral_api_key ?? '',
            claudeApiKey: (cloudSettings as any).claude_api_key ?? '',
            deepseekApiKey: cloudSettings.deepseek_api_key ?? '',
            openaiApiKeys: ((cloudSettings as any).openai_api_keys ?? []) as string[],
            defaultProvider: (cloudSettings.default_provider ?? 'mistral') as AISettings['defaultProvider'],
            defaultMistralModel: (cloudSettings.default_mistral_model ?? 'mistral-large-2512') as AISettings['defaultMistralModel'],
            defaultClaudeModel: ((cloudSettings as any).default_claude_model ?? 'claude-sonnet-4-20250514') as AISettings['defaultClaudeModel'],
            defaultDeepSeekModel: (cloudSettings.default_deepseek_model ?? 'deepseek-chat') as AISettings['defaultDeepSeekModel'],
            defaultOpenAIModel: ((cloudSettings as any).default_openai_model ?? 'openai/gpt-5-mini') as AISettings['defaultOpenAIModel'],
          });
        }
      } catch (error) {
        console.error('Error loading from cloud:', error);
      }
    };

    loadFromCloud();
  }, [user?.id]);

  return { user };
}
