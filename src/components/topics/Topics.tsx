import { useState, useMemo, useCallback, useEffect } from 'react';
import { Tags, Plus, Trash2, FileText, Globe, CheckSquare, XSquare, Loader2, AlertCircle, ChevronLeft, ChevronRight, Filter, RefreshCw, FlaskConical, Download } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/hooks/use-toast';
import { useAppStore } from '@/stores/appStore';
import { supabase } from '@/integrations/supabase/client';
import { findTopicDuplicate, topicDuplicateVariants } from '@/lib/topicDuplicates';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { TopicQualityReview } from './TopicQualityReview';
import { checkTopicQuality, suggestNiche, saveReview, updateReview, type TopicReviewRow } from '@/lib/topicQuality';
import { TopicReviewHistory } from './TopicReviewHistory';
import { TopicUrlHistory } from './TopicUrlHistory';
import { consolidateUrls } from '@/lib/topicUrlCorrection';
import { pluralTopicVariants, preferredTopic, preferredTopicSlug, renameTarget, topicSlug } from '../../../supabase/functions/_shared/plural-topics';
import { createTopicsCsv, topicExportHeaders, topicExportValues, deliverTopicExport, type TopicExportRow } from '@/lib/topicExport';

interface SkippedTopic {
  topicName: string;
  slug: string;
  reason: 'live' | 'list';
}

// Loads every known slug for the site (paged) so imports can apply the same
// variant-aware duplicate check that bulk generation uses.
export async function loadAllSiteSlugs(siteId: string): Promise<Set<string>> {
  const found = new Set<string>();
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('wp_slug_cache')
      .select('slug')
      .eq('site_id', siteId)
      .order('slug')
      .range(from, from + PAGE - 1);
    if (error) { console.warn('wp_slug_cache lookup failed', error); break; }
    (data ?? []).forEach((r) => found.add(String(r.slug).toLowerCase()));
    if (!data || data.length < PAGE) break;
  }
  return found;
}

// Adds every keyword already saved for the site in the app, so a second
// upload of the same list is caught even before any post exists.
export async function addSavedTopicSlugs(siteId: string, into: Set<string>, niche: string): Promise<Map<string, { id: string; name: string }>> {
  const saved = new Map<string, { id: string; name: string }>();
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('topics')
      .select('id,name')
      .eq('site_id', siteId)
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`Couldn't read saved topics: ${error.message}`);
    (data ?? []).forEach((r) => { into.add(topicSlug(r.name)); saved.set(topicSlug(r.name), r); });
    if (!data || data.length < PAGE) break;
  }
  return saved;
}

// Runs a fresh WordPress slug sync for the site and waits for it, so the
// duplicate check never relies on posts that were trashed since the last sync.
export async function freshSyncSiteSlugs(siteId: string, onProgress?: (msg: string) => void): Promise<{ ok: boolean; error?: string }> {
  const { data: { user } } = await supabase.auth.getUser();
  const { data, error } = await supabase.functions.invoke('sync-wp-slugs', { body: { site_id: siteId, user_id: user?.id } });
  if (error || !data?.job_id) return { ok: false, error: error?.message || 'Sync did not start' };
  const deadline = Date.now() + 10 * 60_000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2000));
    const { data: job } = await supabase.from('wp_slug_sync_jobs')
      .select('status,total_synced,error').eq('id', data.job_id).maybeSingle();
    if (job?.status === 'completed') return { ok: true };
    if (job?.status === 'failed') return { ok: false, error: job.error || 'Sync failed' };
    onProgress?.(`Checking WordPress for existing posts… ${(job?.total_synced ?? 0).toLocaleString()}`);
  }
  return { ok: false, error: 'Sync took longer than 10 minutes' };
}

