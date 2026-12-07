import { useState, useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { preferredPluralTopic } from '../../../supabase/functions/_shared/plural-topics';
import { loadBulkTopicPages } from '@/lib/bulkTopics';
import { FileStack, Play, Clock, Sparkles, Globe, LayoutTemplate, Check, X, Loader2, Pause, Trash2, Calendar, AlertTriangle, RotateCcw, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Progress } from '@/components/ui/progress';
import { Input } from '@/components/ui/input';
import { Calendar as CalendarPicker } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { format } from 'date-fns';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/stores/appStore';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import type { AIProvider } from '@/types';
import { DEEPINFRA_DEFAULT_MODEL, DEEPINFRA_RECIPE_HYBRID_MODEL, DEEPINFRA_LISTICLE_LLAMA_ONLY, DEEPINFRA_LISTICLE_LLAMA_QWEN, DEEPINFRA_LISTICLE_DEEPSEEK_ONLY, DEEPINFRA_L27_TURBO, DEEPINFRA_L27_LITE, resolveBulkModel } from '@/lib/bulkModelSelection';

const mistralModels = [
  { value: 'mistral-large-2512', label: 'mistral-large-2512 (mistral large 3)' },
  { value: 'ministral-3b-latest', label: 'Ministral 3 3B v25.12' },
  { value: 'ministral-8b-latest', label: 'Ministral 3 8B v25.12' },
  { value: 'mistral-small-latest', label: 'Mistral Small 4 v26.03' },
];

const claudeModels = [
  { value: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4' },
  { value: 'claude-opus-4-20250514', label: 'Claude Opus 4' },
  { value: 'claude-haiku-4-5-20251001', label: 'Claude Haiku 4.5 (Fast)' },
  { value: 'claude-3-5-sonnet-20241022', label: 'Claude 3.5 Sonnet' },
];

const zaiModels = [
  { value: 'glm-5.3-flash', label: 'GLM 5.3 Flash (Recommended)' },
  { value: 'glm-4.7-flash', label: 'GLM 4.7 Flash (Free — experimental)' },
  { value: 'glm-4.5-flash', label: 'GLM 4.5 Flash (Free — experimental)' },
];

const deepinfraModels = [
  { value: DEEPINFRA_DEFAULT_MODEL, label: 'Mistral Small 24B (batch rate, results within 24h)' },
  { value: DEEPINFRA_RECIPE_HYBRID_MODEL, label: 'Llama 3.1 8B' },
  { value: 'meta-llama/Meta-Llama-3.1-70B-Instruct', label: 'Llama 3.1 70B' },
  { value: 'deepseek-ai/DeepSeek-V4-Flash-0731', label: 'DeepSeek V4 Flash' },
];

const deepinfraRecipeModels = [
  { value: DEEPINFRA_RECIPE_HYBRID_MODEL, label: 'Hybrid: Llama 3.1 8B + Mistral Small 24B' },
  { value: DEEPINFRA_DEFAULT_MODEL, label: 'Mistral Small 24B (all sections)' },
  { value: 'meta-llama/Meta-Llama-3.1-70B-Instruct', label: 'Llama 3.1 70B (all sections)' },
  { value: 'deepseek-ai/DeepSeek-V4-Flash-0731', label: 'DeepSeek V4 Flash (all sections)' },
];

const deepinfraListicleModels = [
  { value: DEEPINFRA_LISTICLE_LLAMA_ONLY, label: 'Llama 3.1 8B (all steps)' },
  { value: DEEPINFRA_LISTICLE_LLAMA_QWEN, label: 'Hybrid: Llama 3.1 8B + Qwen 2.5 7B' },
  { value: DEEPINFRA_LISTICLE_DEEPSEEK_ONLY, label: 'DeepSeek V4 Flash (all steps)' },
];

const deepinfra2027Models = [
  { value: DEEPINFRA_L27_TURBO, label: 'Hybrid: Llama 3.1 8B Turbo + Llama 3.2 1B (Economy Turbo)' },
  { value: DEEPINFRA_L27_LITE, label: 'Economy Lite: Llama 3.1 8B Turbo single pass (lowest input cost)' },
  { value: DEEPINFRA_LISTICLE_LLAMA_ONLY, label: 'Hybrid: Llama 3.1 8B + Llama 3.2 1B (Economy)' },
  ...deepinfraListicleModels.slice(1),
];

const deepseekModels = [
  { value: 'deepseek-chat', label: 'DeepSeek V3 (Chat)' },
  { value: 'deepseek-reasoner', label: 'DeepSeek R1 (Reasoner)' },
  { value: 'deepseek-v4-flash', label: 'DeepSeek V4 Flash (Fast)' },
];

const googleModels = [
  { value: 'google/gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro (Latest)' },
  { value: 'google/gemini-3-flash-preview', label: 'Gemini 3 Flash (Fast)' },
  { value: 'google/gemini-2.5-pro', label: 'Gemini 2.5 Pro (Most Capable)' },
  { value: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash (Balanced)' },
  { value: 'google/gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash Lite (Cheapest)' },
];


const openaiModels = [
  { value: 'openai/gpt-5', label: 'GPT-5 (Most Capable)' },
  { value: 'openai/gpt-5-mini', label: 'GPT-5 Mini (Balanced)' },
  { value: 'openai/gpt-5-nano', label: 'GPT-5 Nano (Fastest)' },
  { value: 'openai/gpt-5.4', label: 'GPT-5.4 (Reasoning)' },
  { value: 'openai/gpt-5.4-mini', label: 'GPT-5.4 Mini' },
  { value: 'openai/gpt-5.5', label: 'GPT-5.5 (Latest)' },
];

interface TopicStatus {
  id: string;
  name: string;
  selected: boolean;
  isSkip?: boolean;
  status: 'pending' | 'generating' | 'publishing' | 'done' | 'error';
  error?: string;
}

interface BulkJob {
  id: string;
  site_id: string | null;
  template_id: string;
  topics: unknown;
  status: string;
  current_index: number;
  total_count: number;
  completed_posts: unknown[];
  failed_posts: unknown[];
  error: string | null;
  auto_publish: boolean;
  created_at: string;
  updated_at: string;
  schedule_interval_hours?: number;
  schedule_first_immediate?: boolean;
  current_activity?: string | null;
  use_batch?: boolean;
  batch_phase?: string | null;
}

const STUCK_THRESHOLD_MS = 15 * 60 * 1000; // 15 minutes

function isJobStuck(job: BulkJob): boolean {
  if (job.status !== 'running') return false;
  const updatedAt = new Date(job.updated_at || job.created_at).getTime();
  return Date.now() - updatedAt > STUCK_THRESHOLD_MS;
}

export function BulkGenerator() {
  const { aiSettings, wordpressConfig, templates } = useAppStore();
  const { toast } = useToast();
  
  const [topicStatuses, setTopicStatuses] = useState<TopicStatus[]>([]);
  const [selectedSiteId, setSelectedSiteId] = useState<string>('');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(templates?.[0]?.id || '');
  const [provider, setProvider] = useState<AIProvider>(aiSettings.defaultProvider);
  const [model, setModel] = useState<string>(
    provider === 'mistral' ? aiSettings.defaultMistralModel :
    provider === 'deepseek' ? aiSettings.defaultDeepSeekModel :
    provider === 'lovable-ai' ? 'google/gemini-3-flash-preview' :
    provider === 'openai' ? aiSettings.defaultOpenAIModel :
    provider === 'zai' ? 'glm-5.3-flash' :
    provider === 'deepinfra' ? DEEPINFRA_DEFAULT_MODEL :
    aiSettings.defaultClaudeModel
  );
  const [factsModel, setFactsModel] = useState<string>('mistral-large-2512');
  const [autoPublish, setAutoPublish] = useState(true);
  const [skipDuplicateCheck, setSkipDuplicateCheck] = useState(false);
  const [publishPrivate, setPublishPrivate] = useState(false);
  const [prioritizeCreator, setPrioritizeCreator] = useState(true);
  const [useResearch, setUseResearch] = useState(false);
  const [useBatch, setUseBatch] = useState(false);
  const [styleColor, setStyleColor] = useState('');
  const [styleFont, setStyleFont] = useState('');
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [scheduleIntervalHours, setScheduleIntervalHours] = useState(4);
  const [scheduleIntervalUnit, setScheduleIntervalUnit] = useState<'minutes' | 'hours'>('hours');
  const [scheduleIntervalMinutes, setScheduleIntervalMinutes] = useState(15);
  const [scheduleStartDate, setScheduleStartDate] = useState<Date | undefined>(undefined);
  const [scheduleStartTime, setScheduleStartTime] = useState('09:00');
  const [activeJobs, setActiveJobs] = useState<BulkJob[]>([]);
  const [isStartingJob, setIsStartingJob] = useState(false);
  const [topicsPage, setTopicsPage] = useState(0);
  const TOPICS_PER_PAGE = 10;

  const scheduleStartAt = useMemo(() => {
    if (!scheduleStartDate) return null;
    const [h, m] = (scheduleStartTime || '00:00').split(':').map((v) => parseInt(v, 10) || 0);
    const d = new Date(scheduleStartDate);
    d.setHours(h, m, 0, 0);
    return d;
  }, [scheduleStartDate, scheduleStartTime]);



  const sites = wordpressConfig?.sites || [];
  const selectedSite = sites.find(s => s.id === selectedSiteId);
  const selectedTemplate = templates?.find(t => t.id === selectedTemplateId);
  const isTop3Like = selectedTemplate?.type === 'listicle_top3' || selectedTemplate?.type === 'listicle_2027';
  const isDeepinfraRecipe = provider === 'deepinfra' && selectedTemplate?.type === 'recipe';
  const selectedModel = resolveBulkModel(provider, selectedTemplate?.type, model);

  // The global store is a recent-topic preview and may contain none for this site.
  // Separate query keys prevent a slow previous website request replacing this list.
  const siteTopicsQuery = useQuery({
    queryKey: ['bulk-topics', selectedSiteId],
    enabled: !!selectedSiteId,
    queryFn: () => loadBulkTopicPages(async (from, to) => {
      const { data, error } = await supabase
        .from('topics')
        .select('id, name, is_skip')
        .eq('site_id', selectedSiteId)
        .order('sort_order', { ascending: true, nullsFirst: false })
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to);
      if (error) throw error;
      return data ?? [];
    }),
  });
  const filteredTopics = useMemo(() => {
    return (siteTopicsQuery.data ?? []).map(t => ({
      id: t.id, name: t.name, isSkip: t.is_skip,
    }));
  }, [siteTopicsQuery.data]);

  // Update topic statuses when site changes
  useEffect(() => {
    setTopicStatuses(filteredTopics.map(t => ({
      id: t.id,
      name: t.name,
      selected: true,
      isSkip: (t as any).isSkip ?? false,
      status: 'pending',
    })));
    setTopicsPage(0);
  }, [filteredTopics]);

  const totalTopicPages = Math.ceil(topicStatuses.length / TOPICS_PER_PAGE);
  const paginatedTopicStatuses = useMemo(
    () => topicStatuses.slice(topicsPage * TOPICS_PER_PAGE, topicsPage * TOPICS_PER_PAGE + TOPICS_PER_PAGE),
    [topicStatuses, topicsPage]
  );


  // Fetch active jobs on mount and subscribe to real-time updates
  useEffect(() => {
    const fetchJobs = async () => {
      const { data, error } = await supabase
        .from('bulk_generation_jobs')
        // Skip the large `topics` list (not shown here) to keep this 10s poll light.
        .select('id, user_id, site_id, template_id, status, current_index, total_count, completed_posts, failed_posts, error, auto_publish, created_at, updated_at, schedule_interval_hours, schedule_first_immediate, ai_provider, ai_model, skip_duplicate_check, prompt_tokens, completion_tokens, total_tokens, ai_calls_count, use_research, schedule_interval_minutes, current_activity, use_batch, batch_phase, schedule_start_at, facts_model, heartbeat_at, recipe_card_model')
        .in('status', ['pending', 'running', 'paused'])
        .order('created_at', { ascending: false });

      if (!error && data) {
        setActiveJobs(data as unknown as BulkJob[]);
      }
    };

    fetchJobs();

    // Polling fallback: re-fetch active jobs every 10 seconds to handle
    // realtime payload size limits that cause silent drops on large JSONB columns
    const pollInterval = setInterval(fetchJobs, 10000);

    // Subscribe to real-time updates
    const channel = supabase
      .channel('bulk-jobs')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'bulk_generation_jobs',
        },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            setActiveJobs(prev => [payload.new as BulkJob, ...prev]);
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new as BulkJob;
            if (updated.status === 'completed' || updated.status === 'cancelled') {
              setActiveJobs(prev => prev.filter(j => j.id !== updated.id));
            } else {
              // Realtime omits large unchanged columns (completed_posts / failed_posts)
              // on heartbeat updates. Merge and keep the last known arrays so the
              // stats don't flash back to 0 until the next poll.
              setActiveJobs(prev => prev.map(j => {
                if (j.id !== updated.id) return j;
                const merged: any = { ...j };
                for (const [k, v] of Object.entries(updated)) {
                  if (v !== undefined) merged[k] = v;
                }
                if (!Array.isArray((updated as any).completed_posts)) merged.completed_posts = j.completed_posts;
                if (!Array.isArray((updated as any).failed_posts)) merged.failed_posts = j.failed_posts;
                // Never let a shorter/empty payload wipe a longer known list
                if ((merged.completed_posts?.length ?? 0) < (j.completed_posts?.length ?? 0)) merged.completed_posts = j.completed_posts;
                return merged as BulkJob;
              }));
            }
          } else if (payload.eventType === 'DELETE') {
            setActiveJobs(prev => prev.filter(j => j.id !== (payload.old as any).id));
          }
        }
      )
      .subscribe();

    return () => {
      clearInterval(pollInterval);
      supabase.removeChannel(channel);
    };
  }, []);

  const toggleTopicSelection = (topicId: string) => {
    setTopicStatuses(prev => prev.map(t => 
      t.id === topicId ? { ...t, selected: !t.selected } : t
    ));
  };

  const selectAllTopics = () => {
    setTopicStatuses(prev => prev.map(t => ({ ...t, selected: true })));
  };

  const deselectAllTopics = () => {
    setTopicStatuses(prev => prev.map(t => ({ ...t, selected: false })));
  };

  const handleProviderChange = (newProvider: AIProvider) => {
    setProvider(newProvider);
    if (newProvider === 'mistral') setModel(aiSettings.defaultMistralModel);
    else if (newProvider === 'deepseek') setModel(aiSettings.defaultDeepSeekModel);
    else if (newProvider === 'lovable-ai') setModel('google/gemini-3-flash-preview');
    else if (newProvider === 'openai') setModel(aiSettings.defaultOpenAIModel);
    else if (newProvider === 'zai') setModel('glm-5.3-flash');
    else if (newProvider === 'deepinfra') setModel(DEEPINFRA_DEFAULT_MODEL);
    else setModel(aiSettings.defaultClaudeModel);
  };

  const handleStartBulkGeneration = async () => {
    const selectedTopics = topicStatuses.filter(t => t.selected);
    
    if (selectedTopics.length === 0) {
      toast({
        title: 'No topics selected',
        description: 'Please select at least one topic.',
        variant: 'destructive',
      });
      return;
    }

    if (!selectedSiteId || !selectedSite) {
      toast({
        title: 'Website required',
        description: 'Please select a WordPress site.',
        variant: 'destructive',
      });
      return;
    }

    if (!selectedTemplateId || !selectedTemplate) {
      toast({
        title: 'Template required',
        description: 'Please select a content template.',
        variant: 'destructive',
      });
      return;
    }

    setIsStartingJob(true);

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not authenticated');

      // If user selected ALL loaded topics and the site has more topics in DB
      // than were loaded into memory, fetch the full list from DB so the bulk
      // job runs against every topic for this site.
      const fullSiteCount = filteredTopics.length;
      let topicsForJob: Array<{ name: string; keywords: string[]; is_skip?: boolean }> =
        selectedTopics.map(t => ({ name: t.name, keywords: [], is_skip: !!t.isSkip }));

      if (
        selectedTopics.length === topicStatuses.length &&
        fullSiteCount > topicStatuses.length
      ) {
        toast({
          title: 'Loading all topics…',
          description: `Fetching all ${fullSiteCount} topics for this site.`,
        });
        const PAGE = 1000;
        const all: Array<{ name: string; keywords: string[]; is_skip?: boolean }> = [];
        let from = 0;
        while (true) {
          const { data, error } = await supabase
            .from('topics')
            .select('name, keywords, is_skip')
            .eq('site_id', selectedSiteId)
            .order('sort_order', { ascending: true, nullsFirst: false })
            .order('created_at', { ascending: true })
            .range(from, from + PAGE - 1);
          if (error) throw error;
          if (!data || data.length === 0) break;
          all.push(...data.map((d: any) => ({ name: d.name, keywords: d.keywords ?? [], is_skip: !!d.is_skip })));
          if (data.length < PAGE) break;
          from += PAGE;
        }
        if (all.length > 0) topicsForJob = all;
      }

      // Canonicalize only new jobs; never rename topics in existing paid batches.
      if (!skipDuplicateCheck) {
        const { data: siteRules, error } = await supabase.from('wordpress_sites').select('niche').eq('id', selectedSiteId).single();
        if (error) throw error;
        if (!/net\s*worth|biograph|celebrit/i.test(siteRules.niche || '')) {
          topicsForJob = topicsForJob.map(t => t.is_skip ? t : { ...t, name: preferredPluralTopic(t.name) });
        }
      }

      // Create the job in the database
      const { data: job, error: createError } = await supabase
        .from('bulk_generation_jobs')
        .insert({
          user_id: user.id,
          site_id: selectedSiteId,
          template_id: selectedTemplateId,
          topics: topicsForJob,
          status: 'pending',
          current_index: 0,
          total_count: topicsForJob.length,
          auto_publish: autoPublish,
          schedule_interval_hours: scheduleEnabled && scheduleIntervalUnit === 'hours' ? scheduleIntervalHours : 0,
          schedule_interval_minutes: scheduleEnabled && scheduleIntervalUnit === 'minutes' ? scheduleIntervalMinutes : 0,
          schedule_first_immediate: true,
          schedule_start_at: scheduleEnabled ? (scheduleStartAt ? scheduleStartAt.toISOString() : null) : null,
          ai_provider: provider,
          ai_model: selectedModel,
          facts_model: factsModel,
          skip_duplicate_check: skipDuplicateCheck,
          publish_private: publishPrivate,
          prioritize_creator: prioritizeCreator,
          use_research: useResearch,
          use_batch: useBatch,
          style_color: isTop3Like && /^#[0-9a-fA-F]{6}$/.test(styleColor) ? styleColor : null,
          style_font: isTop3Like && styleFont ? styleFont : null,
        })
        .select()
        .single();

      if (createError) throw createError;

      // Start the background job
      const { error: invokeError } = await supabase.functions.invoke('bulk-generate', {
        body: { jobId: job.id },
      });

      if (invokeError) {
        // Clean up the job if we couldn't start it
        await supabase.from('bulk_generation_jobs').delete().eq('id', job.id);
        throw invokeError;
      }

      toast({
        title: 'Bulk generation started!',
        description: `Processing ${selectedTopics.length} topics in the background. You can close this tab.`,
      });

      // Reset selection
      setTopicStatuses(prev => prev.map(t => ({ ...t, selected: false })));

    } catch (error) {
      console.error('Error starting bulk generation:', error);
      toast({
        title: 'Failed to start',
        description: error instanceof Error ? error.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setIsStartingJob(false);
    }
  };

  const handleCancelJob = async (jobId: string) => {
    try {
      await supabase
        .from('bulk_generation_jobs')
        .update({ status: 'cancelled' })
        .eq('id', jobId);

      toast({
        title: 'Job cancelled',
        description: 'The bulk generation job has been cancelled.',
      });
    } catch (error) {
      console.error('Error cancelling job:', error);
    }
  };

  const handlePauseJob = async (jobId: string) => {
    try {
      await supabase
        .from('bulk_generation_jobs')
        .update({ status: 'paused' })
        .eq('id', jobId);

      toast({
        title: 'Job paused',
        description: 'The bulk generation job has been paused. You can resume it later.',
      });
    } catch (error) {
      console.error('Error pausing job:', error);
    }
  };

  const handleResumeJob = async (jobId: string) => {
    try {
      // Update status to pending so the function knows to continue
      await supabase
        .from('bulk_generation_jobs')
        .update({ status: 'pending' })
        .eq('id', jobId);

      // Invoke the bulk-generate function to restart processing
      const { error: invokeError } = await supabase.functions.invoke('bulk-generate', {
        body: { jobId },
      });

      if (invokeError) {
        throw invokeError;
      }

      toast({
        title: 'Job resumed',
        description: 'The bulk generation job has been resumed.',
      });
    } catch (error) {
      console.error('Error resuming job:', error);
      toast({
        title: 'Failed to resume',
        description: error instanceof Error ? error.message : 'Unknown error',
        variant: 'destructive',
      });
    }
  };

  const handleRestartStuckJob = async (jobId: string) => {
    try {
      // Re-invoke the edge function without changing status (it's already 'running')
      // The function will pick up from current_index
      const { error: invokeError } = await supabase.functions.invoke('bulk-generate', {
        body: { jobId },
      });

      if (invokeError) {
        throw invokeError;
      }

      toast({
        title: 'Job restarted',
        description: 'The stalled job has been re-triggered and will continue from where it stopped.',
      });
    } catch (error) {
      console.error('Error restarting stuck job:', error);
      toast({
        title: 'Failed to restart',
        description: error instanceof Error ? error.message : 'Unknown error',
        variant: 'destructive',
      });
    }
  };

  const models = provider === 'mistral' ? mistralModels : provider === 'deepseek' ? deepseekModels : provider === 'lovable-ai' ? googleModels : provider === 'openai' ? openaiModels : provider === 'zai' ? zaiModels : provider === 'deepinfra' ? (selectedTemplate?.type === 'listicle_2027' ? deepinfra2027Models : isTop3Like ? deepinfraListicleModels : isDeepinfraRecipe ? deepinfraRecipeModels : deepinfraModels) : claudeModels;
  const selectedCount = topicStatuses.filter(t => t.selected).length;

  const getSiteName = (siteId: string | null) => {
    if (!siteId) return 'Unknown';
    return sites.find(s => s.id === siteId)?.name || 'Unknown';
  };

  const getTemplateName = (templateId: string) => {
    return templates.find(t => t.id === templateId)?.name || templateId;
  };

  return (
    <div className="space-y-6">
      {/* Active Jobs Section */}
      {activeJobs.length > 0 && (
        <Card variant="glow" className="animate-fade-in border-primary/30">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Loader2 className="w-5 h-5 text-primary animate-spin" />
              Active Background Jobs
            </CardTitle>
            <CardDescription>
              These jobs continue running even if you close your browser
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {activeJobs.map((job) => {
              const stuck = isJobStuck(job);
              return (
              <div 
                key={job.id} 
                className={`p-4 rounded-lg border space-y-3 ${stuck ? 'border-destructive/50 bg-destructive/5' : 'border-border bg-secondary/30'}`}
              >
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-medium">{getSiteName(job.site_id)}</p>
                    <p className="text-sm text-muted-foreground">
                      Template: {getTemplateName(job.template_id)} • {job.auto_publish ? ((job as any).schedule_interval_minutes && (job as any).schedule_interval_minutes > 0 ? `Scheduled ${(job as any).schedule_interval_minutes}m apart` : (job.schedule_interval_hours && job.schedule_interval_hours > 0 ? `Scheduled ${job.schedule_interval_hours}h apart` : 'Auto-publish')) : 'Draft only'}{(job as any).schedule_start_at ? ` • from ${format(new Date((job as any).schedule_start_at), "d MMM yyyy 'at' HH:mm")}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {stuck ? (
                      <Badge variant="destructive" className="flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3" />
                        Stalled
                      </Badge>
                    ) : (
                      <Badge variant={job.status === 'running' ? 'default' : job.status === 'paused' ? 'outline' : 'secondary'}>
                        {job.status === 'running' ? 'Running' : job.status === 'paused' ? 'Paused' : 'Pending'}
                      </Badge>
                    )}
                    {stuck ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleRestartStuckJob(job.id)}
                        className="h-8 w-8 text-primary hover:bg-primary/20"
                        title="Restart stalled job"
                      >
                        <RotateCcw className="w-4 h-4" />
                      </Button>
                    ) : job.status === 'paused' ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleResumeJob(job.id)}
                        className="h-8 w-8 text-green-500 hover:bg-green-500/20"
                        title="Resume job"
                      >
                        <Play className="w-4 h-4" />
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handlePauseJob(job.id)}
                        className="h-8 w-8 text-amber-500 hover:bg-amber-500/20"
                        title="Pause job"
                      >
                        <Pause className="w-4 h-4" />
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleCancelJob(job.id)}
                      className="h-8 w-8 text-destructive hover:bg-destructive/20"
                      title="Cancel job"
                    >
                      <X className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">
                      Topics sent to batch: {job.current_index} / {job.total_count}
                    </span>
                    <span className="font-medium">
                      {job.total_count > 0 ? Math.round((job.current_index / job.total_count) * 100) : 0}%
                    </span>
                  </div>
                  <Progress 
                    value={job.total_count > 0 ? (job.current_index / job.total_count) * 100 : 0} 
                    className="h-2" 
                  />
                  {(() => {
                    const published = (job.completed_posts || []).filter((p: any) => !p.skipped).length;
                    const pct = job.total_count > 0 ? (published / job.total_count) * 100 : 0;
                    return (
                      <>
                        <div className="flex items-center justify-between text-sm pt-1">
                          <span className="text-muted-foreground">Published: {published} / {job.total_count}</span>
                          <span className="font-medium">{Math.round(pct)}%</span>
                        </div>
                        <Progress value={pct} className="h-2" />
                      </>
                    );
                  })()}
                  <BatchBreakdown jobId={job.id} />
                </div>
                {job.current_activity && job.status === 'running' && (
                  <div className="flex items-start gap-2 text-xs text-foreground bg-primary/5 border border-primary/20 rounded-md px-3 py-2">
                    <Loader2 className="w-3 h-3 mt-0.5 text-primary animate-spin shrink-0" />
                    <pre className="whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed flex-1 m-0">{job.current_activity}</pre>
                  </div>
                )}
                <div className="flex gap-4 text-xs text-muted-foreground">

                  {(() => {
                    const completedPosts = job.completed_posts || [];
                    const skippedCount = completedPosts.filter((p: any) => p.skipped).length;
                    const generatedCount = completedPosts.length - skippedCount;
                    // Filter out failed posts that were later retried successfully
                    const failedCount = ((job.failed_posts || []) as any[]).filter(
                      (fp: any) => !completedPosts.some((cp: any) => cp.topic === fp.topic)
                    ).length;
                    return (
                      <>
                        <span className="flex items-center gap-1">
                          <Check className="w-3 h-3 text-green-500" />
                          {generatedCount} completed
                        </span>
                        <span className="flex items-center gap-1">
                          <span className="w-3 h-3 text-amber-500">⏭</span>
                          {skippedCount} skipped
                        </span>
                        <span className="flex items-center gap-1">
                          <X className="w-3 h-3 text-destructive" />
                          {failedCount} failed
                        </span>
                      </>
                    );
                  })()}
                </div>
                {/* Real-time skipped & failed post names */}
                {(() => {
                  const completedPosts = job.completed_posts || [];
                  const skippedPosts = completedPosts.filter((p: any) => p.skipped);
                  const failedPosts = ((job.failed_posts || []) as any[]).filter(
                    (fp: any) => !completedPosts.some((cp: any) => cp.topic === fp.topic)
                  );
                  if (skippedPosts.length === 0 && failedPosts.length === 0) return null;
                  return <JobIssuesList skippedPosts={skippedPosts} failedPosts={failedPosts} siteUrl={selectedSite?.siteUrl} />;
                })()}

              {stuck && (
                <p className="text-xs text-destructive flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3" />
                  Job hasn't updated in over 15 minutes. Click restart to continue processing.
                </p>
              )}
              </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Topics List - Filtered by selected site */}
        <Card variant="glow" className="lg:col-span-2 animate-fade-in">
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <FileStack className="w-5 h-5 text-primary" />
                  Topics to Generate
                </CardTitle>
                <CardDescription>
                  {selectedSiteId 
                    ? `Topics assigned to ${selectedSite?.name || 'selected site'}` 
                    : 'Select a website to see its topics'}
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                {selectedSiteId && (
                  <Badge variant="outline" className="border-primary/40 text-primary">
                    {filteredTopics.length.toLocaleString()} total
                  </Badge>
                )}
                <Badge variant="secondary">
                  {selectedCount} / {topicStatuses.length} loaded selected
                </Badge>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {!selectedSiteId ? (
              <div className="text-center py-12 text-muted-foreground">
                <Globe className="w-12 h-12 mx-auto mb-3 opacity-50" />
                <p>Select a website first</p>
                <p className="text-sm mt-1">Topics are grouped by website</p>
              </div>
            ) : siteTopicsQuery.isFetching ? (
              <div className="text-center py-12 text-muted-foreground" role="status">
                <Loader2 className="w-8 h-8 mx-auto mb-3 animate-spin" />
                <p>Loading website topics…</p>
              </div>
            ) : siteTopicsQuery.isError ? (
              <div className="text-center py-12 text-muted-foreground" role="alert">
                <p>Could not load topics for this website.</p>
                <Button variant="outline" className="mt-3" onClick={() => siteTopicsQuery.refetch()}>
                  <RotateCcw className="w-4 h-4 mr-2" />Retry
                </Button>
              </div>
            ) : topicStatuses.length === 0 ? (
              <div className="text-center py-12 text-muted-foreground">
                <FileStack className="w-12 h-12 mx-auto mb-3 opacity-50" />
                <p>No topics for this website</p>
                <p className="text-sm mt-1">Go to Topics to add topics for this site</p>
              </div>
            ) : (
              <>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={selectAllTopics}>
                    Select All
                  </Button>
                  <Button variant="outline" size="sm" onClick={deselectAllTopics}>
                    Deselect All
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Selection applies to all topics, not just this page.
                </p>

                {totalTopicPages > 1 && (
                  <div className="flex items-center justify-between py-2 px-3 bg-secondary/20 rounded-lg">
                    <span className="text-xs text-muted-foreground">
                      Showing {topicsPage * TOPICS_PER_PAGE + 1}-{Math.min((topicsPage + 1) * TOPICS_PER_PAGE, topicStatuses.length)} of {topicStatuses.length}
                    </span>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setTopicsPage(p => Math.max(0, p - 1))}
                        disabled={topicsPage === 0}
                        className="h-7 w-7 p-0"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </Button>
                      <span className="text-xs text-muted-foreground px-2">
                        Page {topicsPage + 1} of {totalTopicPages}
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setTopicsPage(p => Math.min(totalTopicPages - 1, p + 1))}
                        disabled={topicsPage >= totalTopicPages - 1}
                        className="h-7 w-7 p-0"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                )}

                <ScrollArea className="h-[350px] pr-4">
                  <div className="space-y-2">
                    {paginatedTopicStatuses.map((topic, index) => {
                      const absoluteIndex = topicsPage * TOPICS_PER_PAGE + index;
                      return (
                      <div 
                        key={topic.id} 
                        className="flex items-center gap-3 p-3 rounded-lg border border-border bg-secondary/30 hover:bg-secondary/50 transition-colors animate-fade-in"
                      >
                        <Checkbox
                          checked={topic.selected}
                          onCheckedChange={() => toggleTopicSelection(topic.id)}
                          disabled={isStartingJob}
                        />
                        <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-secondary text-sm font-medium">
                          {absoluteIndex + 1}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-medium truncate">{topic.name}</p>
                        </div>
                      </div>
                      );
                    })}
                  </div>
                </ScrollArea>
              </>
            )}
          </CardContent>
        </Card>


        {/* Settings */}
        <Card variant="glow" className="animate-fade-in" style={{ animationDelay: '100ms' }}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-accent" />
              Settings
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            {/* Website Selection - This now controls which topics are shown */}
            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <Globe className="w-4 h-4" />
                Select Website (Topic List)
              </Label>
              <Select value={selectedSiteId} onValueChange={setSelectedSiteId}>
                <SelectTrigger className="bg-input">
                  <SelectValue placeholder="Select a website..." />
                </SelectTrigger>
                <SelectContent>
                  {sites.length === 0 ? (
                    <SelectItem value="none" disabled>No sites added</SelectItem>
                  ) : (
                    sites.map((site) => (
                      <SelectItem key={site.id} value={site.id}>
                        {site.name}
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Topics assigned to this site will appear in the list
              </p>
            </div>

            {/* Template Selection */}
            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <LayoutTemplate className="w-4 h-4" />
                Content Template
              </Label>
              <Select value={selectedTemplateId} onValueChange={setSelectedTemplateId}>
                <SelectTrigger className="bg-input">
                  <SelectValue placeholder="Select a template..." />
                </SelectTrigger>
                <SelectContent>
                  {templates.map((template) => (
                    <SelectItem key={template.id} value={template.id}>
                      {template.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>AI Provider</Label>
              <Select value={provider} onValueChange={(v) => handleProviderChange(v as AIProvider)}>
                <SelectTrigger className="bg-input">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="mistral">🔷 Mistral AI</SelectItem>
                  <SelectItem value="claude">🧠 Anthropic Claude</SelectItem>
                  <SelectItem value="deepseek">🐋 DeepSeek AI</SelectItem>
                  <SelectItem value="lovable-ai">🌐 Google Gemini (Lovable AI)</SelectItem>
                  <SelectItem value="openai">🟢 OpenAI</SelectItem>
                  <SelectItem value="zai">🟣 Z.ai (GLM)</SelectItem>
                  <SelectItem value="deepinfra">📦 DeepInfra Batch</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Model</Label>
              <Select value={selectedModel} onValueChange={setModel}>
                <SelectTrigger className="bg-input">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {models.map((m) => (
                    <SelectItem key={m.value} value={m.value}>
                      {m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Facts model</Label>
              <p className="text-xs text-muted-foreground">
                Used only for the fact-checking steps (birth date, birth place, height, family). If a cheaper model comes back empty, that one call is retried on Mistral Large automatically.
              </p>
              <Select value={factsModel} onValueChange={setFactsModel}>
                <SelectTrigger className="bg-input">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="mistral-large-2512">Mistral Large (recommended)</SelectItem>
                  <SelectItem value="mistral-small-latest">Mistral Small</SelectItem>
                  <SelectItem value="ministral-8b-latest">Ministral 8B</SelectItem>
                  <SelectItem value="ministral-3b-latest">Ministral 3B</SelectItem>
                    <SelectItem value="glm-5.3-flash">Z.ai GLM 5.3 Flash (Recommended)</SelectItem>
                    <SelectItem value="glm-4.7-flash">Z.ai GLM 4.7 Flash (Free — experimental)</SelectItem>
                    <SelectItem value="glm-4.5-flash">Z.ai GLM 4.5 Flash (Free — experimental)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-4 pt-4 border-t border-border">
              <div className="flex items-center justify-between">
                <div>
                  <Label>Scrape Google for lesser-known people</Label>
                  <p className="text-xs text-muted-foreground mt-1">
                    Slower but pulls real facts (net worth, bio, socials) from Google via Searlo. Leave off for general topics.
                  </p>
                </div>
                <Switch
                  checked={useResearch}
                  onCheckedChange={setUseResearch}
                />
              </div>

              {isTop3Like && (
                <div className="space-y-3 rounded-lg border border-border/50 bg-muted/30 p-4">
                  <Label>Look for this run</Label>
                  <p className="text-xs text-muted-foreground">Only this bulk run uses these. Leave blank to use the template's settings.</p>
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-2">
                      <input type="color" aria-label="Amazon button color" value={/^#[0-9a-fA-F]{6}$/.test(styleColor) ? styleColor : (selectedTemplate?.themeColor || '#FA5FAA')} onChange={(e) => setStyleColor(e.target.value)} className="h-9 w-12 cursor-pointer rounded border border-border bg-background p-0.5" />
                      <Input value={styleColor} onChange={(e) => setStyleColor(e.target.value)} placeholder={selectedTemplate?.themeColor || 'Button color'} className="w-32 font-mono text-sm" maxLength={7} />
                    </div>
                    <Select value={styleFont || 'default'} onValueChange={(v) => setStyleFont(v === 'default' ? '' : v)}>
                      <SelectTrigger className="w-48"><SelectValue placeholder="Font" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="default">Site's usual font</SelectItem>
                        {['Cabin','Delius','Lato','Lora','Merriweather','Montserrat','Nunito','Open Sans','Outfit','Playfair Display','Poppins','Roboto','Source Sans 3'].map((f) => (
                          <SelectItem key={f} value={f}>{f}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {(styleColor || styleFont) && (
                      <Button variant="ghost" size="sm" onClick={() => { setStyleColor(''); setStyleFont(''); }}>Reset</Button>
                    )}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between">
                <div>
                  <Label>Batch mode (50% cheaper, slower)</Label>
                  <p className="text-xs text-muted-foreground mt-1">
                    Sends the writing work to Mistral's batch queue at half price. Research, images and layout are unchanged — posts just take longer to appear (usually minutes, up to 24h). Mistral only.
                  </p>
                </div>
                <Switch
                  checked={useBatch}
                  onCheckedChange={setUseBatch}
                  disabled={provider !== 'mistral'}
                />
              </div>

              <div className="flex items-center justify-between">
                <div>
                  <Label>Skip Duplicate Check</Label>
                  <p className="text-xs text-muted-foreground mt-1">
                    Bypass slug match. WordPress will publish with a -2 suffix if the slug already exists. Use for test publishing of Skip Topics.
                  </p>
                </div>
                <Switch
                  checked={skipDuplicateCheck}
                  onCheckedChange={setSkipDuplicateCheck}
                />
              </div>

              {isTop3Like && <div className="flex items-center justify-between gap-3">
                <Label htmlFor="prioritize-creator">Prioritize Creator Connections products</Label>
                <Switch id="prioritize-creator" checked={prioritizeCreator} onCheckedChange={setPrioritizeCreator} />
              </div>}

              <div className="flex items-center justify-between">
                <div>
                  <Label>Publish as Private</Label>
                  <p className="text-xs text-muted-foreground mt-1">
                    Posts go to WordPress as private (only logged-in admins can see them). Overrides scheduling.
                  </p>
                </div>
                <Switch
                  checked={publishPrivate}
                  onCheckedChange={setPublishPrivate}
                />
              </div>

              <div className="flex items-center justify-between">
                <div>
                  <Label>Auto-Publish</Label>
                  <p className="text-xs text-muted-foreground mt-1">
                    Publish to WordPress after generation
                  </p>
                </div>
                <Switch
                  checked={autoPublish}
                  onCheckedChange={setAutoPublish}
                />
              </div>

              {autoPublish && (
                <>
                  <div className="flex items-center justify-between">
                    <div>
                      <Label className="flex items-center gap-2">
                        <Calendar className="w-4 h-4" />
                        Schedule Posts
                      </Label>
                      <p className="text-xs text-muted-foreground mt-1">
                        {scheduleStartAt ? 'Starts on your chosen date, rest spaced by interval' : 'First post publishes now, rest scheduled'}
                      </p>
                    </div>
                    <Switch
                      checked={scheduleEnabled}
                      onCheckedChange={setScheduleEnabled}
                    />
                  </div>

                  {scheduleEnabled && (
                    <div className="space-y-2 pl-6 border-l-2 border-primary/30">
                      <Label>Start date (optional)</Label>
                      <div className="flex items-center gap-2">
                        <Popover>
                          <PopoverTrigger asChild>
                            <Button
                              variant="outline"
                              className={cn('w-[190px] justify-start text-left font-normal', !scheduleStartDate && 'text-muted-foreground')}
                            >
                              <Calendar className="w-4 h-4 mr-2" />
                              {scheduleStartDate ? format(scheduleStartDate, 'PPP') : <span>Publish immediately</span>}
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent className="w-auto p-0" align="start">
                            <CalendarPicker
                              mode="single"
                              selected={scheduleStartDate}
                              onSelect={setScheduleStartDate}
                              disabled={(d) => d < new Date(new Date().setHours(0, 0, 0, 0))}
                              initialFocus
                              className={cn('p-3 pointer-events-auto')}
                            />
                          </PopoverContent>
                        </Popover>
                        <Input
                          type="time"
                          value={scheduleStartTime}
                          onChange={(e) => setScheduleStartTime(e.target.value)}
                          className="w-28 bg-input"
                        />
                        {scheduleStartDate && (
                          <Button variant="ghost" size="sm" onClick={() => setScheduleStartDate(undefined)}>
                            Clear
                          </Button>
                        )}
                      </div>

                      <Label>Interval between posts</Label>
                      <div className="flex items-center gap-2">
                        {scheduleIntervalUnit === 'hours' ? (
                          <Input
                            type="number"
                            min={1}
                            max={72}
                            value={scheduleIntervalHours}
                            onChange={(e) => setScheduleIntervalHours(Math.max(1, Math.min(72, parseInt(e.target.value) || 4)))}
                            className="w-20 bg-input"
                          />
                        ) : (
                          <Input
                            type="number"
                            min={1}
                            max={1440}
                            value={scheduleIntervalMinutes}
                            onChange={(e) => setScheduleIntervalMinutes(Math.max(1, Math.min(1440, parseInt(e.target.value) || 5)))}
                            className="w-20 bg-input"
                          />
                        )}
                        <Select value={scheduleIntervalUnit} onValueChange={(v) => setScheduleIntervalUnit(v as 'minutes' | 'hours')}>
                          <SelectTrigger className="w-32 bg-input">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="minutes">Minutes</SelectItem>
                            <SelectItem value="hours">Hours</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {(() => {
                          const intervalMinutes = scheduleIntervalUnit === 'hours' ? scheduleIntervalHours * 60 : scheduleIntervalMinutes;
                          const base = scheduleStartAt ?? new Date();
                          const last = new Date(base.getTime() + Math.max(0, selectedCount - 1) * intervalMinutes * 60 * 1000);
                          const firstLabel = scheduleStartAt ? format(base, "d MMM yyyy 'at' HH:mm") : 'now';
                          return `${selectedCount} posts — first goes live ${firstLabel}, last on ${format(last, "d MMM yyyy 'at' HH:mm")}`;
                        })()}
                      </p>
                    </div>
                  )}

                </>
              )}
            </div>

            <Button
              variant="gradient"
              size="lg"
              className="w-full"
              onClick={handleStartBulkGeneration}
              disabled={isStartingJob || siteTopicsQuery.isFetching || siteTopicsQuery.isError || selectedCount === 0}
            >
              {isStartingJob ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Starting...
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 mr-2" />
                  Start Background Job ({selectedCount})
                </>
              )}
            </Button>

            <p className="text-xs text-center text-muted-foreground">
              Jobs run in the background. You can close this tab.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function JobIssuesList({ skippedPosts, failedPosts, siteUrl }: { skippedPosts: any[]; failedPosts: any[]; siteUrl?: string }) {
  const PAGE_SIZE = 5;
  const [skippedPage, setSkippedPage] = useState(0);
  const [failedPage, setFailedPage] = useState(0);

  const reversedSkipped = useMemo(() => [...skippedPosts].reverse(), [skippedPosts]);
  const reversedFailed = useMemo(() => [...failedPosts].reverse(), [failedPosts]);

  const skippedTotalPages = Math.max(1, Math.ceil(reversedSkipped.length / PAGE_SIZE));
  const failedTotalPages = Math.max(1, Math.ceil(reversedFailed.length / PAGE_SIZE));

  const visibleSkipped = reversedSkipped.slice(skippedPage * PAGE_SIZE, skippedPage * PAGE_SIZE + PAGE_SIZE);
  const visibleFailed = reversedFailed.slice(failedPage * PAGE_SIZE, failedPage * PAGE_SIZE + PAGE_SIZE);

  const renderPager = (
    total: number,
    page: number,
    totalPages: number,
    setPage: (n: number) => void,
  ) => {
    if (total <= PAGE_SIZE) return null;
    const start = page * PAGE_SIZE + 1;
    const end = Math.min((page + 1) * PAGE_SIZE, total);
    return (
      <div className="flex items-center justify-between py-1 px-2 mt-1 bg-secondary/20 rounded">
        <span className="text-[10px] text-muted-foreground">
          Showing {start}-{end} of {total} (newest first)
        </span>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setPage(Math.max(0, page - 1))}
            disabled={page === 0}
            className="h-6 w-6 p-0"
          >
            <ChevronLeft className="w-3 h-3" />
          </Button>
          <span className="text-[10px] text-muted-foreground px-1">
            {page + 1}/{totalPages}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setPage(Math.min(totalPages - 1, page + 1))}
            disabled={page >= totalPages - 1}
            className="h-6 w-6 p-0"
          >
            <ChevronRight className="w-3 h-3" />
          </Button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-2 pt-1">
      {skippedPosts.length > 0 && (
        <div>
          <p className="text-xs font-medium text-amber-500 mb-1 flex items-center gap-1">
            <span>⏭</span> Skipped ({skippedPosts.length})
          </p>
          <div className="rounded border border-border/50 p-1.5">
            <div className="space-y-0.5">
              {visibleSkipped.map((p: any, i: number) => {
                const corrected = p?.nameCorrection?.from && p?.nameCorrection?.to && p.nameCorrection.from !== p.nameCorrection.to
                  ? `${p.nameCorrection.from} → ${p.nameCorrection.to}`
                  : null;
                const detail = p.reason || (p.matchedSlug ? `matched ${p.matchedSlug}` : '');
                const link = p.existingWordpressPostId && siteUrl
                  ? `${siteUrl.replace(/\/+$/, '')}/?p=${p.existingWordpressPostId}`
                  : null;
                return (
                  <p
                    key={i}
                    className="text-xs text-muted-foreground pl-2 break-words"
                    title={[p.topic, corrected, detail].filter(Boolean).join(' — ')}
                  >
                    • {p.topic || p.title || 'Unknown'}
                    {corrected && <span className="text-foreground/70"> ({corrected})</span>}
                    {detail && <span> — {detail}</span>}
                    {link && (
                      <>
                        {' '}
                        <a
                          href={link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-primary underline"
                        >
                          view post
                        </a>
                      </>
                    )}
                  </p>
                );
              })}
            </div>
          </div>
          {renderPager(reversedSkipped.length, skippedPage, skippedTotalPages, setSkippedPage)}
        </div>
      )}
      {failedPosts.length > 0 && (
        <div>
          <p className="text-xs font-medium text-destructive mb-1 flex items-center gap-1">
            <X className="w-3 h-3" /> Failed ({failedPosts.length})
          </p>
          <div className="rounded border border-border/50 p-1.5">
            <div className="space-y-0.5">
              {visibleFailed.map((p: any, i: number) => (
                <p key={i} className="text-xs text-muted-foreground pl-2" title={p.error || ''}>
                  • {p.topic || p.title || 'Unknown'}{p.error ? ` — ${p.error}` : ''}
                </p>
              ))}
            </div>
          </div>
          {renderPager(reversedFailed.length, failedPage, failedTotalPages, setFailedPage)}
        </div>
      )}
    </div>
  );
}


function BatchBreakdown({ jobId }: { jobId: string }) {
  const [c, setC] = useState<{ w: number; r: number; k: number } | null>(null);
  useEffect(() => {
    let alive = true;
    const count = async (statuses: string[]) => {
      const { count } = await supabase
        .from('mistral_batch_topics')
        .select('id', { count: 'exact', head: true })
        .eq('bulk_job_id', jobId)
        .in('status', statuses);
      return count ?? 0;
    };
    const load = async () => {
      const [w, r, k] = await Promise.all([
        count(['submitted', 'pending', 'prepared']),
        count(['returned', 'needs_repair']),
        count(['carried', 'retry_next_batch']),
      ]);
      if (alive) setC({ w, r, k });
    };
    load();
    const t = setInterval(load, 30000);
    return () => { alive = false; clearInterval(t); };
  }, [jobId]);
  if (!c || c.w + c.r + c.k === 0) return null;
  return (
    <p className="text-xs text-muted-foreground pt-1">
      Waiting at DeepInfra: {c.w} · Back, not published yet: {c.r} · Carried to next batch: {c.k}
    </p>
  );
}