export function Topics() {
  const { toast } = useToast();
  const {
    topics,
    addTopicsBulk,
    removeTopic,
    removeTopicsBulk,
    wordpressConfig,
    topicCountTotal,
    topicCountsBySite,
    remainingTopicCountsBySite,
    loadTopicCounts,
    loadTopicsForSite,
    dedupeAgainstSlugCache,
    deleteAllTopicsForSite,
  } = useAppStore();
  const [bulkTopics, setBulkTopics] = useState('');
  const [bulkSiteId, setBulkSiteId] = useState<string>('');
  const [isBulkAdding, setIsBulkAdding] = useState(false);
  const [markAsSkip, setMarkAsSkip] = useState(false);
  const [skipAiCheck, setSkipAiCheck] = useState(false);
  const [selectedTopicIds, setSelectedTopicIds] = useState<Set<string>>(new Set());
  const [isDeleting, setIsDeleting] = useState(false);
  const [skippedTopics, setSkippedTopics] = useState<SkippedTopic[]>([]);
  const [dedupingSiteId, setDedupingSiteId] = useState<string | null>(null);
  const [loadingSiteId, setLoadingSiteId] = useState<string | null>(null);
  const [deletingAllSiteId, setDeletingAllSiteId] = useState<string | null>(null);
  const [loadingSelectSiteId, setLoadingSelectSiteId] = useState<string | null>(null);
  const [fullySelectedSiteId, setFullySelectedSiteId] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [preparedExport, setPreparedExport] = useState<{ blob: Blob; filename: string; count: number } | null>(null);

  const sites = wordpressConfig?.sites || [];

  // Site niche used by the topic quality check.
  const [niche, setNiche] = useState('');
  const [nicheNotes, setNicheNotes] = useState('');
  const [nicheSuggested, setNicheSuggested] = useState(false);
  const [qualityProgress, setQualityProgress] = useState<string | null>(null);
  const [reviewRows, setReviewRows] = useState<TopicReviewRow[]>([]);
  const [reviewMode, setReviewMode] = useState<'add' | 'cleanup' | null>(null);
  const [reviewSiteId, setReviewSiteId] = useState('');
  const [reviewRecordId, setReviewRecordId] = useState<string | null>(null);
  const [historyTick, setHistoryTick] = useState(0);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [cleaningSiteId, setCleaningSiteId] = useState<string | null>(null);
  const [pendingSkipped, setPendingSkipped] = useState<SkippedTopic[]>([]);

  useEffect(() => {
    if (!bulkSiteId) return;
    let cancelled = false;
    setNicheSuggested(false);
    (async () => {
      const { data } = await supabase.from('wordpress_sites').select('niche, niche_notes').eq('id', bulkSiteId).maybeSingle();
      if (cancelled) return;
      setNiche(data?.niche ?? '');
      setNicheNotes(data?.niche_notes ?? '');
      if (!data?.niche) {
        const s = await suggestNiche(bulkSiteId);
        if (!cancelled && s) { setNiche(s); setNicheSuggested(true); }
      }
    })();
    return () => { cancelled = true; };
  }, [bulkSiteId]);

  const loadSiteNiche = async (siteId: string) => {
    const { data } = await supabase.from('wordpress_sites').select('niche, niche_notes').eq('id', siteId).maybeSingle();
    return { niche: data?.niche ?? '', notes: data?.niche_notes ?? '' };
  };

  const saveNiche = async () => {
    if (!bulkSiteId) return;
    const { error } = await supabase.from('wordpress_sites').update({ niche: niche.trim() || null, niche_notes: nicheNotes.trim() || null }).eq('id', bulkSiteId);
    if (!error) setNicheSuggested(false);
    return !error;
  };

  const handleBulkAddTopics = async () => {
    const topicLines = bulkTopics.split('\n').map((t) => t.trim()).filter(Boolean);

    if (topicLines.length === 0) {
      toast({ title: 'No topics entered', variant: 'destructive' });
      return;
    }
    if (!bulkSiteId) {
      toast({ title: 'Please select a website', variant: 'destructive' });
      return;
    }

    setIsBulkAdding(true);
    setSkippedTopics([]);

    const uniqueLines = topicLines;

    // Slugify and look up against wp_slug_cache for this site.
    // Skip-topic mode bypasses dedup so duplicates can be force-published with -2 suffix.
    if (!markAsSkip) {
      setQualityProgress('Checking WordPress for existing posts…');
      const sync = await freshSyncSiteSlugs(bulkSiteId, setQualityProgress);
      setQualityProgress(null);
      if (!sync.ok && !window.confirm(`Couldn't refresh this site's post list from WordPress (${sync.error}). Continue with the last saved list?`)) {
        setIsBulkAdding(false);
        return;
      }
    }
    const existingSlugs = markAsSkip
      ? new Set<string>()
      : await loadAllSiteSlugs(bulkSiteId);
    const wordpressSlugs = new Set(existingSlugs);
    let savedTopics = new Map<string, { id: string; name: string }>();
    if (!markAsSkip) {
      try {
        savedTopics = await addSavedTopicSlugs(bulkSiteId, existingSlugs, niche);
      } catch (e) {
        setIsBulkAdding(false);
        toast({ title: 'Duplicate check failed', description: (e as Error).message, variant: 'destructive' });
        return;
      }
    }

    const toAdd: { name: string; keywords: string[]; postsCount: number; siteId: string; isSkip?: boolean }[] = [];
    const skipped: SkippedTopic[] = [];
    // Slugs of topics already accepted from THIS upload, so variants within the
    // pasted list ("chicken & rice" vs "chicken rice") are caught too.
    const uploadSlugs = new Set<string>();
    // A failed URL change never blocks the upload: the keyword is still a duplicate.
    let urlsChanged = 0;
    const urlFailures: { topic: string; error: string }[] = [];
    try {
      for (const original of uniqueLines) {
        const line = markAsSkip || /net\s*worth|biograph|celebrit/i.test(niche) ? original : preferredTopic(original);
        const liveHit = markAsSkip ? null : findTopicDuplicate(line, existingSlugs, niche);
        if (liveHit) {
          // Every other spelling that is live on the site is renamed or redirected to the plural URL.
          const others = pluralTopicVariants(line).filter(v => v !== preferredTopicSlug(line) && wordpressSlugs.has(v));
          if (others.length || renameTarget(liveHit, line)) {
            if (others.length) {
              setQualityProgress(`Updating URL to plural: ${line}`);
              try {
                const corrected = await consolidateUrls(bulkSiteId, line);
                if (corrected?.changed && corrected.slug) {
                  urlsChanged++;
                  for (const v of others) { existingSlugs.delete(v); wordpressSlugs.delete(v); }
                  existingSlugs.add(corrected.slug); wordpressSlugs.add(corrected.slug);
                }
              } catch (error) {
                urlFailures.push({ topic: line, error: error instanceof Error ? error.message : 'URL change failed' });
              }
              setHistoryTick(t => t + 1);
            } else {
              const saved = savedTopics.get(liveHit);
              if (saved) {
                const { error } = await supabase.from('topics').update({ name: preferredTopic(saved.name) }).eq('id', saved.id).eq('name', saved.name);
                if (error) throw error;
              }
            }
          }
          skipped.push({ topicName: original, slug: liveHit, reason: 'live' }); continue;
        }
        const listHit = findTopicDuplicate(line, uploadSlugs, niche);
        if (listHit) { skipped.push({ topicName: original, slug: listHit, reason: 'list' }); continue; }
        uploadSlugs.add(topicSlug(line));
        toAdd.push({ name: line, keywords: [], postsCount: 0, siteId: bulkSiteId, isSkip: markAsSkip });
      }
    } catch (error) {
      setIsBulkAdding(false); setQualityProgress(null); setHistoryTick(t => t + 1);
      toast({ title: 'Could not update a saved topic', description: error instanceof Error ? error.message : 'Please retry. No new topics were added.', variant: 'destructive' });
      return;
    }
    if (urlsChanged || urlFailures.length) {
      const first = urlFailures[0];
      toast({
        title: urlFailures.length ? `${urlFailures.length.toLocaleString()} URL change${urlFailures.length === 1 ? '' : 's'} failed` : 'Existing URLs changed to plural',
        description: `${urlsChanged.toLocaleString()} existing URL${urlsChanged === 1 ? '' : 's'} changed to plural.${first ? ` Failed: "${first.topic}" — ${first.error}${urlFailures.length > 1 ? ` (and ${urlFailures.length - 1} more)` : ''}. These keywords were still skipped as duplicates; your upload continued.` : ''}`,
        variant: urlFailures.length ? 'destructive' : undefined,
      });
    }
    setQualityProgress(null);

    if (!markAsSkip && !skipAiCheck && toAdd.length > 0) {
      if (!niche.trim()) {
        setIsBulkAdding(false);
        toast({ title: 'Set the site niche first', description: 'Type the niche (for example "gifts") so off-topic keywords can be removed.', variant: 'destructive' });
        return;
      }
      await saveNiche();
      setQualityProgress(`Checking 0 / ${toAdd.length.toLocaleString()}`);
      const { rows, aiErrors } = await checkTopicQuality(bulkSiteId, toAdd.map((t) => ({ name: t.name })), niche.trim(), nicheNotes.trim(),
        (d, t, retrying) => setQualityProgress(retrying ? `Re-checking ${retrying.toLocaleString()} keywords` : `Checking ${d.toLocaleString()} / ${t.toLocaleString()}`));
      if (aiErrors > 0) {
        setQualityProgress(null);
        setIsBulkAdding(false);
        toast({ title: 'AI check unavailable — try again', description: `${aiErrors.toLocaleString()} keywords could not be checked by the AI after several tries. Nothing was added; your list is still in the box.`, variant: 'destructive' });
        return;
      }
      // A fixed name can collide with a live post or another fixed line.
      const seen = new Set<string>();
      const final = rows.map((r) => {
        if (r.verdict === 'removed') return r;
        const live = findTopicDuplicate(r.cleaned, existingSlugs, niche) || findTopicDuplicate(r.cleaned, seen, niche);
        if (live) return { ...r, verdict: 'removed' as const, reason: 'duplicate after fixing', include: false };
        for (const v of topicDuplicateVariants(r.cleaned, niche).slice(0, 2)) seen.add(v);
        return r;
      });
      setQualityProgress(null);
      setPendingSkipped(skipped);
      setReviewRows(final);
      setReviewSiteId(bulkSiteId);
      setReviewRecordId(await saveReview(bulkSiteId, 'add', final, aiErrors));
      setHistoryTick((t) => t + 1);
      setReviewMode('add');
      setIsBulkAdding(false);
      return;
    }

    if (toAdd.length > 0) {
      await addTopicsBulk(toAdd);
    }

    // Refresh counts so the badges reflect the new totals/remaining.
    await loadTopicCounts();

    setBulkTopics('');
    setSkippedTopics(skipped);
    setIsBulkAdding(false);

    const liveSkipped = skipped.filter((s) => s.reason === 'live').length;
    const listSkipped = skipped.length - liveSkipped;
    toast({
      title: markAsSkip ? 'Skip topics added' : skipAiCheck ? 'Topics added (no AI check)' : 'Bulk topics processed',
      description: markAsSkip
        ? `Added ${toAdd.length.toLocaleString()} skip topics (dup check bypassed). Toggle "Skip Duplicate Check" in Bulk Generate to publish with -2 slugs.`
        : `Added ${toAdd.length.toLocaleString()} of ${uniqueLines.length.toLocaleString()}. Skipped: ${liveSkipped.toLocaleString()} already live on WordPress, ${listSkipped.toLocaleString()} repeated or a spelling variant within your list.`,
    });
  };

  const confirmReview = async () => {
    setReviewBusy(true);
    try {
      if (reviewMode === 'add') {
        const chosen = reviewRows.filter((r) => r.include);
        if (chosen.length) await addTopicsBulk(chosen.map((r) => ({ name: r.verdict === 'fixed' ? r.cleaned : r.original, keywords: [], postsCount: 0, siteId: reviewSiteId })));
        await loadTopicCounts();
        setBulkTopics('');
        setSkippedTopics(pendingSkipped);
        toast({ title: 'Topics added', description: `Added ${chosen.length.toLocaleString()}, left out ${(reviewRows.length - chosen.length).toLocaleString()} low-quality, plus ${pendingSkipped.length.toLocaleString()} already live or repeated.` });
      } else if (reviewMode === 'cleanup') {
        const toDelete = reviewRows.filter((r) => !r.include && r.id).map((r) => r.id!);
        const toFix = reviewRows.filter((r) => r.include && r.verdict === 'fixed' && r.id);
        if (toDelete.length) await removeTopicsBulk(toDelete);
        for (let i = 0; i < toFix.length; i += 20) {
          await Promise.all(toFix.slice(i, i + 20).map((r) => supabase.from('topics').update({ name: r.cleaned }).eq('id', r.id!)));
        }
        await loadTopicCounts();
        toast({ title: 'Topic list cleaned', description: `Removed ${toDelete.length.toLocaleString()}, fixed ${toFix.length.toLocaleString()}. Reload the site's topics to see the new names.` });
      }
      if (reviewRecordId) await updateReview(reviewRecordId, reviewRows, 'confirmed');
      setReviewRecordId(null);
      setHistoryTick((t) => t + 1);
      setReviewMode(null);
      setReviewRows([]);
    } finally {
      setReviewBusy(false);
    }
  };

  const handleCleanupSite = async (siteId: string) => {
    const { niche: siteNiche, notes } = await loadSiteNiche(siteId);
    let useNiche = siteNiche;
    if (!useNiche) {
      const suggested = await suggestNiche(siteId);
      const answer = window.prompt(`What is this site's niche? Topics that don't fit it will be marked for removal.`, suggested || '');
      if (!answer?.trim()) return;
      useNiche = answer.trim();
      await supabase.from('wordpress_sites').update({ niche: useNiche }).eq('id', siteId);
    }
    setCleaningSiteId(siteId);
    try {
      const all: { id: string; name: string }[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from('topics').select('id, name').eq('site_id', siteId).order('id').range(from, from + 999);
        if (error) throw error;
        all.push(...(data ?? []).map((r) => ({ id: String(r.id), name: String(r.name) })));
        if (!data || data.length < 1000) break;
      }
      setQualityProgress(`Checking 0 / ${all.length.toLocaleString()}`);
      const { rows, aiErrors } = await checkTopicQuality(siteId, all, useNiche, notes,
        (d, t, retrying) => setQualityProgress(retrying ? `Re-checking ${retrying.toLocaleString()} keywords` : `Checking ${d.toLocaleString()} / ${t.toLocaleString()}`));
      if (aiErrors > 0) {
        toast({ title: 'AI check unavailable — try again', description: `${aiErrors.toLocaleString()} keywords could not be checked by the AI after several tries. Nothing was changed.`, variant: 'destructive' });
        return;
      }
      setReviewRows(rows);
      setReviewSiteId(siteId);
      setReviewRecordId(await saveReview(siteId, 'cleanup', rows, aiErrors));
      setHistoryTick((t) => t + 1);
      setReviewMode('cleanup');
    } catch {
      toast({ title: 'Clean up failed', variant: 'destructive' });
    } finally {
      setQualityProgress(null);
      setCleaningSiteId(null);
    }
  };

  const handleDeleteTopic = async (id: string) => {
    await removeTopic(id);
    setSelectedTopicIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    await loadTopicCounts();
    toast({ title: 'Topic deleted' });
  };

  const handleBulkDelete = async () => {
    if (selectedTopicIds.size === 0) {
      toast({ title: 'No topics selected', variant: 'destructive' });
      return;
    }
    setIsDeleting(true);
    const count = selectedTopicIds.size;
    await removeTopicsBulk(Array.from(selectedTopicIds));
    setSelectedTopicIds(new Set());
    await loadTopicCounts();
    setIsDeleting(false);
    toast({ title: 'Topics deleted', description: `${count} topics have been deleted.` });
  };

  const toggleTopicSelection = (id: string) => {
    setSelectedTopicIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllTopics = () => setSelectedTopicIds(new Set(topics.map((t) => t.id)));
  const deselectAllTopics = () => setSelectedTopicIds(new Set());

  const selectAllTopicsForSite = (siteId: string) => {
    const siteTopics = topicsBySite[siteId] || [];
    setSelectedTopicIds((prev) => {
      const next = new Set(prev);
      siteTopics.forEach((t) => next.add(t.id));
      return next;
    });
  };

  const deselectAllTopicsForSite = (siteId: string) => {
    const siteTopics = topicsBySite[siteId] || [];
    setSelectedTopicIds((prev) => {
      const next = new Set(prev);
      siteTopics.forEach((t) => next.delete(t.id));
      return next;
    });
  };

  const isAllSiteTopicsSelected = (siteId: string) => {
    const siteTopics = topicsBySite[siteId] || [];
    return siteTopics.length > 0 && siteTopics.every((t) => selectedTopicIds.has(t.id));
  };

  const isSomeSiteTopicsSelected = (siteId: string) => {
    const siteTopics = topicsBySite[siteId] || [];
    return siteTopics.some((t) => selectedTopicIds.has(t.id));
  };

  const getSiteName = (siteId?: string) => {
    if (!siteId) return 'No site';
    const site = sites.find((s) => s.id === siteId);
    return site?.name || 'Unknown site';
  };

  // Pagination state - per site
  const [sitePages, setSitePages] = useState<Record<string, number>>({});
  const TOPICS_PER_PAGE = 100;

  // Group in-memory topics by site
  const topicsBySite = useMemo(
    () =>
      topics.reduce((acc, topic) => {
        const siteId = topic.siteId || 'unassigned';
        if (!acc[siteId]) acc[siteId] = [];
        acc[siteId].push(topic);
        return acc;
      }, {} as Record<string, typeof topics>),
    [topics],
  );

  // Site IDs to render: only sites that actually have topics.
  const visibleSiteIds = useMemo(() => {
    const ids = sites
      .map((s) => s.id)
      .filter((id) => (topicCountsBySite[id] ?? topicsBySite[id]?.length ?? 0) > 0);
    const hasUnassigned =
      (topicsBySite['unassigned']?.length ?? 0) > 0 ||
      (topicCountsBySite['unassigned'] ?? 0) > 0;
    if (hasUnassigned) ids.push('unassigned');
    return ids;
  }, [sites, topicsBySite, topicCountsBySite]);

  const remainingTotalAcrossSites = useMemo(
    () =>
      Object.values(remainingTopicCountsBySite).reduce(
        (sum, n) => sum + (Number(n) || 0),
        0,
      ),
    [remainingTopicCountsBySite],
  );

  const getPageForSite = useCallback((siteId: string) => sitePages[siteId] || 0, [sitePages]);

  const getPaginatedTopics = useCallback(
    (siteId: string, siteTopics: typeof topics) => {
      const page = getPageForSite(siteId);
      const start = page * TOPICS_PER_PAGE;
      return siteTopics.slice(start, start + TOPICS_PER_PAGE);
    },
    [getPageForSite],
  );

  const getTotalPages = useCallback(
    (siteTopics: typeof topics) => Math.ceil(siteTopics.length / TOPICS_PER_PAGE),
    [],
  );

  const goToPage = useCallback((siteId: string, page: number) => {
    setSitePages((prev) => ({ ...prev, [siteId]: page }));
  }, []);

  const handleDedupeSite = async (siteId: string) => {
    setDedupingSiteId(siteId);
    try {
      const removed = await dedupeAgainstSlugCache(siteId);
      toast({
        title: 'Matched against published posts',
        description: `Removed ${removed.toLocaleString()} already-published topics.`,
      });
    } catch {
      toast({ title: 'Match failed', variant: 'destructive' });
    } finally {
      setDedupingSiteId(null);
    }
  };

  const handleLoadMoreForSite = async (siteId: string) => {
    setLoadingSiteId(siteId);
    try {
      const loaded = topicsBySite[siteId]?.length ?? 0;
      const page = Math.floor(loaded / 100);
      const got = await loadTopicsForSite(siteId, page, 100);
      if (got === 0) toast({ title: 'No more topics to load' });
    } finally {
      setLoadingSiteId(null);
    }
  };

  const handleDeleteAllForSite = async (siteId: string) => {
    const total = topicCountsBySite[siteId] ?? topicsBySite[siteId]?.length ?? 0;
    const label = siteId === 'unassigned' ? 'Unassigned' : getSiteName(siteId);
    if (!window.confirm(`Delete ALL ${total.toLocaleString()} topics for ${label}? This cannot be undone.`)) {
      return;
    }
    setDeletingAllSiteId(siteId);
    try {
      const removed = await deleteAllTopicsForSite(siteId);
      setSelectedTopicIds(new Set());
      toast({
        title: 'All topics deleted',
        description: `Removed ${removed.toLocaleString()} topics from ${label}.`,
      });
    } catch {
      toast({ title: 'Delete failed', variant: 'destructive' });
    } finally {
      setDeletingAllSiteId(null);
    }
  };

  const headerTotal = remainingTotalAcrossSites || topicCountTotal || topics.length;

  const handleExportTopics = async (format: 'csv' | 'xlsx') => {
    const siteId = fullySelectedSiteId;
    const ids = Array.from(selectedTopicIds);
    if (!siteId && ids.length === 0) return;
    setIsExporting(true);
    try {
      const rows: TopicExportRow[] = [];
      const append = (data: { name: string; keywords: string[] | null; site_id: string | null }[]) => {
        data.forEach((row) => rows.push({ name: row.name, keywords: row.keywords ?? [], website: getSiteName(row.site_id ?? undefined) }));
      };
      if (siteId) {
        // Selecting a website means ALL its topics, not just the loaded preview.
        for (let from = 0; ; from += 1000) {
          let query = supabase.from('topics').select('name, keywords, site_id').order('id').range(from, from + 999);
          query = siteId === 'unassigned' ? query.is('site_id', null) : query.eq('site_id', siteId);
          const { data, error } = await query;
          if (error) throw error;
          append(data ?? []);
          if (!data || data.length < 1000) break;
        }
      } else {
        for (let from = 0; from < ids.length; from += 200) {
          const { data, error } = await supabase.from('topics').select('name, keywords, site_id')
            .in('id', ids.slice(from, from + 200)).order('id');
          if (error) throw error;
          append(data ?? []);
        }
      }
      if (rows.length === 0) {
        toast({ title: 'No selected topics found', variant: 'destructive' });
        return;
      }
      let blob: Blob;
      if (format === 'csv') {
        blob = new Blob([createTopicsCsv(rows)], { type: 'text/csv;charset=utf-8' });
      } else {
        const { Workbook } = await import('exceljs');
        const workbook = new Workbook();
        const sheet = workbook.addWorksheet('Topics');
        sheet.addRow(topicExportHeaders);
        rows.forEach((row) => sheet.addRow(topicExportValues(row)));
        sheet.getRow(1).font = { bold: true };
        sheet.columns = [{ width: 60 }, { width: 60 }, { width: 30 }];
        sheet.views = [{ state: 'frozen', ySplit: 1 }];
        sheet.autoFilter = 'A1:C1';
        const buffer = await workbook.xlsx.writeBuffer();
        blob = new Blob([new Uint8Array(buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      }
      const label = siteId ? (siteId === 'unassigned' ? 'unassigned' : getSiteName(siteId)) : 'selected';
      const safeLabel = label.replace(/[^\p{L}\p{N}_-]+/gu, '-');
      setPreparedExport({ blob, filename: `topics-${safeLabel}-${new Date().toISOString().slice(0, 10)}.${format}`, count: rows.length });
    } catch {
      toast({ title: 'Download could not be prepared', description: 'Please try again. No topics were changed.', variant: 'destructive' });
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Bulk Add Topics */}
      <Card variant="glow" className="animate-fade-in">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-primary" />
            Bulk Add Topics
          </CardTitle>
          <CardDescription>
            Add multiple topics at once. Lines whose slug already exists in the imported
            WordPress URL list for the selected site are automatically skipped.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label className="flex items-center gap-2">
              <Globe className="w-4 h-4" />
              Website
            </Label>
            <Select value={bulkSiteId} onValueChange={setBulkSiteId}>
              <SelectTrigger className="bg-input">
                <SelectValue placeholder="Select a website..." />
              </SelectTrigger>
              <SelectContent>
                {sites.length === 0 ? (
                  <SelectItem value="none" disabled>
                    No sites added
                  </SelectItem>
                ) : (
                  sites.map((site) => (
                    <SelectItem key={site.id} value={site.id}>
                      {site.name}
                    </SelectItem>
                  ))
                )}
              </SelectContent>
            </Select>
          </div>
          {bulkSiteId && !markAsSkip && (
            <div className="space-y-2">
              <Label htmlFor="site-niche">Site niche</Label>
              <Input id="site-niche" value={niche} onChange={(e) => setNiche(e.target.value)} placeholder="e.g. gifts" className="bg-input" />
              <Input value={nicheNotes} onChange={(e) => setNicheNotes(e.target.value)} placeholder="Optional notes, e.g. always fine: personalized, baskets, mugs" className="bg-input" />
              {nicheSuggested && <p className="text-xs text-muted-foreground">Suggested from this site's posts. It's saved when you add topics.</p>}
            </div>
          )}
          <div className="space-y-2">
            <Label>Topics (one per line)</Label>
            <Textarea
              placeholder={'Best Kitchen Gadgets\nGift Ideas for Mom\nHome Office Setup\nTravel Accessories'}
              value={bulkTopics}
              onChange={(e) => setBulkTopics(e.target.value)}
              className="bg-input min-h-[100px]"
            />
          </div>
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>{bulkTopics.split('\n').filter((t) => t.trim()).length} topics</span>
          </div>

          <div className="flex items-center justify-between p-3 rounded-lg border border-border bg-secondary/20">
            <div className="flex items-start gap-2">
              <FlaskConical className="w-4 h-4 mt-0.5 text-amber-600" />
              <div>
                <Label className="text-sm">Mark as Skip Topics (test publishing)</Label>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Bypass slug match on add. Pair with "Skip Duplicate Check" in Bulk Generate so WordPress publishes with a -2 slug suffix.
                </p>
              </div>
            </div>
            <Switch checked={markAsSkip} onCheckedChange={setMarkAsSkip} />
          </div>

          <div className={`flex items-center justify-between p-3 rounded-lg border border-border bg-secondary/20 ${markAsSkip ? 'opacity-50' : ''}`}>
            <div>
              <Label className="text-sm">Skip AI quality check (duplicates only)</Label>
              <p className="text-xs text-muted-foreground mt-0.5">
                No AI review. Checks WordPress and saved topics for duplicates, keeping plural recipients and "gifts".
              </p>
            </div>
            <Switch checked={skipAiCheck && !markAsSkip} onCheckedChange={setSkipAiCheck} disabled={markAsSkip} />
          </div>

          <Button
            variant="gradient"
            className="w-full"
            onClick={handleBulkAddTopics}
            disabled={isBulkAdding}
          >
            {isBulkAdding ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                {markAsSkip ? 'Adding Skip Topics...' : (qualityProgress ?? 'Matching & Adding...')}
              </>
            ) : (
              <>
                {markAsSkip ? <FlaskConical className="w-4 h-4 mr-2" /> : <Plus className="w-4 h-4 mr-2" />}
                {markAsSkip ? 'Add Skip Topics' : skipAiCheck ? 'Add Topics (duplicate check only)' : 'Add Remaining Topics'}
              </>
            )}
          </Button>

          {skippedTopics.length > 0 && (() => {
            const liveGroup = skippedTopics.filter((s) => s.reason === 'live');
            const listGroup = skippedTopics.filter((s) => s.reason === 'list');
            return (
              <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20 space-y-3">
                <div className="flex items-center gap-2 text-destructive text-sm font-medium">
                  <AlertCircle className="w-4 h-4" />
                  {skippedTopics.length.toLocaleString()} topic(s) skipped
                </div>
                {liveGroup.length > 0 && (
                  <div>
                    <div className="text-xs font-medium text-foreground mb-1">
                      {liveGroup.length.toLocaleString()} already live on WordPress:
                    </div>
                    <div className="space-y-1 text-xs text-muted-foreground">
                      {liveGroup.slice(0, 5).map((post, idx) => (
                        <div key={idx} className="truncate">
                          "{post.topicName}" → /{post.slug}/
                        </div>
                      ))}
                      {liveGroup.length > 5 && (
                        <div className="text-muted-foreground">
                          ...and {(liveGroup.length - 5).toLocaleString()} more
                        </div>
                      )}
                    </div>
                  </div>
                )}
                {listGroup.length > 0 && (
                  <div>
                    <div className="text-xs font-medium text-foreground mb-1">
                      {listGroup.length.toLocaleString()} repeated or a spelling variant within your list:
                    </div>
                    <div className="space-y-1 text-xs text-muted-foreground">
                      {listGroup.slice(0, 5).map((post, idx) => (
                        <div key={idx} className="truncate">
                          "{post.topicName}" → matches /{post.slug}/
                        </div>
                      ))}
                      {listGroup.length > 5 && (
                        <div className="text-muted-foreground">
                          ...and {(listGroup.length - 5).toLocaleString()} more
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </CardContent>
      </Card>

      {bulkSiteId && <TopicUrlHistory siteId={bulkSiteId} refreshKey={historyTick} />}
      {bulkSiteId && <TopicReviewHistory siteId={bulkSiteId} siteName={sites.find((x) => x.id === bulkSiteId)?.name ?? 'site'} refreshKey={historyTick} />}

      {/* Topics List */}
      <Card className="animate-fade-in" style={{ animationDelay: '50ms' }}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Tags className="w-5 h-5" />
            Your Topics ({headerTotal.toLocaleString()} remaining)
          </CardTitle>
          {topics.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={selectAllTopics} className="text-xs">
                <CheckSquare className="w-3 h-3 mr-1" />
                Select All Loaded
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  deselectAllTopics();
                  setFullySelectedSiteId(null);
                }}
                className="text-xs"
                disabled={selectedTopicIds.size === 0 && !fullySelectedSiteId}
              >
                <XSquare className="w-3 h-3 mr-1" />
                Deselect
              </Button>
              {fullySelectedSiteId ? (
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={async () => {
                    const sid = fullySelectedSiteId;
                    await handleDeleteAllForSite(sid);
                    setFullySelectedSiteId(null);
                  }}
                  disabled={deletingAllSiteId === fullySelectedSiteId}
                  className="text-xs"
                >
                  <Trash2 className="w-3 h-3 mr-1" />
                  {deletingAllSiteId === fullySelectedSiteId
                    ? 'Deleting...'
                    : `Delete all ${(remainingTopicCountsBySite[fullySelectedSiteId] ?? topicCountsBySite[fullySelectedSiteId] ?? 0).toLocaleString()} topics from ${fullySelectedSiteId === 'unassigned' ? 'Unassigned' : getSiteName(fullySelectedSiteId)}`}
                </Button>
              ) : selectedTopicIds.size > 0 ? (
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={handleBulkDelete}
                  disabled={isDeleting}
                  className="text-xs"
                >
                  <Trash2 className="w-3 h-3 mr-1" />
                  {isDeleting ? 'Deleting...' : `Delete ${selectedTopicIds.size} Selected`}
                </Button>
              ) : null}
              {(fullySelectedSiteId || selectedTopicIds.size > 0) && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm" className="text-xs" disabled={isExporting}>
                      {isExporting ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Download className="w-3 h-3 mr-1" />}
                      {isExporting ? 'Preparing...' : 'Download keywords'}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => void handleExportTopics('csv')}>CSV (.csv)</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => void handleExportTopics('xlsx')}>Excel (.xlsx)</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          )}
          {visibleSiteIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-3 border-t mt-3">
              <span className="text-xs text-muted-foreground mr-1">Sites:</span>
              {visibleSiteIds.map((siteId) => {
                const total = topicCountsBySite[siteId] ?? topicsBySite[siteId]?.length ?? 0;
                const remaining = remainingTopicCountsBySite[siteId] ?? total;
                const isFully = fullySelectedSiteId === siteId;
                const someSelected = isSomeSiteTopicsSelected(siteId);
                const loadedCount = topicsBySite[siteId]?.length ?? 0;
                const isLoadingSelect = loadingSelectSiteId === siteId;
                return (
                  <Button
                    key={siteId}
                    variant={isFully ? 'default' : someSelected ? 'secondary' : 'outline'}
                    size="sm"
                    disabled={isLoadingSelect}
                    onClick={async () => {
                      if (isFully) {
                        setFullySelectedSiteId(null);
                        deselectAllTopicsForSite(siteId);
                        return;
                      }
                      if (loadedCount === 0 && total > 0 && siteId !== 'unassigned') {
                        setLoadingSelectSiteId(siteId);
                        try {
                          await loadTopicsForSite(siteId, 0, 100);
                        } finally {
                          setLoadingSelectSiteId(null);
                        }
                      }
                      setFullySelectedSiteId(siteId);
                      selectAllTopicsForSite(siteId);
                    }}
                    className="text-xs h-7"
                  >
                    {isLoadingSelect ? (
                      <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                    ) : (
                      <Globe className="w-3 h-3 mr-1" />
                    )}
                    {siteId === 'unassigned' ? 'Unassigned' : getSiteName(siteId)}
                    <Badge variant="secondary" className="ml-2 text-[10px] px-1.5 py-0">
                      {remaining.toLocaleString()} / {total.toLocaleString()}
                    </Badge>
                  </Button>
                );
              })}
            </div>
          )}
        </CardHeader>
        <CardContent>
          <ScrollArea className="h-[400px] pr-4">
            {visibleSiteIds.length === 0 ? (
              <div className="text-center py-12 text-muted-foreground">
                <Tags className="w-12 h-12 mx-auto mb-3 opacity-50" />
                <p>No topics yet</p>
              </div>
            ) : (
              <div className="space-y-4">
                {visibleSiteIds.map((siteId) => {
                  const siteTopics = topicsBySite[siteId] || [];
                  const total = topicCountsBySite[siteId] ?? siteTopics.length;
                  const remaining = remainingTopicCountsBySite[siteId] ?? total;
                  const currentPage = getPageForSite(siteId);
                  const totalPages = getTotalPages(siteTopics);
                  const paginatedTopics = getPaginatedTopics(siteId, siteTopics);
                  const moreAvailable = siteTopics.length < total;
                  const isDeduping = dedupingSiteId === siteId;
                  const isLoadingMore = loadingSiteId === siteId;
                  const isDeletingAll = deletingAllSiteId === siteId;

                  if (total === 0) return null;

                  return (
                    <div key={siteId} className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                          <Globe className="w-4 h-4" />
                          {siteId === 'unassigned' ? 'Unassigned' : getSiteName(siteId)}
                          <Badge variant="secondary" className="text-xs">
                            {remaining.toLocaleString()} remaining / {total.toLocaleString()} total
                          </Badge>
                        </div>
                        <div className="flex items-center gap-1">
                          {siteId !== 'unassigned' && remaining < total && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleDedupeSite(siteId)}
                              disabled={isDeduping}
                              className="text-xs h-7"
                              title="Delete topics whose slug already exists in the imported WordPress URL list"
                            >
                              {isDeduping ? (
                                <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                              ) : (
                                <Filter className="w-3 h-3 mr-1" />
                              )}
                              Match & remove published ({(total - remaining).toLocaleString()})
                            </Button>
                          )}
                          {siteId !== 'unassigned' && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleCleanupSite(siteId)}
                              disabled={cleaningSiteId !== null}
                              className="text-xs h-7"
                              title="Check every topic for off-niche, dated or broken keywords"
                            >
                              {cleaningSiteId === siteId ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <FlaskConical className="w-3 h-3 mr-1" />}
                              {cleaningSiteId === siteId && qualityProgress ? qualityProgress : 'Clean up topics'}
                            </Button>
                          )}
                          <Button
                            variant="destructive"
                            size="sm"
                            onClick={() => handleDeleteAllForSite(siteId)}
                            disabled={isDeletingAll}
                            className="text-xs h-7"
                            title="Delete every topic for this site"
                          >
                            {isDeletingAll ? (
                              <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                            ) : (
                              <Trash2 className="w-3 h-3 mr-1" />
                            )}
                            Delete all ({total.toLocaleString()})
                          </Button>
                          {isAllSiteTopicsSelected(siteId) ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => deselectAllTopicsForSite(siteId)}
                              className="text-xs h-7 px-2"
                            >
                              <XSquare className="w-3 h-3 mr-1" />
                              Deselect Site
                            </Button>
                          ) : (
                            siteTopics.length > 0 && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => selectAllTopicsForSite(siteId)}
                                className="text-xs h-7 px-2"
                              >
                                <CheckSquare className="w-3 h-3 mr-1" />
                                Select Loaded
                              </Button>
                            )
                          )}
                        </div>
                      </div>

                      {/* Pagination controls within loaded slice */}
                      {totalPages > 1 && (
                        <div className="flex items-center justify-between ml-4 py-2 px-3 bg-secondary/20 rounded-lg">
                          <span className="text-xs text-muted-foreground">
                            Showing {currentPage * TOPICS_PER_PAGE + 1}-
                            {Math.min((currentPage + 1) * TOPICS_PER_PAGE, siteTopics.length)} of{' '}
                            {siteTopics.length.toLocaleString()} loaded
                          </span>
                          <div className="flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => goToPage(siteId, currentPage - 1)}
                              disabled={currentPage === 0}
                              className="h-7 w-7 p-0"
                            >
                              <ChevronLeft className="w-4 h-4" />
                            </Button>
                            <span className="text-xs text-muted-foreground px-2">
                              Page {currentPage + 1} of {totalPages}
                            </span>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => goToPage(siteId, currentPage + 1)}
                              disabled={currentPage >= totalPages - 1}
                              className="h-7 w-7 p-0"
                            >
                              <ChevronRight className="w-4 h-4" />
                            </Button>
                          </div>
                        </div>
                      )}

                      {siteTopics.length === 0 && total > 0 && (
                        <div className="ml-4 p-3 rounded-lg border border-dashed border-border bg-secondary/20 text-xs text-muted-foreground flex items-center justify-between gap-2">
                          <span>
                            {total.toLocaleString()} topics on this site — none loaded yet.
                          </span>
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs"
                            onClick={() => handleLoadMoreForSite(siteId)}
                            disabled={isLoadingMore}
                          >
                            {isLoadingMore ? (
                              <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                            ) : (
                              <RefreshCw className="w-3 h-3 mr-1" />
                            )}
                            Load topics
                          </Button>
                        </div>
                      )}

                      {paginatedTopics.map((topic) => (
                        <div
                          key={topic.id}
                          className={`p-4 rounded-lg border transition-colors ml-4 ${
                            selectedTopicIds.has(topic.id)
                              ? 'border-primary bg-primary/10'
                              : 'border-border bg-secondary/30 hover:bg-secondary/50'
                          }`}
                        >
                          <div className="flex items-start gap-3">
                            <Checkbox
                              checked={selectedTopicIds.has(topic.id)}
                              onCheckedChange={() => toggleTopicSelection(topic.id)}
                              className="mt-1"
                            />
                            <div className="flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h4 className="font-medium">{topic.name}</h4>
                                {topic.isSkip && (
                                  <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-amber-500 text-amber-600 gap-1">
                                    <FlaskConical className="w-2.5 h-2.5" />
                                    Skip
                                  </Badge>
                                )}
                              </div>
                              {topic.keywords.length > 0 && (
                                <div className="flex flex-wrap gap-1 mt-2">
                                  {topic.keywords.map((keyword) => (
                                    <Badge key={keyword} variant="secondary" className="text-xs">
                                      {keyword}
                                    </Badge>
                                  ))}
                                </div>
                              )}
                              <p className="text-xs text-muted-foreground mt-2">
                                {topic.postsCount} posts
                              </p>
                            </div>
                            <Button variant="ghost" size="icon" onClick={() => handleDeleteTopic(topic.id)}>
                              <Trash2 className="w-4 h-4 text-destructive" />
                            </Button>
                          </div>
                        </div>
                      ))}

                      {siteTopics.length > 0 && moreAvailable && currentPage >= totalPages - 1 && (
                        <div className="ml-4 pt-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-xs h-7"
                            onClick={() => handleLoadMoreForSite(siteId)}
                            disabled={isLoadingMore}
                          >
                            {isLoadingMore ? (
                              <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                            ) : (
                              <RefreshCw className="w-3 h-3 mr-1" />
                            )}
                            Load 100 more ({(total - siteTopics.length).toLocaleString()} not loaded)
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </ScrollArea>
        </CardContent>
      </Card>
      <Dialog open={preparedExport !== null} onOpenChange={(open) => { if (!open) setPreparedExport(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Keywords ready</DialogTitle>
            <DialogDescription>{preparedExport?.count.toLocaleString()} topics · {preparedExport?.filename}</DialogDescription>
          </DialogHeader>
          <Button onClick={() => {
            if (preparedExport) void deliverTopicExport(preparedExport.blob, preparedExport.filename);
          }}>
            <Download className="w-4 h-4 mr-2" /> Download file
          </Button>
        </DialogContent>
      </Dialog>
      <TopicQualityReview
        open={reviewMode !== null}
        mode={reviewMode ?? 'add'}
        rows={reviewRows}
        busy={reviewBusy}
        onOpenChange={(o) => {
          if (!o) {
            if (reviewRecordId && !reviewBusy) { void updateReview(reviewRecordId, reviewRows, 'cancelled').then(() => setHistoryTick((t) => t + 1)); setReviewRecordId(null); }
            setReviewMode(null); setReviewRows([]);
          }
        }}
        onChange={setReviewRows}
        onConfirm={confirmReview}
      />
    </div>
  );
}
