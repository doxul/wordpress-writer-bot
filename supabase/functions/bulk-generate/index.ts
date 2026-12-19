import { byTopicIndex, orderedPublishDate } from './publish-order.ts';
import { preferredTopicSlug, renameTarget, pluralTopicVariants } from '../_shared/plural-topics.ts';
import { correctTopicUrl } from '../_shared/topic-url-correction.ts';
import { nicheDuplicateVariants } from './duplicate-niche.ts';
import { isGoneFromWp } from './wp-gone.ts';
import { isWpAccessBlocked, wpBlockedMessage } from './wp-access.ts';
import { transientAction, MAX_TRANSIENT_RETRIES } from './transient-errors.ts';
import { returnedWindowFirst, shouldRunRecovery } from './worker-priority.ts';
import { DEEPINFRA_DEFAULT_MODEL, resolveRecipeCardModel, resolveDeepinfraWriterModel, resolveDeepinfraRepairModel, usesHybridRecipe } from './recipe-card-model.ts';
import { canCloseOpenWindow, decideBatchWindow, DEEPINFRA_MAX_PER_BATCH, shouldPauseForWaste } from './batch-window.ts';
import { loadAllBatchRows } from './batch-pagination.ts';
import { shouldImportBatchOutput } from './batch-recovery.ts';
import { firstUnhandledTopicIndex, shouldSettleBatchTopic } from './batch-progress.ts';
const PAID_SUPERSEDED = 'Superseded by a new window (paid batch discarded)';
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { classifyBatchFailure, shouldCarry, orderNextBatch } from './batch-carry.ts';
import { deepinfraRecipeBody, mergeHybridHits, repairKindFor, applyRepair } from './deepinfra-recipe.ts';
import { deepinfraRoute } from './deepinfra-route.ts';
import { isLiveRecipeJob, firstLiveTopicIndex, paidWindowReady, shouldStartPaidCarry, livePublicationIndex } from '../_shared/recipe-live-mode.ts';
import { isL27BatchJob, l27Line, l27MergeRepairs, l27Texts, l27Usage, uniqueLines } from './deepinfra-listicle.ts';

declare const EdgeRuntime: {
  waitUntil(promise: Promise<unknown>): void;
};

const REPAIR_SLICE = 60;
const BULK_BUILD_TAG = 'v2026-11-02-mistral-default-and-repairs';
console.log(`bulk-generate BUILD=${BULK_BUILD_TAG} (module load)`);

// Wrap the source URL through images.weserv.nl so hotlink-protected hosts
// (lisimg.com, indianexpress.com, justjaredjr.com, etc.) still render the
// image on the WordPress frontend. weserv strips the cross-site Referer.
function toProxiedImageUrl(src: string): string {
  if (!src) return src;
  const stripped = src.replace(/^https?:\/\//i, '');
  // `we` = without enlargement — never upscale a small source into a blurry hero.
  return `https://images.weserv.nl/?url=${encodeURIComponent(stripped)}&w=1600&we&output=jpg&q=88`;
}

// Featured-image block: real <img> (always renders) routed through the weserv
// proxy (bypasses hotlink blocks) with skip-lazy classes so the WP lazy-load
// plugin won't replace it with an SVG placeholder.
// Some hosts refuse the weserv proxy (people.com returns 403, others 302), and
// weserv then answers with a small JSON error body — the live post showed a broken
// image. Verify the proxied URL actually serves image bytes and hot-link the
// source directly when it does not.
async function fetchIsImage(url: string, timeoutMs = 10000): Promise<boolean> {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    const r = await fetch(url, { signal: ctl.signal, headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36' } });
    clearTimeout(timer);
    if (!r.ok) { await r.body?.cancel().catch(() => {}); return false; }
    const ct = (r.headers.get('content-type') || '').toLowerCase();
    const buf = await r.arrayBuffer().catch(() => null);
    if (!buf) return false;
    return ct.startsWith('image/') && buf.byteLength > 5000;
  } catch {
    return false;
  }
}

async function resolveDisplayImageUrl(src: string): Promise<string> {
  if (!src) return src;
  const proxied = toProxiedImageUrl(src);
  if (await fetchIsImage(proxied)) return proxied;
  if (await fetchIsImage(src)) {
    console.log(`Featured image: weserv refused host, hot-linking source directly: ${src.substring(0, 90)}`);
    return src;
  }
  console.log(`Featured image: neither proxy nor source loads, using proxy URL anyway: ${src.substring(0, 90)}`);
  return proxied;
}

async function buildFeaturedImageBlock(src: string, alt: string): Promise<string> {
  const altSafe = (alt || '').replace(/"/g, '&quot;');
  const proxied = await resolveDisplayImageUrl(src);
  return `<img src="${proxied}" alt="${altSafe}" class="hotlinked-featured skip-lazy no-lazyload" style="width:100%;max-width:100%;height:auto;display:block;margin-bottom:1rem;" />`;
}

// Idempotent stripper: removes any prior featured-image block (img with our
// class, div+noscript, OR any legacy leading <img>) so re-publishing never doubles up.
const FEATURED_LEAD_STRIP_RE = /^\s*(?:<div\b[^>]*class="[^"]*hotlinked-featured[^"]*"[^>]*>\s*<\/div>\s*(?:<noscript>\s*<img\b[^>]*>\s*<\/noscript>\s*)?|<img\b[^>]*class="[^"]*hotlinked-featured[^"]*"[^>]*\/?>\s*|<img\b[^>]*>\s*)/i;

// Strip markdown asterisks anywhere in content/excerpt before saving or publishing.
function stripAsterisks(s: string | null | undefined): string {
  if (!s) return s || '';
  return s
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/\*/g, '');
}

// Featured images: search-and-hotlink only. No Cloud upload, no AI generation.
// The URL returned by generate-post (Google/Bing/DDG search) is embedded directly
// in WordPress content as <img class="hotlinked-featured">.

// Maximum time to run before self-continuing (raised from 50s — edge functions have headroom)
// Leave enough room for a durable checkpoint + handoff before the edge runtime
// starts terminating background work.
const MAX_EXECUTION_TIME = 110000;
const HANDOFF_RESERVE_MS = 15000;
const MIN_BATCH_START_BUDGET_MS = 45000;
const WORKER_LEASE_SECONDS = 150;
// Maximum topics to process per invocation
const MAX_TOPICS_PER_RUN = 30;
// A child request must finish while the coordinator still has time to save a
// checkpoint. Slow requests retry from the saved topic instead of killing the chain.
const GENERATE_POST_TIMEOUT = 85000;
// Maximum retries per topic for non-rate-limit errors (one immediate + retries)
const MAX_RETRIES = 2;
// Maximum retries per topic specifically for AI Gateway rate-limit errors
const RATE_LIMIT_MAX_RETRIES = 5;
// Number of topics to process per batch (parallel with stagger). Reduced from 5 → 3
// so a single stalled Mistral call doesn't drag siblings down with it.
const PARALLEL_BATCH_SIZE = 3;
// Delay between parallel topics in a batch (ms) to stagger API calls
const INTER_TOPIC_DELAY = 350;
// Cooldown between generation batches when a rate-limit was hit in the previous batch (ms).
// On healthy batches (zero 429s) we skip this entirely — see adaptive logic below.
const INTER_BATCH_DELAY = 1500;
// Wait before retrying a topic that hit an AI Gateway rate limit (ms)
const RATE_LIMIT_RETRY_DELAY = 45000;
// Wait before resuming after 5 consecutive rate-limit failures (ms). One reset allowed per run.
const RATE_LIMIT_COOLDOWN = 60000;
// Number of topics to check for duplicates in one burst (decoupled from generation batch size)
const DUPLICATE_CHECK_BATCH_SIZE = 25;
const DEEPINFRA_DUP_SCAN_SIZE = 150;

// ===== Mistral batch mode (50% pricing) =====
// Poll budget per invocation — leaves headroom under MAX_EXECUTION_TIME so we can
// persist state and self-continue instead of being killed mid-poll.
const BATCH_POLL_INTERVAL = 15000;
const BATCH_POLL_BUDGET = 95000;
// Topics per Mistral batch job (one window = one uploaded .jsonl + one batch job)
const BATCH_WINDOW_SIZE = 25;
const MISTRAL_API = 'https://api.mistral.ai/v1';

function mistralHeaders(): Record<string, string> {
  const key = Deno.env.get('MISTRAL_API_KEY');
  if (!key) throw new Error('MISTRAL_API_KEY is not configured');
  return { Authorization: `Bearer ${key}` };
}

async function mistralUploadBatchFile(jsonl: string, filename: string): Promise<string> {
  const form = new FormData();
  form.append('purpose', 'batch');
  form.append('file', new Blob([jsonl], { type: 'application/jsonl' }), filename);
  const res = await fetch(`${MISTRAL_API}/files`, { method: 'POST', headers: mistralHeaders(), body: form });
  if (!res.ok) throw new Error(`Mistral file upload failed ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  if (!data?.id) throw new Error('Mistral file upload returned no id');
  return data.id as string;
}

async function mistralCreateBatchJob(fileId: string, model: string, metadata: Record<string, string>): Promise<string> {
  const res = await fetch(`${MISTRAL_API}/batch/jobs`, {
    method: 'POST',
    headers: { ...mistralHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      input_files: [fileId],
      model,
      endpoint: '/v1/chat/completions',
      timeout_hours: 24,
      metadata,
    }),
  });
  if (!res.ok) throw new Error(`Mistral batch create failed ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  if (!data?.id) throw new Error('Mistral batch create returned no id');
  return data.id as string;
}

async function mistralGetBatchJob(batchId: string): Promise<any> {
  const res = await fetch(`${MISTRAL_API}/batch/jobs/${batchId}`, { headers: mistralHeaders() });
  if (!res.ok) throw new Error(`Mistral batch fetch failed ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return await res.json();
}

async function mistralDownloadFile(fileId: string): Promise<string> {
  const res = await fetch(`${MISTRAL_API}/files/${fileId}/content`, { headers: mistralHeaders() });
  if (!res.ok) throw new Error(`Mistral file download failed ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return await res.text();
}

// ===== DeepInfra batch (OpenAI-compatible, Mistral Small 24B, batch pricing) =====
const DEEPINFRA_API = 'https://api.deepinfra.com/v1/openai';
const DEEPINFRA_MODEL = DEEPINFRA_DEFAULT_MODEL;
function deepinfraHeaders(): Record<string, string> {
  const key = Deno.env.get('DEEPINFRA_API_KEY');
  if (!key) throw new Error('DEEPINFRA_API_KEY is not configured');
  return { Authorization: `Bearer ${key}` };
}
async function deepinfraUpload(jsonl: string, filename: string): Promise<string> {
  const form = new FormData();
  form.append('purpose', 'batch');
  form.append('file', new Blob([jsonl], { type: 'application/jsonl' }), filename);
  const res = await fetch(`${DEEPINFRA_API}/files`, { method: 'POST', headers: deepinfraHeaders(), body: form });
  if (!res.ok) throw new Error(`DeepInfra file upload failed ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  if (!data?.id) throw new Error('DeepInfra file upload returned no id');
  return data.id as string;
}
async function deepinfraCreateBatch(fileId: string, metadata: Record<string, string>): Promise<string> {
  const res = await fetch(`${DEEPINFRA_API}/batches`, {
    method: 'POST',
    headers: { ...deepinfraHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ input_file_id: fileId, endpoint: '/v1/chat/completions', completion_window: '24h', metadata }),
  });
  if (!res.ok) throw new Error(`DeepInfra batch create failed ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  if (!data?.id) throw new Error('DeepInfra batch create returned no id');
  return data.id as string;
}
async function deepinfraGetBatch(batchId: string): Promise<any> {
  const res = await fetch(`${DEEPINFRA_API}/batches/${batchId}`, { headers: deepinfraHeaders() });
  if (!res.ok) throw new Error(`DeepInfra batch fetch failed ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return await res.json();
}
async function deepinfraDownload(fileId: string): Promise<string> {
  const res = await fetch(`${DEEPINFRA_API}/files/${fileId}/content`, { headers: deepinfraHeaders() });
  if (!res.ok) throw new Error(`DeepInfra file download failed ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return await res.text();
}
// One combined JSON request per recipe topic, built from the template prompts.
function buildDeepinfraRecipeRequest(topic: string, tpl: any, part: 'all' | 'prose' | 'recipe' = 'all'): { system: string; user: string } {
  if (part !== 'all') return buildDeepinfraPartRequest(topic, tpl, part);
  const fill = (x: string) => (x || '').replace(/\{\{TOPIC\}\}/gi, topic).replace(/\{topic\}/gi, topic);
  const system = 'You are an expert food blog writer. You will be given a recipe topic. ' +
    'Return ONLY a single valid JSON object (no markdown, no code fences, no commentary) ' +
    'with exactly these keys: blogIntro (string, plain text), recipe (object), ' +
    'faq (string, raw HTML), conclusion (string, plain text). ' +
    'Follow every instruction block below exactly. Never use em dashes, double asterisks, ' +
    'AI phrases, idioms, or inverted commas.';
  const user = `Topic: "${topic}"\n\nReturn a single JSON object:\n{\n  "blogIntro": "<see INTRO instructions>",\n  "recipe":    { ...see RECIPE JSON schema... },\n  "faq":       "<see FAQ instructions, raw HTML>",\n  "conclusion":"<see CONCLUSION instructions>"\n}\n\n` +
    `=== INTRO instructions ===\n${fill(tpl?.content_prompt || '')}\n\n` +
    `=== RECIPE JSON instructions ===\n${fill(tpl?.recipe_prompt || '')}\n(Place that recipe object as the value of "recipe". Do not nest it under another key.)\n\n` +
    `=== FAQ instructions ===\n${fill(tpl?.section_2_prompt || '')}\n(Return the FAQ as a single HTML string in "faq".)\n\n` +
    `=== CONCLUSION instructions ===\n${fill(tpl?.conclusion_prompt || '')}\n\n` +
    `=== LENGTH REQUIREMENTS (mandatory, do not shorten) ===\n` +
    `- blogIntro: at least 4 full paragraphs, 350 to 450 words total, covering where the dish comes from, how it tastes and feels, and the key home cooking technique. Separate paragraphs with a blank line.\n` +
    `- recipe instructions: every step must be 2 to 3 complete sentences with heat levels, timings and visual signs of doneness.\n` +
    `- faq: at least 5 question and answer pairs, each answer 2 to 4 sentences, 300 words or more in total.\n` +
    `- conclusion: at least 2 full paragraphs, 150 to 200 words, on storage, reheating and serving ideas.\n\n` +
    `Output ONLY the JSON object.`;
  return { system, user };
}

// Hybrid split: prose (intro/FAQ/conclusion) from the job model, recipe card
// (ingredients, directions, equipment, nutrition, notes) from the recipe-card model.
function buildDeepinfraPartRequest(topic: string, tpl: any, part: 'prose' | 'recipe'): { system: string; user: string } {
  const fill = (x: string) => (x || '').replace(/\{\{TOPIC\}\}/gi, topic).replace(/\{topic\}/gi, topic);
  const rules = 'Never use em dashes, double asterisks, AI phrases, idioms, or inverted commas.';
  if (part === 'recipe') {
    return {
      system: 'You are an expert recipe developer. Return ONLY a single valid JSON object (no markdown, no code fences) with exactly one key: recipe (object). ' + rules,
      user: `Topic: "${topic}"\n\nReturn {"recipe": { ...see RECIPE JSON schema... }}\n\n=== RECIPE JSON instructions ===\n${fill(tpl?.recipe_prompt || '')}\n(Place that recipe object as the value of "recipe". Do not nest it under another key.)\n\n` +
        `=== LENGTH REQUIREMENTS ===\n- recipe instructions: every step must be 2 to 3 complete sentences with heat levels, timings and visual signs of doneness.\n\nOutput ONLY the JSON object.`,
    };
  }
  return {
    system: 'You are an expert food blog writer. Return ONLY a single valid JSON object (no markdown, no code fences) with exactly these keys: blogIntro (string, plain text), faq (string, raw HTML), conclusion (string, plain text). ' + rules,
    user: `Topic: "${topic}"\n\nReturn {"blogIntro": "...", "faq": "...", "conclusion": "..."}\n\n` +
      `=== INTRO instructions ===\n${fill(tpl?.content_prompt || '')}\n\n` +
      `=== FAQ instructions ===\n${fill(tpl?.section_2_prompt || '')}\n(Return the FAQ as a single HTML string in "faq".)\n\n` +
      `=== CONCLUSION instructions ===\n${fill(tpl?.conclusion_prompt || '')}\n\n` +
      `=== LENGTH REQUIREMENTS (mandatory, do not shorten) ===\n` +
      `- blogIntro: at least 4 full paragraphs, 350 to 450 words total, covering where the dish comes from, how it tastes and feels, and the key home cooking technique. Separate paragraphs with a blank line.\n` +
      `- faq: exactly 5 to 6 distinct question and answer pairs, each answer 2 to 4 sentences, 300 words or more in total. Never repeat a question, answer or sentence.\n` +
      `- conclusion: at least 2 full paragraphs, 150 to 200 words, on storage, reheating and serving ideas.\n` +
      `- Never repeat any sentence anywhere in the output. Stop once each section is complete and close the JSON.\n\nOutput ONLY the JSON object.`,
  };
}

// Parse a batch output .jsonl into { custom_id: { text, prompt_tokens, completion_tokens } }
function parseBatchOutput(jsonl: string): Record<string, { text: string; promptTokens: number; completionTokens: number; error?: string; statusCode?: number }> {
  const out: Record<string, { text: string; promptTokens: number; completionTokens: number; error?: string; statusCode?: number }> = {};
  for (const line of jsonl.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    try {
      const row = JSON.parse(t);
      const id = row?.custom_id;
      if (!id) continue;
      const body = row?.response?.body ?? row?.response ?? {};
      const text = body?.choices?.[0]?.message?.content ?? '';
      const usage = body?.usage || {};
      out[id] = {
        text: typeof text === 'string' ? text : '',
        promptTokens: Number(usage.prompt_tokens) || 0,
        completionTokens: Number(usage.completion_tokens) || 0,
        statusCode: Number(row?.response?.status_code) || undefined,
        error: row?.error ? String(row.error?.message || (typeof row.error === 'object' ? JSON.stringify(row.error) : row.error)).slice(0, 300) : (body?.error ? String(body.error?.message || body.error).slice(0, 300) : undefined),
      };
    } catch (_e) {
      console.warn('Unparseable batch output line');
    }
  }
  return out;
}

// Helper: detect AI Gateway rate-limit errors from error message strings
function isRateLimitError(msg: string | undefined | null): boolean {
  if (!msg) return false;
  const m = msg.toLowerCase();
  return m.includes('rate limits exceeded') || m.includes('rate limit') || m.includes(' 429') || m.includes(':429') || m.includes('"429"');
}

interface BulkGenerateRequest {
  jobId: string;
}

interface TopicItem {
  name: string;
  keywords: string[];
  is_skip?: boolean;
}

async function recoverStuckJobs(supabase: any, supabaseUrl: string, anonKey: string) {
  try {
    // Recovery is based only on an expired worker lease. General progress writes
    // must never make a dead coordinator look alive.
    const { data: stuckJobs, error } = await supabase.rpc('recover_expired_bulk_generation_jobs');
    if (error) {
      console.error('Error checking for stuck jobs:', error);
      return;
    }
    const recoveredIds = new Set((stuckJobs || []).map((row: any) => row.job_id));

    // Pending work is safe to invoke repeatedly because claim_bulk_generation_job
    // grants a single, fenced lease to exactly one invocation.
    const { data: pendingJobs, error: pendingError } = await supabase
      .from('bulk_generation_jobs')
      .select('id')
      .eq('status', 'pending')
      // A started batch job can legitimately rewind its cursor to 0 while it
      // revisits early topics, so a batch phase also marks it as in progress.
      .or('current_index.gt.0,batch_phase.not.is.null')
      .limit(20);
    if (pendingError) {
      console.error('Error checking for stuck pending jobs:', pendingError);
      return;
    }

    for (const pendingJob of pendingJobs || []) recoveredIds.add(pendingJob.id);
    for (const jobId of recoveredIds) {
      console.log(`Triggering leased continuation for job ${jobId}`);
      await selfContinue(jobId, supabaseUrl, anonKey);
    }
  } catch (err) {
    console.error('Error in recoverStuckJobs:', err);
  }
}

async function selfContinue(jobId: string, supabaseUrl: string, anonKey: string) {
  console.log(`Self-continuing job ${jobId}...`);
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(`${supabaseUrl}/functions/v1/bulk-generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': serviceRoleKey,
          'Authorization': `Bearer ${serviceRoleKey}`,
        },
        body: JSON.stringify({ jobId }),
      });
      console.log(`Self-continue response status: ${response.status} (attempt ${attempt})`);
      if (response.ok) return true;
      console.error(`Self-continue error: ${await response.text()}`);
    } catch (error) {
      console.error(`Self-continue attempt ${attempt} failed:`, error);
    }
    if (attempt < 3) await new Promise(resolve => setTimeout(resolve, attempt * 500));
  }
  return false;
}

async function processJob(jobId: string, supabaseUrl: string, serviceRoleKey: string, anonKey: string) {
  const startTime = Date.now();
  const supabase = createClient(supabaseUrl, serviceRoleKey);
  const workerToken = crypto.randomUUID();
  
  console.log(`Starting background processing for job: ${jobId}`);
  
  // Get the job with retry logic
  let job: any = null;
  let jobError = null;
  const maxJobRetries = 3;
  
  for (let retry = 0; retry < maxJobRetries; retry++) {
    if (retry > 0) {
      console.log(`Retrying job fetch (attempt ${retry + 1}/${maxJobRetries})...`);
      await new Promise(resolve => setTimeout(resolve, 2000 * retry)); // Exponential backoff
    }
    
    try {
      const result = await supabase
        .from('bulk_generation_jobs')
        .select('*')
        .eq('id', jobId)
        .single();
      
      if (result.data) {
        job = result.data;
        jobError = null;
        break;
      }
      jobError = result.error;
    } catch (err) {
      jobError = err;
      console.error(`Job fetch attempt ${retry + 1} failed:`, err);
    }
  }
  
  if (jobError || !job) {
    console.error('Failed to fetch job after all retries:', jobError);
    // No lease was claimed: only the independent watchdog may retry this job.
    // Self-continuing here would create competing unowned request chains.
    return;
  }
  
  // CRITICAL: Only process jobs that are in 'pending' or 'running' (for stuck restarts) status
  // 'paused' and 'cancelled' jobs should NOT be automatically resumed
  if (job.status === 'completed' || job.status === 'cancelled' || job.status === 'paused') {
    console.log(`Job ${jobId} is ${job.status}, not processing (paused/cancelled jobs require manual resume)`);
    return;
  }
  
  // The database grants one expiring lease. A second invocation cannot claim a
  // healthy running job, and a replaced worker is fenced from future writes.
  const { data: claimRows, error: claimError } = await supabase.rpc('claim_bulk_generation_job', {
    p_job_id: jobId,
    p_worker_token: workerToken,
    p_lease_seconds: WORKER_LEASE_SECONDS,
  });
  const claimResult = Array.isArray(claimRows) ? claimRows[0] : claimRows;
  
  if (claimError) {
    console.error(`Failed to claim job ${jobId}:`, claimError);
    return;
  }
  
  if (!claimResult) {
    // Job status changed to paused/cancelled/completed
    console.log(`Job ${jobId} could not be claimed (current status: ${job.status}), skipping`);
    return;
  }
  
  // Use the CLAIMED result as our job data (most up-to-date state from DB)
  job = claimResult;
  
  console.log(`Successfully claimed job ${jobId} for processing`);

  const fencedJobUpdate = (values: Record<string, unknown>) => supabase
    .from('bulk_generation_jobs')
    .update(values)
    .eq('id', jobId)
    .eq('worker_token', workerToken);

  let leaseLost = false;
  const renewLease = async () => {
    const now = new Date();
    const { data, error } = await fencedJobUpdate({
      heartbeat_at: now.toISOString(),
      lease_expires_at: new Date(now.getTime() + WORKER_LEASE_SECONDS * 1000).toISOString(),
    }).select('id').maybeSingle();
    if (error || !data) {
      leaseLost = true;
      console.warn(`Worker ${workerToken} lost lease for job ${jobId}`);
    }
  };
  
  const topics: TopicItem[] = ((job.topics as any[]) || [])
    .map((t: any) =>
      typeof t === 'string'
        ? { name: t, keywords: [], is_skip: false }
        : { name: t?.name ?? '', keywords: t?.keywords ?? [], is_skip: !!t?.is_skip }
    )
    .filter((t) => t.name);
  const completedPosts: any[] = job.completed_posts || [];
  const failedPosts: any[] = job.failed_posts || [];
  let currentIndex = job.current_index || 0;
  if (job.ai_provider === 'deepinfra') {
    currentIndex = Math.min(currentIndex, firstUnhandledTopicIndex(topics, completedPosts, failedPosts));
  }

  const readJobStatus = async (): Promise<string | null> => {
    const { data, error } = await supabase
      .from('bulk_generation_jobs')
      .select('status,worker_token')
      .eq('id', jobId)
      .maybeSingle();
    if (error) throw new Error(`Worker status read failed: ${error.message}`);
    if (!data || data.worker_token !== workerToken) {
      leaseLost = true;
      throw new Error('Worker lease lost; saved results left for the current owner');
    }
    return data?.status ?? null;
  };

  // A manual pause (or cancel) always wins over an automatic handoff. Previously a
  // handoff wrote status='pending' unconditionally, so a pause landing mid-batch was
  // overwritten and the watchdog picked the job straight back up. The status guard is
  // applied inside the UPDATE, so a pause that lands during the write still wins, and
  // the next worker is only invoked when the handoff row actually changed.
  const handOffOrStop = async (
    saveIndex: number,
    activity = 'Handing off automatically to the next worker',
  ): Promise<void> => {
    if (job.ai_provider === 'deepinfra') {
      saveIndex = Math.min(saveIndex, firstUnhandledTopicIndex(topics, completedPosts, failedPosts));
    }
    const progress = {
      current_index: saveIndex,
      completed_posts: completedPosts,
      failed_posts: failedPosts,
    };
    const status = await readJobStatus();
    if (status === 'paused' || status === 'cancelled' || status === 'completed') {
      console.log(`Job ${jobId} is ${status} — saving progress and stopping instead of handing off`);
      await fencedJobUpdate({
        ...progress,
        worker_token: null,
        lease_expires_at: null,
        current_activity: null,
      });
      return;
    }
    const { data: handed, error: handErr } = await supabase
      .from('bulk_generation_jobs')
      .update({
        status: 'pending',
        ...progress,
        worker_token: null,
        lease_expires_at: null,
        heartbeat_at: new Date().toISOString(),
        current_activity: activity,
      })
      .eq('id', jobId)
      .eq('worker_token', workerToken)
      .not('status', 'in', '("paused","cancelled","completed")')
      .select('id');
    if (handErr) {
      console.error(`Handoff write failed for job ${jobId}:`, handErr);
      return;
    }
    if (!handed || handed.length === 0) {
      console.log(`Job ${jobId} was paused/cancelled or re-claimed during handoff — not self-continuing`);
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 100));
    await selfContinue(jobId, supabaseUrl, anonKey);
  };


  console.log(`Job ${jobId}: Starting from index ${currentIndex}, total topics: ${topics.length}`);

  // Live activity ticker — surfaced to UI via `current_activity` column.
  const setActivity = async (text: string) => {
    try {
      await fencedJobUpdate({ current_activity: text, updated_at: new Date().toISOString() });
    } catch (e) {
      console.warn('setActivity failed:', e);
    }
  };

  // Incremental snapshot save of completed/failed arrays (for real-time counts).
  const persistCounts = async () => {
    try {
      await fencedJobUpdate({
          completed_posts: completedPosts,
          failed_posts: failedPosts,
          updated_at: new Date().toISOString(),
        });
    } catch (e) {
      console.warn('persistCounts failed:', e);
    }
  };

  // Helper: remove a topic row from the Topics tab once its post is confirmed
  // published on WordPress (or skipped because it already exists on WordPress).
  // Matches on user_id + site_id + name. Errors are non-fatal.
  const deleteTopicByName = async (name: string) => {
    // Match on site_id + name only: retry jobs can run under a different
    // session user_id than the one that imported the topic.
    if (!job.site_id || !name) return;
    try {
      const { error } = await supabase
        .from('topics')
        .delete()
        .eq('site_id', job.site_id)
        .in('name', job.skip_duplicate_check || /net\s*worth|biograph|celebrit/i.test(siteInfo?.niche || '') ? [name] : [name, ...pluralTopicVariants(name).map(slug => slug.replace(/-/g, ' '))]);
      if (error) console.warn(`Topic cleanup failed for "${name}":`, error.message);
      else console.log(`Topic cleanup: removed "${name}" from topics table`);
    } catch (e: any) {
      console.warn(`Topic cleanup threw for "${name}":`, e?.message || e);
    }
  };


  // Fetch the user's OpenAI keys (if any) so generate-post can rotate through them
  let openaiApiKeys: string[] = [];
  if (job.ai_provider === 'openai') {
    const { data: aiRow } = await supabase
      .from('ai_settings')
      .select('openai_api_keys')
      .eq('user_id', job.user_id)
      .maybeSingle();
    openaiApiKeys = ((aiRow as any)?.openai_api_keys || []).filter((k: string) => k && k.trim().length > 0);
    console.log(`Job ${jobId}: loaded ${openaiApiKeys.length} OpenAI key(s) for rotation`);
  }
  
  // Check if already done
  if (currentIndex >= topics.length) {
    console.log(`Job ${jobId} already processed all topics`);
    await fencedJobUpdate({ status: 'completed', worker_token: null, lease_expires_at: null, current_activity: null });
    return;
  }
  
  // Get site info for publishing
  let siteInfo: { site_url: string; username: string; application_password: string; amazon_affiliate_tag: string | null; niche?: string | null } | null = null;
  let editorIds: number[] = [];
  
  if (job.site_id) {
    const { data: site } = await supabase
      .from('wordpress_sites')
      .select('*')
      .eq('id', job.site_id)
      .single();
    siteInfo = site;
    
    // Fetch WordPress editors for author assignment
    if (site && job.auto_publish) {
      try {
        let wpUrl = site.site_url.trim();
        if (!wpUrl.startsWith('http://') && !wpUrl.startsWith('https://')) {
          wpUrl = 'https://' + wpUrl;
        }
        if (!wpUrl.endsWith('/')) wpUrl += '/';
        
        const credentials = btoa(`${site.username}:${site.application_password}`);
        
        // Fetch users with editor role (excludes admins)
        const editorsResponse = await fetch(`${wpUrl}wp-json/wp/v2/users?roles=editor&per_page=100`, {
          headers: { 'Authorization': `Basic ${credentials}` }
        });
        
        if (editorsResponse.ok) {
          const editors = await editorsResponse.json();
          if (Array.isArray(editors) && editors.length > 0) {
            editorIds = editors.map((e: any) => e.id);
            console.log(`Found ${editorIds.length} editor(s) for post assignment: ${editorIds.join(', ')}`);
          } else {
            console.log('No editors found on WordPress site, posts will use default author');
          }
        } else {
          console.warn('Failed to fetch WordPress editors:', editorsResponse.status);
        }
      } catch (error) {
        console.error('Error fetching WordPress editors:', error);
      }
    }
  }
  
  // === REPUBLISH PHASE: Retry publish-error posts before generating new content ===
  if (job.auto_publish && siteInfo) {
    const publishErrorPosts = completedPosts.filter(
      (p: any) => !p.skipped && !p.published && !p.scheduled && p.error && p.postId
    );
    
    if (publishErrorPosts.length > 0) {
      console.log(`Found ${publishErrorPosts.length} posts with publish errors, attempting republish...`);
      
      let wpUrl = siteInfo.site_url.trim();
      if (!wpUrl.startsWith('http://') && !wpUrl.startsWith('https://')) {
        wpUrl = 'https://' + wpUrl;
      }
      if (!wpUrl.endsWith('/')) wpUrl += '/';
      const wpApiUrl = `${wpUrl}wp-json/wp/v2/posts`;
      const credentials = btoa(`${siteInfo.username}:${siteInfo.application_password}`);
      
      const postIds = publishErrorPosts.map((p: any) => p.postId);
      const { data: postsToRepublish } = await supabase
        .from('posts')
        .select('*')
        .in('id', postIds);
      
      if (postsToRepublish && postsToRepublish.length > 0) {
        let republishedCount = 0;
        
        for (let i = 0; i < postsToRepublish.length; i++) {
          // Time check
          if (Date.now() - startTime > MAX_EXECUTION_TIME) {
            console.log('Time limit reached during republish phase, will continue next run');
            break;
          }
          
          const post = postsToRepublish[i];
          
          // Hot-link the featured image URL directly (no Cloud upload).
          const republishUrl: string | null = post.featured_image_url || null;

          let republishContent = stripAsterisks(post.content || '').replace(FEATURED_LEAD_STRIP_RE, '');
          if (republishUrl) {
            republishContent = `${await buildFeaturedImageBlock(republishUrl, post.title || '')}\n${republishContent}`;
          }
          const wpPostData: any = {
            title: post.title,
            content: republishContent,
            excerpt: stripAsterisks(post.excerpt || ''),
            status: 'publish',
            featured_media: 0,
          };

          
          if (editorIds.length > 0) {
            wpPostData.author = editorIds[i % editorIds.length];
          }
          
          // Retry logic
          const WP_MAX_RETRIES = 2;
          let wpResponse: Response | null = null;
          let wpResponseText = '';
          let wpLastError: Error | null = null;
          
          for (let attempt = 0; attempt <= WP_MAX_RETRIES; attempt++) {
            try {
              if (attempt > 0) {
                await new Promise(r => setTimeout(r, 3000));
              }
              wpResponse = await fetch(wpApiUrl, {
                method: 'POST',
                headers: {
                  'Authorization': `Basic ${credentials}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify(wpPostData),
              });
              wpResponseText = await wpResponse.text();
              wpLastError = null;
              break;
            } catch (fetchError) {
              wpLastError = fetchError instanceof Error ? fetchError : new Error('WP fetch failed');
            }
          }
          
          if (wpLastError || !wpResponse) continue;
          
          if (wpResponse.ok && !wpResponseText.trimStart().startsWith('<')) {
            try {
              const wpResult = JSON.parse(wpResponseText);
              console.log(`Republished "${post.title}" as WP post ${wpResult.id}`);
              // Inline <img> already injected into republishContent above; FIFU no longer used.
              
              await supabase
                .from('posts')
                .update({
                  status: 'published',
                  published_at: new Date().toISOString(),
                  wordpress_post_id: wpResult.id,
                  site_id: job.site_id,
                  error: null,
                })
                .eq('id', post.id);
              
              // Update completed_posts entry
              const entryIndex = completedPosts.findIndex((p: any) => p.postId === post.id);
              if (entryIndex !== -1) {
                completedPosts[entryIndex] = {
                  ...completedPosts[entryIndex],
                  published: true,
                  wordpressPostId: wpResult.id,
                  error: undefined,
                };
              }
              // Topics-tab cleanup: republish succeeded, remove the topic keyword
              await deleteTopicByName(post.title);
              republishedCount++;
            } catch (parseErr) {
              console.error(`Failed to parse WP response for "${post.title}":`, parseErr);
            }
          } else {
            console.error(`Republish failed for "${post.title}": ${wpResponse?.ok ? 'HTML response' : `status ${wpResponse?.status}`}`);
          }
          
          if (i < postsToRepublish.length - 1) {
            await new Promise(r => setTimeout(r, 500));
          }
        }
        
        console.log(`Republish phase complete: ${republishedCount}/${publishErrorPosts.length} posts republished`);
        
        // Save updated completed_posts
        await fencedJobUpdate({ completed_posts: completedPosts, updated_at: new Date().toISOString() });
      }
    }
  }
  
  // Get template info with retry logic to handle transient DB connection issues
  let templates: any[] | null = null;
  for (let templateRetry = 0; templateRetry < 3; templateRetry++) {
    if (templateRetry > 0) {
      console.log(`Retrying template fetch (attempt ${templateRetry + 1}/3)...`);
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
    const { data, error: templateFetchError } = await supabase
      .from('content_templates')
      .select('*');
    if (data && !templateFetchError) {
      templates = data;
      break;
    }
    console.error(`Template fetch attempt ${templateRetry + 1} failed:`, templateFetchError);
  }
  
  // Find template - check cloud templates first, then use defaults
  let template = templates?.find(t => t.id === job.template_id);
  
  // Default template configs
  const defaultTemplates: Record<string, any> = {
    'default-listicle': {
      type: 'listicle',
      item_count: 10,
      include_images: true,
      include_affiliate_links: true,
      tone: 'friendly',
      intro_prompt: 'write 2 intro paragraphs on {{TOPIC}} Be straight forward and dont use any idioms or scenarios. Never use AI dashes or out long double hyphens or em dashes or double asterisks or stupid cheesy AI communication points or inverted commas and answer like a human in an actual conversation, not an LLM. Write like you are a 40 year old American blog mom and blog writer and strictly do not go above 200 words total.',
      product_prompt: 'Write 2 small paragraphs about {{PRODUCT_TITLE}} in the context of {{TOPIC}}. Do not say the phrase "the product". Be straight forward and dont use any idioms or scenarios. Never use AI dashes or long double hyphens or em-dashes or double asterisks or stupid cheesy AI communication points or inverted commas and answer like a human in an actual conversation, not an LLM. Do not link to or mention any sources just output the text only without any external links. Do not mention the numbers or versions when it comes to mentioning product names. Write like you are a 40 year old American blog writer. Strictly do not go above 75 words total and just go straight into defining the benefits and usefulness of {{PRODUCT_TITLE}} in the context of {{TOPIC}}.',
    },
    'default-article': {
      type: 'article',
      item_count: 0,
      include_images: false,
      include_affiliate_links: false,
      tone: 'friendly',
      content_prompt: `Act as a skilled content writer who is proficient in SEO writing and has excellent English language skills. To get started, please create two tables. The first table should contain an outline of the article, and the second table should contain the article itself. Please use Markdown language to bold the heading of the second table.
Before writing the article, please compose an outline that includes at least 10 headings and subheadings (including H1, H2, H3, and H4 headings). Then, proceed to write the article based on the outline step-by-step. The article should be 1500 words long, unique, SEO-optimized, and human-written in English. It should cover the given topic and include at least 10 headings and subheadings (including H1, H2, H3, and H4 headings). Please compose the article in your own words, avoiding copying and pasting from other sources.
When producing content, please consider complexity and burstiness, striving to achieve high levels of both without sacrificing specificity or context. Use paragraphs that fully engage the reader, and write in a conversational style that is human-like. This means employing an informal tone, utilizing personal pronouns, keeping it simple, engaging the reader, utilizing the active voice, keeping it brief, asking rhetorical questions, and incorporating analogies and metaphors. Please end the article with a conclusion paragraph and 5 unique FAQs after the conclusion. Additionally, remember to bold the title and all headings of the article and use appropriate headings for H tags.
Now, please write an article on {{TOPIC}} and out put the text with complete HTML with h1,h2 etc tags ready to be published to a website. Give the headings h2 tags and subheadings h3 tags and so forth. Do not output table one with outline just out put table two with proper html.`,
    },
    'default-joke': {
      type: 'joke',
      item_count: 0,
      include_images: false,
      include_affiliate_links: false,
      tone: 'casual',
      font_family: 'Delius',
      joke_prompt: `Write exactly 50 ORIGINAL short jokes about {{TOPIC}}. Output ONLY a JSON array — no markdown code fences, no numbering, no commentary. EVERY item MUST be an object of the form {"setup":"...","punchline":"..."} with BOTH fields filled. The "setup" is the question or premise; the "punchline" is the answer or twist. For one-liner style jokes, split them into a short setup teaser and the rest as the punchline. Keep each joke under 280 chars total. If you have already given me jokes earlier in this conversation, do NOT repeat any of them and do NOT rephrase them. If you genuinely cannot produce 50 more unique high-quality jokes about {{TOPIC}}, return the JSON literal "DONE" instead of an array.`,
    },
  };
  
  if (!template && job.template_id.startsWith('default-')) {
    // Joke-only override: prefer the user's saved is_default joke template if it exists
    if (job.template_id === 'default-joke') {
      const jokeOverride = templates?.find(
        (t) => t.user_id === job.user_id && t.type === 'joke' && (t as any).is_default === true
      );
      if (jokeOverride) {
        template = jokeOverride;
      }
    }
    if (!template) {
      template = defaultTemplates[job.template_id];
    }
  }
  
  if (!template) {
    console.error('Template not found:', job.template_id);
    await fencedJobUpdate({ status: 'failed', error: 'Template not found', worker_token: null, lease_expires_at: null });
    return;
  }
  
  let topicsProcessedThisRun = 0;
  
  // Helper function to process a single topic
  async function processSingleTopic(topicIndex: number, topic: TopicItem, extraBody: Record<string, unknown> = {}): Promise<{ success: boolean; result?: any; error?: string }> {
    if (leaseLost) return { success: false, error: 'Worker lease lost before topic start' };
    await renewLease();
    console.log(`Processing topic ${topicIndex + 1}/${topics.length}: ${topic.name}`);
    console.log(`Template type: ${template.type}, has content_prompt: ${!!template.content_prompt}`);
    
    try {
      let generateResult;
      let lastError: Error | null = null;
      
      // Retry loop - cap depends on whether last failure was a rate-limit error
      let attempt = 0;
      while (true) {
        const wasRateLimit = isRateLimitError(lastError?.message);
        const nonRateCap = template.type === 'joke' ? 1 : MAX_RETRIES;
        const cap = wasRateLimit ? RATE_LIMIT_MAX_RETRIES : nonRateCap;
        if (attempt > cap) break;

        if (attempt > 0) {
          const waitMs = wasRateLimit ? RATE_LIMIT_RETRY_DELAY : 3000;
          console.log(`Retrying topic "${topic.name}" (attempt ${attempt + 1}/${cap + 1})${wasRateLimit ? ` after ${waitMs/1000}s rate-limit cooldown` : ''}...`);
          await new Promise(resolve => setTimeout(resolve, waitMs));
        }
        
        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => {
            controller.abort();
            console.log(`Topic "${topic.name}" timed out after ${GENERATE_POST_TIMEOUT / 60000} minutes (attempt ${attempt + 1})`);
          }, GENERATE_POST_TIMEOUT);
          
          try {
            const generateResponse = await fetch(`${supabaseUrl}/functions/v1/generate-post`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${serviceRoleKey}`,
                 'x-bulk-keepalive': '1',
              },
              body: JSON.stringify({
                topic: topic.name,
                keywords: topic.keywords || [],
                itemCount: template.item_count || 10,
                introPrompt: template.intro_prompt || '',
                productPrompt: template.product_prompt || '',
                contentPrompt: template.content_prompt || '',
                section1Prompt: template.section_1_prompt || '',
                section2Prompt: template.section_2_prompt || '',
                headingPrompt: (template as any).heading_prompt || '',
                recipePrompt: (template as any).recipe_prompt || '',
                conclusionPrompt: (template as any).conclusion_prompt || '',
                themeColor: (job as any).style_color || (template as any).theme_color || '',
                fontFamily: (job as any).style_font || (template as any).font_family || '',
                templateType: template.type || 'listicle',
                tone: template.tone || 'friendly',
                includeImages: template.include_images ?? true,
                includeAffiliateLinks: template.include_affiliate_links ?? true,
                amazonAffiliateTag: siteInfo?.amazon_affiliate_tag || '',
                customTopImageUrl: (template as any).custom_top_image_url || '',
                jokePrompt: (template as any).joke_prompt || '',
                aiProvider: job.ai_provider || 'mistral',
                aiModel: job.ai_model || 'mistral-large-2512',
                factsModel: (job as any).facts_model || 'mistral-large-2512',
                openaiApiKeys,
                useResearch: (job as any).use_research === true,
                jobId: jobId,
                prioritizeCreator: (job as any).prioritize_creator !== false,
                ...extraBody,
              }),
              signal: controller.signal,
            });
            
            clearTimeout(timeoutId);
            
            if (!generateResponse.ok) {
              const errorText = await generateResponse.text();
              throw new Error(`Generate-post returned ${generateResponse.status}: ${errorText.substring(0, 200)}`);
            }
            
            generateResult = await generateResponse.json();
          } catch (fetchError) {
            clearTimeout(timeoutId);
            if (fetchError instanceof Error && fetchError.name === 'AbortError') {
              throw new Error(`Generation timed out after ${GENERATE_POST_TIMEOUT / 60000} minutes`);
            }
            throw fetchError;
          }
          
          if (!generateResult.success) {
            throw new Error(generateResult.error || 'Generation failed');
          }
          
          lastError = null;
          break;
          
        } catch (attemptError) {
          lastError = attemptError instanceof Error ? attemptError : new Error('Unknown error');
          console.error(`Attempt ${attempt + 1} failed for topic "${topic.name}":`, lastError.message);

          // Short-circuit OOM: retrying an out-of-memory crash with the same
          // payload OOMs again every time. Mark the topic failed and move on.
          const msg = lastError.message || '';
          const isOOM = msg.includes('WORKER_RESOURCE_LIMIT')
            || msg.includes('546')
            || msg.includes('not having enough compute resources')
            || msg.includes('Memory limit exceeded');
          if (isOOM) {
            console.log(`OOM detected for topic "${topic.name}" — not retrying, marking failed.`);
            break;
          }

          // Recompute cap with the new error, so a rate-limit failure can extend the budget.
          const newCap = isRateLimitError(lastError.message) ? RATE_LIMIT_MAX_RETRIES : (template.type === 'joke' ? 1 : MAX_RETRIES);
          if (attempt >= newCap) {
            console.log(`All ${newCap + 1} attempts failed for topic "${topic.name}"`);
          }
          attempt++;
        }
      }
      
      if (lastError) {
        throw lastError;
      }
      
      // One automatic re-run when the grounding gate says the article was not
      // backed by sources: try again with the deeper research path before the
      // topic is recorded as unverifiable.
      if (generateResult?.rejected
        && String(generateResult.rejectCode || '') === 'unverifiable_subject'
        && !(extraBody as any).deepResearch) {
        console.log(`Grounding rejection for "${topic.name}" — re-running once with deep research`);
        const retry = await processSingleTopic(topicIndex, topic, { ...extraBody, deepResearch: true });
        if (retry.success && retry.result) return retry;
      }

      return { success: true, result: generateResult };
      
    } catch (error) {
      console.error(`Error generating topic "${topic.name}":`, error);
      return { 
        success: false, 
        error: error instanceof Error ? error.message : 'Unknown error' 
      };
    }
  }
  
  // Helper function to save and optionally publish a post
  async function saveAndPublishPost(
    topicIndex: number, 
    topic: TopicItem, 
    generateResult: any
  ): Promise<{ success: boolean; completedPost?: any; failedPost?: any }> {
    try {
      // Quality gate: generate-post decided this article is not good enough to
      // publish (thin research, hedge-filled text). Record it and move on.
      if (generateResult?.rejected) {
        const reason = String(generateResult.rejectReason || 'Failed quality check');
        console.log(`Quality gate rejection for "${topic.name}": ${reason}`);
        return {
          success: true,
          completedPost: {
            topic: topic.name,
            published: false,
            skipped: true,
            rejected: true,
            outcome: String(generateResult.rejectCode || 'low_quality_output'),
            isFictional: !!generateResult.isFictional,
            researchScore: generateResult.researchScore ?? null,
            researchMissing: Array.isArray(generateResult.researchMissing) ? generateResult.researchMissing.join(', ') : '',
            reason,
          },
        };
      }

      // Duplicate check disabled - always publish regardless of existing posts

      
      const usage = generateResult?.usage || {};
      const promptTokens = Number(usage.prompt_tokens) || 0;
      const completionTokens = Number(usage.completion_tokens) || 0;
      const cachedPromptTokens = Number(usage.cached_prompt_tokens) || 0;
      const callCount = Number(usage.calls) || 0;
      const searloCalls = Number(generateResult?.searloCalls) || 0;
      const byLabel = (usage.by_label && typeof usage.by_label === 'object') ? usage.by_label : null;
      // Per-model call counts (writer model + facts model + any Large retries), stored
      // under `_models` so the posts list can show exactly which models ran.
      const modelCounts = (usage.models && typeof usage.models === 'object') ? usage.models : null;
      const usagePayload = (byLabel || modelCounts) ? { ...(byLabel || {}), _models: modelCounts } : null;
      if (modelCounts) {
        console.log(`Models used for "${generateResult.title}": ${Object.entries(modelCounts).map(([m, n]) => `${m}x${n}`).join(' ')}`);
      }
      const nc = generateResult?.nameCorrection;
      if (nc?.from && nc?.to) {
        console.log(`Name correction applied: "${nc.from}" → "${nc.to}"`);
      } else if ((generateResult.title || '').toLowerCase() !== (topic.name || '').toLowerCase()) {
        console.log(`Title differs from topic without a name correction: topic="${topic.name}" title="${generateResult.title}"`);
      } else {
        console.log(`Name check: no correction for "${topic.name}" (published as typed)`);
      }

      // Corrected-name duplicate check: if the name fix renamed the subject
      // ("Charli Kirk" -> "Charlie Kirk"), the article it is ABOUT may already
      // exist on the site even though the typed topic's slug was unique.
      if (nc?.from && nc?.to && job.site_id && !job.skip_duplicate_check) {
        const helpers = getDupCheckHelpers();
        if (helpers) {
          const correctedVariants = helpers.slugVariants(nc.to);
          let correctedMatch: { slug: string; wp_post_id: number | null; status: string | null } | null = null;
          for (let i = 0; i < correctedVariants.length && !correctedMatch; i += 200) {
            const chunk = correctedVariants.slice(i, i + 200);
            const { data: slugRows } = await supabase
              .from('wp_slug_cache')
              .select('slug, wp_post_id, status')
              .eq('site_id', job.site_id)
              .in('slug', chunk);
            const hit = (slugRows || []).find((r: any) => r?.slug);
            if (hit) correctedMatch = hit as any;
          }
          if (correctedMatch) {
            console.log(`Corrected name "${nc.to}" already exists as slug "${correctedMatch.slug}" — skipping duplicate`);
            return {
              success: true,
              completedPost: {
                topic: topic.name,
                corrected: nc.to,
                published: false,
                skipped: true,
                isDuplicate: true,
                matchedSlug: correctedMatch.slug,
                wpPostId: correctedMatch.wp_post_id,
                reason: `Corrected name "${nc.to}" already exists on the site (slug "${correctedMatch.slug}")`,
              },
            };
          }
        }
      }



      const insertPayload = {
        user_id: job.user_id,
        title: generateResult.title,
        content: stripAsterisks(generateResult.content),
        excerpt: stripAsterisks(generateResult.excerpt),
        keywords: [],
        status: job.auto_publish ? 'ready' : 'draft',
        ai_provider: job.ai_provider || 'mistral',
        ai_model: job.ai_model || 'mistral-large-2512',
        site_id: job.site_id,
        template_id: job.template_id.startsWith('default-') ? null : job.template_id,
        featured_image_url: generateResult.featuredImageUrl || null,
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        cached_prompt_tokens: cachedPromptTokens,
        searlo_calls: searloCalls,
        token_usage: usagePayload,
        image_diag: generateResult.featuredImageDiag || null,
        bio_diag: generateResult.bioDiag || null,

      };
      const cachePct = promptTokens > 0 ? Math.round((cachedPromptTokens / promptTokens) * 100) : 0;
      console.log(`Searlo credits for "${generateResult.title}": ${searloCalls} | prompt=${promptTokens} cached=${cachedPromptTokens} (${cachePct}%)`);
      if (byLabel) {
        const breakdown = Object.entries(byLabel as Record<string, any>)
          .sort((a, b) => (Number(b[1]?.prompt_tokens) || 0) - (Number(a[1]?.prompt_tokens) || 0))
          .map(([k, v]) => `${k}: in=${v?.prompt_tokens || 0} cached=${v?.cached_prompt_tokens || 0} out=${v?.completion_tokens || 0} calls=${v?.calls || 0}`)
          .join(' | ');
        console.log(`Token breakdown for "${generateResult.title}": ${breakdown}`);
      }

      const fmtErr = (e: any) => {
        if (!e) return '';
        const parts = [e.message, e.code, e.details, e.hint].filter(Boolean);
        if (parts.length) return parts.join(' | ');
        try { return JSON.stringify(e); } catch { return String(e); }
      };

      const tryRecoverPhantom = async () => {
        const { data: found } = await supabase
          .from('posts')
          .select('*')
          .eq('user_id', job.user_id)
          .eq('title', generateResult.title)
          .gte('created_at', new Date(Date.now() - 2 * 60 * 1000).toISOString())
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        return found || null;
      };

      let { data: savedPost, error: saveError } = await supabase
        .from('posts')
        .insert(insertPayload)
        .select()
        .maybeSingle();

      if (saveError || !savedPost) {
        const isPhantom = !saveError?.message;
        if (isPhantom) {
          // Response failed mid-flight; the row may have actually committed.
          const recovered = await tryRecoverPhantom();
          if (recovered) {
            console.warn(`Phantom save error recovered for "${generateResult.title}" (id=${recovered.id})`);
            savedPost = recovered;
            saveError = null;
          } else {
            // Retry insert once after a short delay.
            await new Promise((r) => setTimeout(r, 500));
            const retry = await supabase.from('posts').insert(insertPayload).select().maybeSingle();
            savedPost = retry.data;
            saveError = retry.error;
            if (!savedPost && !saveError) {
              const recovered2 = await tryRecoverPhantom();
              if (recovered2) { savedPost = recovered2; saveError = null; }
            }
          }
        }
      }

      if (saveError || !savedPost) {
        console.error(`Insert failed for "${generateResult.title}":`, saveError);
        throw new Error(`Failed to save post: ${fmtErr(saveError) || 'no row returned'}`);
      }

      // Usage is an idempotent product/post appearance, including saved drafts.
      const creatorIds = Array.isArray(generateResult.creatorProductIds)
        ? [...new Set(generateResult.creatorProductIds.filter((id: unknown) => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)))] : [];
      if (creatorIds.length) {
        const { error: usageError } = await supabase.from('creator_product_uses').upsert(
          creatorIds.map((productId) => ({ product_id: productId, post_id: savedPost.id })),
          { onConflict: 'product_id,post_id', ignoreDuplicates: true },
        );
        if (usageError) console.warn('Campaign appearance tracking failed:', usageError.message);
      }

      // Accumulate per-job token usage (fire-and-forget; never block the post on metrics).
      if (promptTokens || completionTokens || callCount) {
        supabase.rpc('increment_bulk_job_tokens', {
          p_job_id: job.id,
          p_prompt_tokens: promptTokens,
          p_completion_tokens: completionTokens,
          p_calls: callCount,
        }).then(({ error }) => {
          if (error) console.warn('increment_bulk_job_tokens failed:', error.message);
        });
      }
      
      // If auto-publish is enabled, publish to WordPress directly
      if (job.auto_publish && siteInfo && savedPost) {
        try {
          const scheduleIntervalHours = Number(job.schedule_interval_hours) || 0;
          const scheduleIntervalMinutes = Number((job as any).schedule_interval_minutes) || 0;
          const intervalMs = scheduleIntervalMinutes > 0
            ? scheduleIntervalMinutes * 60 * 1000
            : scheduleIntervalHours * 60 * 60 * 1000;
          const rawStartAt = (job as any).schedule_start_at;
          const startAtMs = rawStartAt ? new Date(rawStartAt).getTime() : NaN;
          const hasStartAt = Number.isFinite(startAtMs);
          // A explicit start date always schedules the first post too.
          const scheduleFirstImmediate = hasStartAt ? false : (job.schedule_first_immediate ?? true);

          const isFirstPost = topicIndex === 0;
          const shouldSchedule = intervalMs > 0 && (!isFirstPost || !scheduleFirstImmediate);

          let scheduledDate: Date | null = null;
          let wpPostStatus = 'publish';
          const isSkipTopic = !!(topic as any).is_skip;

          if (isSkipTopic || (job as any).publish_private) {
            wpPostStatus = 'private';
            console.log(`Skip topic "${topic.name}" — publishing as PRIVATE on WordPress.`);
          } else if (shouldSchedule) {
            const baseMs = hasStartAt ? startAtMs : Date.now();
            const offsetMs = (hasStartAt || !isFirstPost) ? topicIndex * intervalMs : 0;
            const candidate = new Date(baseMs + offsetMs);
            if (candidate.getTime() <= Date.now() + 60_000) {
              // Computed slot already passed — publish now instead of scheduling in the past.
              console.log(`Computed schedule ${candidate.toISOString()} is in the past — publishing immediately.`);
            } else {
              scheduledDate = candidate;
              wpPostStatus = 'future';
              console.log(`Scheduling post for: ${scheduledDate.toISOString()} (${Math.round((scheduledDate.getTime() - Date.now()) / 60000)} minutes from now)`);
            }
          } else {
            console.log(`Publishing post immediately to WordPress: ${siteInfo.site_url}`);
          }

          
          let wpUrl = siteInfo.site_url.trim();
          if (!wpUrl.startsWith('http://') && !wpUrl.startsWith('https://')) {
            wpUrl = 'https://' + wpUrl;
          }
          if (!wpUrl.endsWith('/')) wpUrl += '/';
          const wpApiUrl = `${wpUrl}wp-json/wp/v2/posts`;
          
          const credentials = btoa(`${siteInfo.username}:${siteInfo.application_password}`);
          
          // Tags removed to save time and API credits - posts will be published without tags
          
          // Hot-link the featured image search result directly into the WP post
          // content. No Cloud upload, no AI image generation — the URL returned
          // by generate-post (Google/Bing/DDG search) is embedded as-is.
          const featuredUrl: string | null = generateResult.featuredImageUrl || null;
          let bulkImageError: string | null = null;
          if (!featuredUrl) {
            bulkImageError = 'published without image: image search returned no result';
            console.warn(`[${savedPost.title}] ${bulkImageError}`);
          }

          // Inject featured-image block at top of content (idempotent — strip any
          // pre-existing top image/block first so we cannot publish two featured images).
          let wpContent = stripAsterisks(savedPost.content || '');
          wpContent = wpContent.replace(FEATURED_LEAD_STRIP_RE, '');
          if (featuredUrl) {
            wpContent = `${await buildFeaturedImageBlock(featuredUrl, savedPost.title || '')}\n${wpContent}`;
          }


          const wpPostData: any = {
            title: savedPost.title,
            content: wpContent,
            excerpt: stripAsterisks(savedPost.excerpt || ''),
            status: wpPostStatus,
            featured_media: 0,
          };
          
          if (editorIds.length > 0) {
            const editorIndex = topicIndex % editorIds.length;
            wpPostData.author = editorIds[editorIndex];
            console.log(`Assigning post to editor ID ${editorIds[editorIndex]} (editor ${editorIndex + 1} of ${editorIds.length})`);
          }
          
          if (scheduledDate && wpPostStatus === 'future') {
            wpPostData.date_gmt = scheduledDate.toISOString().replace(/\.\d{3}Z$/, '');
          }
          else {
            const orderedDate = orderedPublishDate((job as any).created_at, topicIndex);
            if (orderedDate) wpPostData.date_gmt = orderedDate;
          }
          
          console.log(`Sending to WordPress API: ${wpApiUrl}`);

          // Compute the slug WordPress will assign so we can detect collisions BEFORE posting
          // (prevents the "-2" auto-suffix when an existing post has the same slug).
          let expectedSlug = savedPost.title
            .toLowerCase()
            .replace(/['\u2019\u2018\u02BC]/g, '')
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/(^-|-$)/g, '');

          if (!job.skip_duplicate_check && !/net\s*worth|biograph|celebrit/i.test(siteInfo?.niche || '')) {
            expectedSlug = preferredTopicSlug(expectedSlug);
            wpPostData.slug = expectedSlug;
          }

          // Pre-publish slug guard: check if a post with this slug already exists on WP.
          // Bypassed when job.skip_duplicate_check = true (user explicitly opted out of dup checks).
          if (!job.skip_duplicate_check) {
          try {
            const guardUrl = `${wpUrl}wp-json/wp/v2/posts?slug=${encodeURIComponent(/net\s*worth|biograph|celebrit/i.test(siteInfo?.niche || '') ? expectedSlug : pluralTopicVariants(expectedSlug).join(','))}&status=publish,future,draft,pending,private&_fields=id,slug,status&per_page=100`;
            const guardResp = await fetch(guardUrl, {
              headers: { 'Authorization': `Basic ${credentials}` }
            });
            if (guardResp.ok) {
              const existing = await guardResp.json();
              if (Array.isArray(existing) && existing.length > 0) {
                const existingPost = existing.find((p: any) => p.slug === preferredTopicSlug(expectedSlug)) || existing[0];
                if (siteInfo && renameTarget(existingPost.slug, expectedSlug) && !/net\s*worth|biograph|celebrit/i.test(siteInfo.niche || '')) {
                  try { await correctTopicUrl(supabase, { ...siteInfo, id: job.site_id }, existingPost.slug, expectedSlug, 'bulk'); }
                  // The topic is a confirmed duplicate either way; a failed rename must not stop the run.
                  catch (error) { console.warn(`URL correction failed for "${existingPost.slug}":`, error instanceof Error ? error.message : String(error)); }
                }
                console.log(`Pre-publish dup guard tripped: slug="${expectedSlug}" already exists on WP (id=${existingPost.id}, status=${existingPost.status}) — skipping publish for "${topic.name}"`);
                await supabase
                  .from('posts')
                  .update({ status: 'error', error: `Skipped: WordPress slug "${expectedSlug}" already exists (id ${existingPost.id})` })
                  .eq('id', savedPost.id);
                // Topics-tab cleanup: post confirmed already on WordPress
                await deleteTopicByName(topic.name);
                return {
                  success: true,
                  completedPost: {
                    topic: topic.name,
                    postId: savedPost.id,
                    published: false,
                    skipped: true,
                    reason: `WordPress slug "${expectedSlug}" already exists (${existingPost.status || 'unknown'})`,
                    matchedSlug: expectedSlug,
                    existingWordpressPostId: existingPost.id,
                    nameCorrection: (generateResult as any)?.nameCorrection || null,
                  },
                };
              }
            } else if (isWpAccessBlocked(guardResp.status)) {
              throw Object.assign(new Error(wpBlockedMessage(guardResp.status)), { wpBlocked: true });
            } else {
              console.warn(`Pre-publish slug guard lookup failed (${guardResp.status}) — proceeding with POST`);
            }
          } catch (guardErr) {
            if ((guardErr as any)?.wpBlocked) throw guardErr;
            console.warn('Pre-publish slug guard error — proceeding with POST:', guardErr);
          }
          } else {
            console.log(`skip_duplicate_check=true — bypassing pre-publish slug guard for "${topic.name}"`);
          }

          // Retry logic for WordPress publishing (up to 2 retries with 3s delay)
          // Each retry first checks if the previous attempt actually succeeded server-side
          // (WP saved the post but the response was lost), to avoid creating "-2" duplicates.
          const WP_MAX_RETRIES = 2;
          let wpResponse: Response | null = null;
          let wpResponseText = '';
          let wpLastError: Error | null = null;
          let idempotentSuccess: { id: number; link?: string } | null = null;

          for (let wpAttempt = 0; wpAttempt <= WP_MAX_RETRIES; wpAttempt++) {
            try {
              if (wpAttempt > 0) {
                console.log(`WordPress publish retry ${wpAttempt}/${WP_MAX_RETRIES} for "${savedPost.title}"...`);
                await new Promise(r => setTimeout(r, 3000));

                // Idempotency check — did the prior attempt actually create the post?
                try {
                  const checkUrl = `${wpUrl}wp-json/wp/v2/posts?slug=${encodeURIComponent(expectedSlug)}&status=publish,future,draft,pending,private&_fields=id,slug,status,link&per_page=5`;
                  const checkResp = await fetch(checkUrl, {
                    headers: { 'Authorization': `Basic ${credentials}` }
                  });
                  if (isWpAccessBlocked(checkResp.status)) {
                    throw Object.assign(new Error(wpBlockedMessage(checkResp.status)), { wpBlocked: true });
                  }
                  if (checkResp.ok) {
                    const found = await checkResp.json();
                    if (Array.isArray(found) && found.length > 0) {
                      idempotentSuccess = { id: found[0].id, link: found[0].link };
                      console.log(`WP retry: prior attempt actually succeeded (id=${found[0].id}, status=${found[0].status}), skipping retry`);
                      break;
                    }
                  }
                } catch (checkErr) {
                  if ((checkErr as any)?.wpBlocked) throw checkErr;
                  console.warn('WP retry idempotency check failed, will retry POST:', checkErr);
                }
              }

              wpResponse = await fetch(wpApiUrl, {
                method: 'POST',
                headers: {
                  'Authorization': `Basic ${credentials}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify(wpPostData),
              });

              wpResponseText = await wpResponse.text();
              console.log(`WordPress response status: ${wpResponse.status}`);
              wpLastError = null;
              break;
            } catch (wpFetchError) {
              if ((wpFetchError as any)?.wpBlocked) throw wpFetchError;
              wpLastError = wpFetchError instanceof Error ? wpFetchError : new Error('WP fetch failed');
              console.error(`WordPress publish attempt ${wpAttempt + 1} failed:`, wpLastError.message);
            }
          }
          
          // If the idempotency check confirmed the prior attempt landed, treat as success.
          if (idempotentSuccess) {
            const postStatus = wpPostStatus === 'future' ? 'scheduled' : 'published';
            const updateData: any = {
              status: postStatus,
              wordpress_post_id: idempotentSuccess.id,
            };
            if (wpPostStatus === 'future' && scheduledDate) {
              updateData.scheduled_time = scheduledDate.toISOString();
            } else {
              updateData.published_at = new Date().toISOString();
            }
            await supabase.from('posts').update(updateData).eq('id', savedPost.id);
            // Topics-tab cleanup: prior WP attempt confirmed landed
            await deleteTopicByName(topic.name);
            return {
              success: true,
              completedPost: {
                topic: topic.name,
                postId: savedPost.id,
                wordpressPostId: idempotentSuccess.id,
                published: wpPostStatus === 'publish',
                scheduled: wpPostStatus === 'future',
                scheduledFor: scheduledDate?.toISOString(),
                recoveredViaIdempotencyCheck: true,
              },
            };
          }

          if (wpLastError || !wpResponse) {
            throw wpLastError || new Error('WordPress publish failed after retries');
          }
          
          if (wpResponse.ok) {
            // Detect HTML responses (WAF/security plugin/caching layer returning HTML instead of JSON)
            if (wpResponseText.trimStart().startsWith('<')) {
              console.error('WordPress returned HTML instead of JSON — likely a WAF, security plugin, or caching layer is intercepting REST API requests');
              const htmlErr = 'WordPress returned HTML instead of JSON — check security plugins or WAF settings';
              await supabase
                .from('posts')
                .update({ status: 'error', error: htmlErr })
                .eq('id', savedPost.id);

              return {
                success: false,
                failedPost: {
                  topic: topic.name,
                  postId: savedPost.id,
                  error: htmlErr,
                },
              };
            }
            const wpResult = JSON.parse(wpResponseText);
            console.log(`WordPress post created with ID: ${wpResult.id}, status: ${wpPostStatus}`);

            // ===== Post-publish image verification + retry with alternates =====
            // Some image hosts block hotlinking. The first <img> tag is in the WP
            // content but won't render in browsers. We fetch the live WP URL,
            // check whether the chosen image is actually usable, and rewrite the
            // post with the next ranked alternate if not. Up to 4 tries total.
            let finalImageUrl: string | null = featuredUrl;
            let finalImageError: string | null = bulkImageError;
            if (featuredUrl && wpResult.link && wpPostStatus === 'publish') {
              try {
                const alternates: string[] = Array.isArray(generateResult.featuredImageAlternates)
                  ? generateResult.featuredImageAlternates.filter((u: string) => !!u && u !== featuredUrl)
                  : [];
                const candidates: string[] = [featuredUrl, ...alternates].slice(0, 4);
                console.log(`[${savedPost.title}] image verify: ${candidates.length} candidate(s) to try`);

                // Verify the exact proxied URL visitors load. Do NOT require the
                // original source URL to load directly: many valid image hosts block
                // hotlink/direct requests, which is exactly why we publish through
                // images.weserv.nl. Requiring both caused good images to be stripped.
                const verifyImage = async (imgUrl: string): Promise<{ ok: boolean; reason: string }> => {
                  const proxiedUrl = toProxiedImageUrl(imgUrl);
                  const fetchOne = async (url: string, label: string): Promise<{ ok: boolean; reason: string }> => {
                    try {
                      const ctl = new AbortController();
                      const t = setTimeout(() => ctl.abort(), 6000);
                      const r = await fetch(url, {
                        method: 'GET',
                        signal: ctl.signal,
                        headers: {
                          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
                          'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
                          'Referer': wpUrl,
                          'Sec-Fetch-Dest': 'image',
                          'Sec-Fetch-Mode': 'no-cors',
                          'Sec-Fetch-Site': 'cross-site',
                        },
                        redirect: 'follow',
                      });
                      clearTimeout(t);
                      if (!r.ok) return { ok: false, reason: `${label} http ${r.status}` };
                      const ct = (r.headers.get('content-type') || '').toLowerCase();
                      if (!ct.startsWith('image/')) return { ok: false, reason: `${label} content-type ${ct || 'unknown'}` };
                      const cl = parseInt(r.headers.get('content-length') || '0', 10);
                      if (cl && cl < 1024) return { ok: false, reason: `${label} too small ${cl}b` };
                      const buf = await r.arrayBuffer();
                      if (!buf || buf.byteLength < 1024) return { ok: false, reason: `${label} body too small ${buf?.byteLength || 0}b` };
                      return { ok: true, reason: `${label} ok ${buf.byteLength}b` };
                    } catch (e) {
                      return { ok: false, reason: `${label} ${(e as Error)?.message || 'fetch error'}` };
                    }
                  };
                  // weserv first — that's what visitors load. If it fails, candidate is unusable.
                  const proxyRes = await fetchOne(proxiedUrl, 'weserv');
                  if (!proxyRes.ok) return proxyRes;
                  return { ok: true, reason: proxyRes.reason };
                };

                // Patch the WordPress post content with a different image URL.
                const patchWordPressImage = async (newImgUrl: string): Promise<boolean> => {
                  try {
                    let body = (wpContent || '').replace(FEATURED_LEAD_STRIP_RE, '');
                    if (newImgUrl) body = `${await buildFeaturedImageBlock(newImgUrl, savedPost.title || '')}\n${body}`;
                    const patchResp = await fetch(`${wpApiUrl}/${wpResult.id}`, {
                      method: 'POST',
                      headers: { 'Authorization': `Basic ${credentials}`, 'Content-Type': 'application/json' },
                      body: JSON.stringify({ content: body }),
                    });
                    return patchResp.ok;
                  } catch (e) {
                    console.warn(`[${savedPost.title}] WP patch failed:`, (e as Error)?.message || e);
                    return false;
                  }
                };

                let chosen: string | null = null;
                for (let i = 0; i < candidates.length; i++) {
                  const cand = candidates[i];
                  const v = await verifyImage(cand);
                  console.log(`[${savedPost.title}] image candidate ${i + 1}/${candidates.length}: ${v.ok ? 'OK' : 'FAIL'} (${v.reason}) ${cand.substring(0, 100)}`);
                  if (v.ok) { chosen = cand; break; }
                }
                if (!chosen) {
                  console.warn(`[${savedPost.title}] image verify: all ${candidates.length} candidates failed`);
                  finalImageError = `published without image: all ${candidates.length} hotlink candidates failed`;
                  finalImageUrl = null;
                  // Strip the broken image from the live WP post.
                  await patchWordPressImage('').catch(() => {});
                  // Re-patch with empty img removed:
                  try {
                    const stripped = (wpContent || '').replace(/^\s*<img\b[^>]*>\s*/i, '');
                    await fetch(`${wpApiUrl}/${wpResult.id}`, {
                      method: 'POST',
                      headers: { 'Authorization': `Basic ${credentials}`, 'Content-Type': 'application/json' },
                      body: JSON.stringify({ content: stripped }),
                    });
                  } catch (_) { /* ignore */ }
                } else if (chosen !== featuredUrl) {
                  const ok = await patchWordPressImage(chosen);
                  console.log(`[${savedPost.title}] swapped to alternate image (patch ${ok ? 'ok' : 'failed'}): ${chosen.substring(0, 100)}`);
                  finalImageUrl = ok ? chosen : featuredUrl;
                }
              } catch (verifyErr) {
                console.warn(`[${savedPost.title}] image verify error:`, (verifyErr as Error)?.message || verifyErr);
              }
            }

            const postStatus = wpPostStatus === 'future' ? 'scheduled' : 'published';
            const updateData: any = {
              status: postStatus,
              wordpress_post_id: wpResult.id,
              featured_image_url: finalImageUrl,
              error: finalImageUrl ? null : (finalImageError || 'published without image'),
            };

            if (wpPostStatus === 'future' && scheduledDate) {
              updateData.scheduled_time = scheduledDate.toISOString();
            } else {
              updateData.published_at = new Date().toISOString();
            }

            await supabase
              .from('posts')
              .update(updateData)
              .eq('id', savedPost.id);
            
            // Topics-tab cleanup: post successfully published/scheduled on WordPress
            await deleteTopicByName(topic.name);

            // Keep local wp_slug_cache fresh so the next bulk run can dup-check instantly
            supabase.from('wp_slug_cache').upsert({
              site_id: job.site_id,
              slug: expectedSlug,
              wp_post_id: wpResult.id,
              status: wpPostStatus,
              synced_at: new Date().toISOString(),
            }, { onConflict: 'site_id,slug' }).then(() => {}, () => {});


            return {
              success: true,
              completedPost: {
                topic: topic.name,
                postId: savedPost.id,
                wordpressPostId: wpResult.id,
                published: wpPostStatus === 'publish',
                scheduled: wpPostStatus === 'future',
                scheduledFor: scheduledDate?.toISOString(),
              }
            };
          } else {
            console.error(`WordPress API error: ${wpResponseText}`);
            const bodySnippet = (wpResponseText || '').replace(/\s+/g, ' ').slice(0, 240);
            const wpErr = `WordPress error: ${wpResponse.status}${bodySnippet ? ` - ${bodySnippet}` : ''}`;
            await supabase
              .from('posts')
              .update({ status: 'error', error: wpErr })
              .eq('id', savedPost.id);

            return {
              success: false,
              failedPost: {
                topic: topic.name,
                postId: savedPost.id,
                error: wpErr,
              },
            };
          }
        } catch (publishError) {
          console.error('Publish error:', publishError);
          const pubErr = publishError instanceof Error ? publishError.message : 'Publish failed';
          await supabase
            .from('posts')
            .update({ status: 'error', error: pubErr })
            .eq('id', savedPost.id);

          return {
            success: false,
            failedPost: {
              topic: topic.name,
              postId: savedPost.id,
              error: pubErr,
            },
          };
        }
      } else {
        return {
          success: true,
          completedPost: {
            topic: topic.name,
            postId: savedPost.id,
            published: false,
          }
        };
      }
    } catch (error) {
      console.error(`Error saving post for topic "${topic.name}":`, error);
      return {
        success: false,
        failedPost: {
          topic: topic.name,
          error: error instanceof Error ? error.message : 'Unknown error',
        }
      };
    }
  }
  
  // Helper: duplicate check utilities (shared across iterations)
  const getDupCheckHelpers = () => {
    if (!siteInfo) return null;
    let wpUrl = siteInfo.site_url.trim();
    if (!wpUrl.startsWith('http://') && !wpUrl.startsWith('https://')) {
      wpUrl = 'https://' + wpUrl;
    }
    if (!wpUrl.endsWith('/')) wpUrl += '/';
    const wpCredentials = btoa(`${siteInfo.username}:${siteInfo.application_password}`);

    const decodeHtmlEntities = (str: string): string => {
      return str
        .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(parseInt(code)))
        .replace(/&#x([0-9a-fA-F]+);/g, (_m, code) => String.fromCharCode(parseInt(code, 16)))
        .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&ndash;/g, '-')
        .replace(/&mdash;/g, '—').replace(/&lsquo;/g, "'").replace(/&rsquo;/g, "'")
        .replace(/&ldquo;/g, '"').replace(/&rdquo;/g, '"').replace(/&hellip;/g, '…')
        .replace(/&nbsp;/g, ' ');
    };
    const stripHtmlTags = (str: string): string => str.replace(/<[^>]*>/g, '');
    const normalize = (str: string): string => {
      return decodeHtmlEntities(stripHtmlTags(str))
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    };
    const slugify = (str: string): string => {
      // Match WordPress's sanitize_title behavior: strip apostrophes/curly quotes
      // BEFORE dashing the rest, otherwise "won't" -> "won-t" (ours) vs "wont" (WP)
      // causes slug-lookup misses and duplicate WP posts.
      // Fold accents to ASCII the way WordPress does (á -> a, ë -> e, ñ -> n),
      // otherwise "Janelle Monáe" slugs to "janelle-mon" and collides with an
      // unrelated post.
      return str
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/['\u2019\u2018\u02BC]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');
    };

    // Words that describe the ARTICLE, not the person. "Charlie Kirk Biography
    // Net Worth", "CharlieKirk Net Worth" and "Charli Kirk Net Worth" are all the
    // same subject, so the duplicate check must see through this noise.
    const FILLER = new Set([
      'net', 'worth', 'networth', 'biography', 'bio', 'birthday', 'age', 'height',
      'weight', 'wiki', 'wikipedia', 'career', 'salary', 'income', 'earnings',
      'wealth', 'fortune', 'comedian', 'actor', 'actress', 'singer', 'rapper',
      'author', 'model', 'football', 'basketball', 'the', 'a', 'an', 'of', 'and',
      'is', 'his', 'her', 'in', 'us', 'usa', 'uk', 'jr', 'sr', 'now', 'today',
      'girlfriend', 'boyfriend', 'dating', 'married', 'wife', 'husband', 'death',
      'died', 'cause', 'house', 'cars', 'lifestyle', 'instagram', 'twitter',
      'how', 'much', 'what', 'when', 'where', 'why', 'who',
    ]);

    // Person tokens only, filler removed, repeated words collapsed anywhere in
    // the name (same rule the site-wide name audit groups by), so
    // "Chris Rock Chris" and "Eva Longoria Longoria" reduce to the real name.
    const personTokens = (name: string): string[] => {
      const raw = slugify(name).split('-').filter(Boolean);
      const out: string[] = [];
      const seen = new Set<string>();
      for (const t of raw) {
        if (FILLER.has(t) || seen.has(t)) continue;
        seen.add(t);
        out.push(t);
      }
      return out.length ? out : raw;
    };


    // Near-miss spellings of a single token that mean the same person in practice:
    // a dropped or doubled trailing letter, y/ie swaps, and a missing inner letter.
    const tokenVariants = (t: string): string[] => {
      const v = new Set<string>([t]);
      if (t.length > 3) {
        v.add(t.slice(0, -1));                    // charlie -> charli
        for (const c of ['e', 'a', 'y', 'i', 's']) v.add(t + c); // charli -> charlie
        if (t.endsWith('y')) v.add(t.slice(0, -1) + 'ie');
        if (t.endsWith('ie')) v.add(t.slice(0, -2) + 'y');
      }
      return [...v];
    };

    // Bounded set of slugs that would all be "the same article" for this topic.
    const personSlugVariants = (name: string): string[] => {
      const tokens = personTokens(name);
      const out = new Set<string>([slugify(name)]);
      if (!tokens.length) return [...out];
      const base = tokens.join('-');
      out.add(base);
      out.add(`${base}-net-worth`);
      // Vary one token at a time, so the variant count stays linear.
      for (let i = 0; i < tokens.length; i++) {
        for (const alt of tokenVariants(tokens[i])) {
          if (alt === tokens[i]) continue;
          const swapped = tokens.map((t, j) => (j === i ? alt : t)).join('-');
          out.add(swapped);
          out.add(`${swapped}-net-worth`);
        }
      }
      // Also match the same tokens in the other order (First Last / Last First).
      if (tokens.length === 2) {
        const rev = `${tokens[1]}-${tokens[0]}`;
        out.add(rev);
        out.add(`${rev}-net-worth`);
      }
      return [...out];
    };

    const slugVariants = (name: string) => nicheDuplicateVariants(name, siteInfo?.niche, slugify, personSlugVariants);
    return { wpUrl, wpCredentials, normalize, slugify, personTokens, slugVariants };
  };


  // ===== Mistral batch mode =====
  // Phase A: run the paid research/bio/image work live per topic (generate-post
  // mode 'prepare') and store the three writer prompts.
  // Phase B: upload one .jsonl + create one Mistral batch job (50% pricing).
  // Phase C: poll; if the poll budget runs out, persist and self-continue.
  // Phase D: feed the returned texts back into generate-post mode 'assemble'
  //          and publish through the normal save/publish path.
  // The 3-best-products listicle needs live Amazon lookups, so DeepInfra runs it live
  // with the Mistral/Llama split inside generate-post instead of the batch path.
  // Listicle 2027 Economy is the exception: Amazon runs live in a prepare step, then writing is batched.
  const l27Batch = isL27BatchJob(job.ai_provider, (template as any)?.type, job.ai_model);
  // Only Recipe and Listicle 2027 Economy have a DeepInfra batch format; Info List, Article,
  // Joke and the other listicles write live on DeepInfra inside generate-post.
  const isDI = deepinfraRoute(job.ai_provider, (template as any)?.type, l27Batch) === 'batch';
  const liveRecipe = isLiveRecipeJob(jobId, job.ai_provider, template.type);
  const reservedPaidTopics = new Set<string>();
  const nextLiveIndex = () => firstLiveTopicIndex(topics, completedPosts, failedPosts, reservedPaidTopics);
  const useBatch = (isDI && !liveRecipe) || ((job as any).use_batch === true && (job.ai_provider || 'mistral') === 'mistral');
  const diModel = resolveDeepinfraWriterModel(job.ai_model);
  // Llama keeps its prose split; the default Mistral model writes combined output.
  const diHybrid = isDI && usesHybridRecipe(diModel, String((template as any)?.type || ''));
  const batchModel = isDI ? diModel : (job.ai_model || 'mistral-large-2512');

  type BatchWindowResult =
    | { kind: 'results'; results: Array<{ topic: TopicItem; topicIndex: number; success: boolean; completedPost?: any; failedPost?: any }> }
    | { kind: 'continue' };

  async function setBatchPhase(phase: string | null) {
    try {
      await fencedJobUpdate({ batch_phase: phase });
    } catch (e) {
      console.warn('setBatchPhase failed:', e);
    }
  }

  async function runBatchWindow(genBatch: TopicItem[], baseIndex: number, indexFor: (t: TopicItem, i: number) => number, depth = 0, carryOnly = false, drainRow?: any): Promise<BatchWindowResult> {
    let names = genBatch.map((t) => t.name);
    const carryInfo = new Map<string, { index: number; count: number }>();
    let leftoverTopics: TopicItem[] = [];

    // --- find a resumable batch row for this window (always scoped to this job) ---
    let batchRow: any = drainRow || null;
    const openRows = drainRow ? [] : await loadAllBatchRows<any>((from, to) => supabase
      .from('mistral_batch_jobs')
      .select('*')
      .eq('bulk_job_id', jobId)
      .not('status', 'in', '("assembled","failed")')
      .order('created_at', { ascending: false })
      .order('id', { ascending: true }).range(from, to));
    if (Array.isArray(openRows) && openRows.length > 0) {
      let candidate = openRows[0];
      let decision: ReturnType<typeof decideBatchWindow> = { action: 'supersede' };
      // Recovery may leave multiple paid windows open. Find the matching one,
      // rather than discarding the newest merely because an older one overlaps.
      for (const row of isDI ? openRows : openRows.slice(0, 1)) {
        const candTopics = await loadAllBatchRows<any>((from, to) => supabase
          .from('mistral_batch_topics').select('topic_name')
          .eq('batch_job_id', row.id).eq('bulk_job_id', jobId)
          .order('topic_index', { ascending: true }).order('id', { ascending: true }).range(from, to));
        const match = decideBatchWindow(isDI, names, new Set(candTopics.map((r: any) => r.topic_name)));
        if (match.action === 'reuse') { candidate = row; decision = match; break; }
      }
      // A paid window with unpublished results is drained first, never discarded.
      if (isDI && decision.action === 'supersede') {
        for (const row of openRows) {
          const st = await loadAllBatchRows<any>((from, to) => supabase
            .from('mistral_batch_topics').select('status')
            .eq('batch_job_id', row.id).eq('bulk_job_id', jobId)
            .order('topic_index', { ascending: true }).order('id', { ascending: true }).range(from, to));
          if (!canCloseOpenWindow(st.map((r: any) => r.status))) {
            candidate = row;
            decision = { action: 'reuse', overlap: [], leftover: names };
            break;
          }
        }
      }
      if (decision.action === 'reuse') {
        batchRow = candidate;
        if (isDI && decision.leftover.length) {
          const left = new Set(decision.leftover);
          leftoverTopics = genBatch.filter((t) => left.has(t.name));
          names = decision.overlap;
        }
        console.log(`Batch: resuming batch job ${candidate.id} (status=${candidate.status}, leftover=${leftoverTopics.length})`);
      } else {
        if (isDI) {
          const { count } = await supabase
            .from('mistral_batch_jobs')
            .select('id', { count: 'exact', head: true })
            .eq('bulk_job_id', jobId)
            .eq('status', 'failed')
            .eq('error', PAID_SUPERSEDED);
          if (shouldPauseForWaste((count || 0) + (Number(candidate.returned_count) > 0 ? 1 : 0))) {
            const msg = 'Paused: a paid DeepInfra batch would be discarded and re-ordered. Stopped to protect your balance.';
            await fencedJobUpdate({ status: 'paused', error: msg, current_activity: msg });
            throw new Error(msg);
          }
        }
        console.log(`Batch: abandoning stale batch job ${candidate.id} (different window)`);
        await supabase.from('mistral_batch_jobs').update({ status: 'failed', error: isDI && Number(candidate.returned_count) > 0 ? PAID_SUPERSEDED : 'Superseded by a new window' }).eq('id', candidate.id).eq('bulk_job_id', jobId);
      }
    }

    if (!batchRow) {
      const { data: created, error: createErr } = await supabase
        .from('mistral_batch_jobs')
        .insert({
          user_id: job.user_id,
          bulk_job_id: jobId,
          window_start: baseIndex,
          status: 'preparing',
          model: batchModel,
          request_count: 0,
        })
        .select()
        .single();
      if (createErr || !created) throw new Error(`Could not create batch job row: ${createErr?.message || 'unknown'}`);
      batchRow = created;
      let toInsert: TopicItem[] = genBatch;
      if (isDI) {
        const seen = new Set<string>();
        const handled = new Set(completedPosts.map((c: any) => c?.topic).filter(Boolean));
        // Topics that failed temporarily (timeout/capacity) in an earlier batch go first.
        const carryRows = await loadAllBatchRows<any>((from, to) => supabase.from('mistral_batch_topics').select('id, topic_name, topic_keywords, topic_index, carry_count')
          .eq('bulk_job_id', jobId).eq('status', 'retry_next_batch').neq('batch_job_id', batchRow.id)
          .order('topic_index', { ascending: true }).order('id', { ascending: true }).range(from, to));
        for (const c of carryRows || []) carryInfo.set(c.topic_name, { index: c.topic_index, count: (Number(c.carry_count) || 0) + 1 });
        const carried: TopicItem[] = (carryRows || []).map((c: any) => ({ name: c.topic_name, keywords: c.topic_keywords || [] }));
        toInsert = orderNextBatch(carried, carryOnly ? genBatch : [...genBatch, ...topics.slice(baseIndex)], handled, DEEPINFRA_MAX_PER_BATCH);
        if (carryRows?.length) {
          const insertedNames = new Set(toInsert.map(t => t.name));
          const selectedCarry = liveRecipe ? carryRows.filter((c: any) => insertedNames.has(c.topic_name)) : carryRows;
          if (selectedCarry.length) {
            const { error } = await supabase.from('mistral_batch_topics').update({ status: 'carried' }).in('id', selectedCarry.map((c: any) => c.id));
            if (error) throw new Error(`Could not carry paid topics: ${error.message}`);
          }
          console.log(`Batch: carried ${selectedCarry.length} timed-out/capacity topic(s) into batch ${batchRow.id}`);
        }
      }
      for (let c = 0; c < toInsert.length; c += 200) await supabase.from('mistral_batch_topics').insert(
        toInsert.slice(c, c + 200).map((t, j) => { const i = c + j; return ({
          batch_job_id: batchRow.id,
          bulk_job_id: jobId,
          topic_index: carryInfo.get(t.name)?.index ?? indexFor(t, i),
          carry_count: carryInfo.get(t.name)?.count ?? 0,
          topic_name: t.name,
          topic_keywords: t.keywords || [],
          status: isDI && !l27Batch ? 'prepared' : 'preparing',
          ...(isDI && !l27Batch ? { prepared: { deepinfra: true, hybrid: diHybrid }, prompts: diHybrid ? [{ label: 'combined' }, { label: 'recipe' }] : [{ label: 'combined' }] } : {}),
        }); })
      );
    }

    const loadTopicRows = () => loadAllBatchRows<any>((from, to) => supabase
        .from('mistral_batch_topics')
        .select('*')
        .eq('batch_job_id', batchRow.id)
        .eq('bulk_job_id', jobId)
        .order('topic_index', { ascending: true }).order('id', { ascending: true })
        .range(from, to));

    // Lightweight loader: full rows carry large prepared/prompts JSONB and
    // loading thousands at once exceeded the worker memory limit.
    const LIGHT_COLS = 'id, status, topic_name, topic_keywords, topic_index, error';
    const loadTopicRowsCols = (cols: string, status?: string | string[]) => loadAllBatchRows<any>((from, to) => {
      let q = supabase.from('mistral_batch_topics').select(cols)
        .eq('batch_job_id', batchRow.id).eq('bulk_job_id', jobId);
      if (Array.isArray(status)) q = q.in('status', status);
      else if (status) q = q.eq('status', status);
      return q.order('topic_index', { ascending: true }).order('id', { ascending: true }).range(from, to);
    });

    // Heavy columns are fetched only for small id chunks; full-window loads exceeded worker memory.
    const rowsByIds = async (cols: string, ids: string[]): Promise<any[]> => {
      const out: any[] = [];
      for (let i = 0; i < ids.length; i += 50) {
        const { data, error } = await supabase.from('mistral_batch_topics').select(cols).in('id', ids.slice(i, i + 50)).eq('bulk_job_id', jobId);
        if (error) throw new Error(`Could not read batch topics: ${error.message}`);
        out.push(...(data || []));
      }
      return out;
    };

    // ---------- PHASE A: prepare ----------
    if (batchRow.status === 'preparing') {
      let rows = await loadTopicRowsCols(LIGHT_COLS);
      const pending = isDI && !l27Batch ? [] : rows.filter((r: any) => r.status === 'preparing');
      console.log(`Batch phase A: preparing ${pending.length}/${rows.length} topic(s)`);
      await setBatchPhase('preparing');
      for (let i = 0; i < pending.length; i += PARALLEL_BATCH_SIZE) {
        const slice = pending.slice(i, i + PARALLEL_BATCH_SIZE);
        await setActivity(`Batch mode — researching: ${slice.map((r: any) => r.topic_name).join(', ')}`);
        await Promise.all(
          slice.map((row: any, idx: number) =>
            new Promise<void>((resolve) => {
              setTimeout(async () => {
                const topic: TopicItem = { name: row.topic_name, keywords: row.topic_keywords || [] };
                const res = await processSingleTopic(row.topic_index, topic, { batchMode: 'prepare' });
                if (res.success && res.result?.prepared && Array.isArray(res.result?.prompts) && res.result.prompts.length > 0) {
                  await supabase
                    .from('mistral_batch_topics')
                    .update({
                      status: 'prepared',
                      prepared: res.result.prepared,
                      prompts: res.result.prompts,
                      prepare_searlo_calls: Number(res.result.searloCalls) || 0,
                      error: null,
                    })
                    .eq('id', row.id);
                } else {
                  await supabase
                    .from('mistral_batch_topics')
                    .update({ status: 'failed', error: (res.error || 'Prepare returned no prompts').slice(0, 500) })
                    .eq('id', row.id);
                }
                resolve();
              }, idx * INTER_TOPIC_DELAY);
            })
          )
        );
        if (Date.now() - startTime > MAX_EXECUTION_TIME) {
          console.log('Batch phase A: time budget reached, self-continuing');
          return { kind: 'continue' };
        }
      }

      rows = await loadTopicRowsCols(LIGHT_COLS);
      const preparedCount = rows.filter((r: any) => r.status === 'prepared').length;
      const prepared = preparedCount === 0 ? [] : await loadTopicRowsCols('id, topic_name, topic_index, prompts', 'prepared');
      if (prepared.length === 0) {
        await supabase.from('mistral_batch_jobs').update({ status: 'failed', error: 'No topics could be prepared' }).eq('id', batchRow.id);
        return {
          kind: 'results',
          results: rows.map((r: any) => ({
            topic: { name: r.topic_name, keywords: r.topic_keywords || [] } as TopicItem,
            topicIndex: r.topic_index,
            success: false,
            failedPost: { topic: r.topic_name, error: r.error || 'Batch prepare failed' },
          })),
        };
      }

      // ---------- PHASE B: upload + submit ----------
      await setBatchPhase('submitting');
      await setActivity(`Batch mode — submitting ${prepared.length} topic(s) to ${isDI ? 'DeepInfra' : 'Mistral'} batch API`);
      const lines: string[] = [];
      if (l27Batch) {
        lines.push(...uniqueLines(prepared.flatMap((r: any) => (r.prompts || []).map((pr: any) => l27Line(r.id, pr)))));
      } else if (isDI) {
        for (const r of prepared) {
          if (diHybrid) {
            const rp = buildDeepinfraRecipeRequest(r.topic_name, template, 'recipe');
            lines.push(JSON.stringify({
              custom_id: `${r.id}::recipe`,
              method: 'POST',
              url: '/v1/chat/completions',
              body: {
                model: resolveRecipeCardModel((job as any).recipe_card_model, DEEPINFRA_MODEL),
                messages: [{ role: 'system', content: rp.system }, { role: 'user', content: rp.user }],
                temperature: 0.5,
                max_tokens: 4000,
                response_format: { type: 'json_object' },
              },
            }));
          }
          const { system, user } = buildDeepinfraRecipeRequest(r.topic_name, template, diHybrid ? 'prose' : 'all');
          lines.push(JSON.stringify({
            custom_id: `${r.id}::combined`,
            method: 'POST',
            url: '/v1/chat/completions',
            body: {
              model: diModel,
              messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
              temperature: 0.7,
              // Hybrid prose (Llama) can loop on FAQs; cap length and penalise repeats.
              max_tokens: diHybrid ? 2500 : 6000,
              ...(diHybrid ? { presence_penalty: 0.3, frequency_penalty: 0.3 } : {}),
              response_format: { type: 'json_object' },
            },
          }));
        }
      }
      for (const r of (isDI ? [] : prepared)) {
        for (const pr of (r.prompts || [])) {
          const messages = pr.systemPrompt
            ? [{ role: 'system', content: pr.systemPrompt }, { role: 'user', content: pr.prompt }]
            : [{ role: 'user', content: pr.prompt }];
          lines.push(JSON.stringify({
            custom_id: `${r.id}::${pr.label}`,
            body: {
              model: pr.model || batchModel,
              messages,
              temperature: pr.strictUserPrompt ? 0.3 : 0.7,
              ...(pr.jsonMode ? { response_format: { type: 'json_object' }, max_tokens: 8000 } : {}),
            },
          }));
        }
      }
      let fileId: string;
      let mistralBatchId: string;
      if (isDI) {
        // DeepInfra requires one model per batch: group lines by model and submit
        // one batch each; ids are stored comma-joined and polled together.
        const byModel = new Map<string, string[]>();
        for (const l of lines) {
          const m = String(JSON.parse(l)?.body?.model || diModel);
          if (!byModel.has(m)) byModel.set(m, []);
          byModel.get(m)!.push(l);
        }
        const fids: string[] = [], bids: string[] = [];
        let k = 0;
        for (const [, group] of byModel) {
          const fid = await deepinfraUpload(group.join('\n') + '\n', `bulk-${jobId}-${batchRow.id}-${k++}.jsonl`);
          fids.push(fid);
          bids.push(await deepinfraCreateBatch(fid, { bulk_job_id: jobId, batch_row: batchRow.id }));
        }
        fileId = fids.join(',');
        mistralBatchId = bids.join(',');
      } else {
        fileId = await mistralUploadBatchFile(lines.join('\n') + '\n', `bulk-${jobId}-${batchRow.id}.jsonl`);
        mistralBatchId = await mistralCreateBatchJob(fileId, batchModel, { bulk_job_id: jobId, batch_row: batchRow.id });
      }
      console.log(`Batch phase B: uploaded ${lines.length} request(s), Mistral batch ${mistralBatchId}`);
      const { data: updated } = await supabase
        .from('mistral_batch_jobs')
        .update({ status: 'submitted', mistral_file_id: fileId, mistral_batch_id: mistralBatchId, request_count: lines.length })
        .eq('id', batchRow.id)
        .select()
        .single();
      batchRow = updated || { ...batchRow, status: 'submitted', mistral_batch_id: mistralBatchId, request_count: lines.length };
      await supabase.from('mistral_batch_topics').update({ status: 'submitted' }).eq('batch_job_id', batchRow.id).eq('status', 'prepared');
    }

    // ---------- PHASE C: poll ----------
    // Earlier truncated reads left paid output rows marked submitted even though
    // the provider finished. Re-download existing files, never re-submit them.
    const pendingOutputRows = isDI && ['awaiting_assembly', 'returned'].includes(batchRow.status)
      ? (await loadTopicRowsCols('id', 'submitted')).length > 0 : false;
    if (batchRow.status === 'submitted' || batchRow.status === 'running' || pendingOutputRows) {
      await setBatchPhase('waiting');
      const pollStart = Date.now();
      let errorFiles: string[] = [];
      let batchErrorStatus = '';
      while (true) {
        let info: any;
        if (isDI) {
          // Normalise DeepInfra (OpenAI-style) status onto the Mistral vocabulary;
          // several per-model batches are combined (all must finish).
          const infos = await Promise.all(String(batchRow.mistral_batch_id).split(',').map((id) => deepinfraGetBatch(id)));
          const map: Record<string, string> = { completed: 'SUCCESS', failed: 'FAILED', cancelled: 'CANCELLED', expired: 'TIMEOUT_EXCEEDED' };
          const sts = infos.map((x) => map[String(x?.status)] || 'running');
          const outs = infos.map((x) => x?.output_file_id || null);
          errorFiles = infos.map((x) => x?.error_file_id || null).filter(Boolean);
          batchErrorStatus = infos.map((x) => String(x?.status || '')).find((x) => x && x !== 'completed') || '';
          const allDone = sts.every((x) => x !== 'running');
          info = {
            status: !allDone ? 'running' : (sts.every((x) => x === 'SUCCESS') ? 'SUCCESS' : (sts.find((x) => x !== 'SUCCESS') as string)),
            succeeded_requests: infos.reduce((a, x) => a + (x?.request_counts?.completed ?? 0), 0),
            failed_requests: infos.reduce((a, x) => a + (x?.request_counts?.failed ?? 0), 0),
            output_file: outs.some(Boolean) ? outs.filter(Boolean).join(',') : null,
          };
          if (allDone) console.log('DeepInfra batch errors:', JSON.stringify(infos.map((x) => x?.errors?.data?.[0] || null)));
        } else {
          info = await mistralGetBatchJob(batchRow.mistral_batch_id);
        }
        const st = String(info?.status || '').toUpperCase();
        const done = Number(info?.succeeded_requests ?? 0) + Number(info?.failed_requests ?? 0);
        await supabase
          .from('mistral_batch_jobs')
          .update({ status: st === 'SUCCESS' ? 'returned' : 'running', returned_count: done })
          .eq('id', batchRow.id);
        await setActivity(`Batch mode — waiting on ${isDI ? 'DeepInfra' : 'Mistral'} batch (${st.toLowerCase()}, ${done}/${batchRow.request_count} done)`);
        console.log(`Batch phase C: status=${st} ${done}/${batchRow.request_count}`);

        if (st === 'SUCCESS' || st === 'FAILED' || st === 'CANCELLED' || st === 'TIMEOUT_EXCEEDED') {
          if (st !== 'SUCCESS' && !info?.output_file && !isDI) {
            await supabase.from('mistral_batch_jobs').update({ status: 'failed', error: `Mistral batch ${st}` }).eq('id', batchRow.id);
            const rows = await loadTopicRows();
            return {
              kind: 'results',
              results: rows.map((r: any) => ({
                topic: { name: r.topic_name, keywords: r.topic_keywords || [] } as TopicItem,
                topicIndex: r.topic_index,
                success: false,
                failedPost: { topic: r.topic_name, error: `Mistral batch ${st}` },
              })),
            };
          }
          const outputFileId = info?.output_file;
          const fileIds = isDI ? [...(outputFileId ? String(outputFileId).split(',') : []), ...errorFiles] : [];
          // One file at a time: joining every output file into one string exceeded worker memory.
          let parsed: ReturnType<typeof parseBatchOutput> = {};
          if (isDI) { for (const f of fileIds) Object.assign(parsed, parseBatchOutput(await deepinfraDownload(f).catch(() => ''))); }
          else parsed = parseBatchOutput(await mistralDownloadFile(outputFileId));
          const importIds = (await loadTopicRowsCols('id, status')).filter((r: any) => shouldImportBatchOutput(isDI, r.status)).map((r: any) => r.id);
          for (let ci = 0; ci < importIds.length; ci += 50) for (const r of await rowsByIds('id, status, carry_count, prompts', importIds.slice(ci, ci + 50))) {
            // Preserve completed posts, repairs and carry decisions on re-import.
            if (!shouldImportBatchOutput(isDI, r.status)) continue;
            const texts: Record<string, any> = {};
            let failure: { error: string; statusCode?: number } | null = null;
            for (const pr of (r.prompts || [])) {
              const hit = parsed[pr.customId || `${r.id}::${pr.label}`];
              if (hit && hit.text) texts[pr.label] = hit;
              else if (isDI) failure = { error: hit?.error || (batchErrorStatus ? `Batch ${batchErrorStatus}: no output` : 'No output'), statusCode: hit?.statusCode };
            }
            if (isDI && failure) {
              const kind = classifyBatchFailure(failure.error, failure.statusCode);
              if (shouldCarry(kind, r.carry_count)) {
                await supabase.from('mistral_batch_topics').update({ results: texts, status: 'retry_next_batch', error: `Carried to next batch: ${failure.error}`.slice(0, 500) }).eq('id', r.id);
                continue;
              }
              if (kind !== 'content' && !Object.keys(texts).length) {
                await supabase.from('mistral_batch_topics').update({ results: texts, status: 'failed', error: `DeepInfra: ${failure.error}`.slice(0, 500) }).eq('id', r.id);
                continue;
              }
            }
            await supabase.from('mistral_batch_topics').update({ results: texts, status: Object.keys(texts).length ? 'returned' : 'failed', error: Object.keys(texts).length ? null : 'No batch output returned' }).eq('id', r.id);
          }
          const { data: upd } = await supabase
            .from('mistral_batch_jobs')
            .update({ status: 'awaiting_assembly' })
            .eq('id', batchRow.id)
            .select()
            .single();
          batchRow = upd || { ...batchRow, status: 'awaiting_assembly' };
          break;
        }

        if (Date.now() - pollStart > (liveRecipe ? 0 : BATCH_POLL_BUDGET) || Date.now() - startTime > MAX_EXECUTION_TIME) {
          console.log('Batch phase C: poll budget reached, self-continuing');
          return { kind: 'continue' };
        }
        await new Promise((r) => setTimeout(r, BATCH_POLL_INTERVAL));
      }
    }

    // ---------- PHASE D: assemble + publish ----------
    await setBatchPhase('assembling');
    if (isDI) {
      // Only this window's topics; results are recorded straight into the job so a
      // mid-window hand-off never loses or double-counts a published post.
      // Unusable/short output is never sent to live DeepSeek: it is held as
      // 'needs_repair' and regenerated in one Mistral repair batch (batch rate).
      const wanted = new Set(names);
      // Recover earlier outputs/carry topics whose cursor was already passed.
      // Set lookup + chunked settle: per-row array scans and single-row writes
      // over 2,000-row windows exceeded the worker CPU limit.
      const doneTopics = new Set<string>(completedPosts.map((c: any) => c.topic));
      const toSettle: string[] = [];
      for (const r of await loadTopicRowsCols('id, status, topic_name, topic_index')) {
        const done = doneTopics.has(r.topic_name);
        if (shouldSettleBatchTopic(r.status, done)) { toSettle.push(r.id); continue; }
        if (done) continue;
        if ((isDI && r.status === 'returned') || drainRow || r.topic_index < baseIndex) wanted.add(r.topic_name);
      }
      for (let i = 0; i < toSettle.length; i += 200) {
        const { error } = await supabase.from('mistral_batch_topics').update({ status: 'assembled' })
          .in('id', toSettle.slice(i, i + 200)).eq('bulk_job_id', jobId);
        if (error) throw new Error(`Could not settle handled batch topic: ${error.message}`);
      }
      const assembleRows = async (todo: any[]): Promise<'continue' | 'done'> => {
        for (let i = 0; i < todo.length; i += PARALLEL_BATCH_SIZE) {
          if (Date.now() - startTime > MAX_EXECUTION_TIME - 45000) { await persistCounts(); return 'continue'; }
          const status = await readJobStatus();
          if (status === 'paused' || status === 'cancelled') { await persistCounts(); return 'continue'; }
          await renewLease();
          if (leaseLost) throw new Error('Worker lease lost before saved batch assembly');
          const slice = await rowsByIds('*', todo.slice(i, i + PARALLEL_BATCH_SIZE).map((r: any) => r.id));
          await setActivity(`DeepInfra — assembling & publishing: ${slice.map((r: any) => r.topic_name).join(', ')}`);
          await Promise.all(slice.map(async (r: any) => {
            const src = topics.find((t) => t.name === r.topic_name);
            const topic: TopicItem = { name: r.topic_name, keywords: r.topic_keywords || [], is_skip: !!src?.is_skip };
            if (l27Batch && !r.prepared?.l27) {
              // Never fall through to a live generation for a topic whose prepare step failed.
              failedPosts.push({ topic: r.topic_name, error: r.error || 'Listicle 2027 prepare failed' });
              await supabase.from('mistral_batch_topics').update({ status: 'assembled' }).eq('id', r.id);
              return;
            }
            if (l27Batch) {
              const repairedL27 = !!(r.results || {}).repair;
              const gen = await processSingleTopic(r.topic_index, topic, {
                batchMode: 'assemble', noLiveTopup: true,
                batchPrepared: { ...(r.prepared || {}), l27RepairsDone: repairedL27 }, batchTexts: l27Texts(r.results),
              });
              let outcome: any;
              if (gen.success && gen.result?.mode === 'needs_repair' && !repairedL27) {
                await supabase.from('mistral_batch_topics').update({ status: 'needs_repair', repair_kind: 'l27', prepared: { ...(r.prepared || {}), l27Repairs: gen.result.prompts || [] } }).eq('id', r.id);
                return;
              }
              if (!gen.success || !gen.result || gen.result.mode) {
                outcome = { failedPost: { topic: r.topic_name, error: gen.error || 'Listicle 2027 batch assemble failed' } };
              } else {
                const gr = gen.result; const u = l27Usage(r.results);
                gr.usage = { ...(gr.usage || {}), prompt_tokens: u.prompt, completion_tokens: u.completion, calls: u.calls, batch: true };
                outcome = await saveAndPublishPost(r.topic_index, topic, gr);
              }
              if (outcome.completedPost && !completedPosts.some((c: any) => c.topic === r.topic_name && !c.skipped)) completedPosts.push(outcome.completedPost);
              if (outcome.failedPost) failedPosts.push(outcome.failedPost);
              await supabase.from('mistral_batch_topics').update({ status: 'assembled', error: outcome.failedPost?.error?.slice(0, 500) || null }).eq('id', r.id);
              return;
            }
            const base = (r.prepared?.hybrid || (r.prompts || []).some((p: any) => p?.label === 'recipe'))
              ? mergeHybridHits((r.results || {}).combined, (r.results || {}).recipe)
              : (r.results || {}).combined;
            const repaired = !!r.repair_kind && !!(r.results || {}).repair;
            const hit = repaired ? applyRepair(base, (r.results || {}).repair, r.repair_kind) : base;
            const generationBody: Record<string, unknown> = { ...deepinfraRecipeBody(hit), noLiveTopup: true };
            const kind = repairKindFor(generationBody);
            if (kind && !repaired) {
              await supabase.from('mistral_batch_topics').update({ status: 'needs_repair', repair_kind: kind }).eq('id', r.id);
              return;
            }
            let outcome: any;
            if (kind) {
              outcome = { failedPost: { topic: r.topic_name, error: 'Still unusable after DeepInfra repair batch' } };
            } else {
              const gen = await processSingleTopic(r.topic_index, topic, generationBody);
              if (!gen.success || !gen.result) {
                outcome = { failedPost: { topic: r.topic_name, error: gen.error || 'Assemble failed' } };
              } else {
                const gr = gen.result;
                gr.usage = gr.usage || {};
                gr.usage.prompt_tokens = (Number(gr.usage.prompt_tokens) || 0) + (Number(hit?.promptTokens) || 0);
                gr.usage.completion_tokens = (Number(gr.usage.completion_tokens) || 0) + (Number(hit?.completionTokens) || 0);
                gr.usage.calls = (Number(gr.usage.calls) || 0) + 1;
                gr.usage.batch = true;
                if (repaired) {
                  const rp = (r.results || {}).repair || {};
                  gr.usage.repair_batch = { kind: r.repair_kind, prompt_tokens: Number(rp.promptTokens) || 0, completion_tokens: Number(rp.completionTokens) || 0 };
                }
                outcome = await saveAndPublishPost(r.topic_index, topic, gr);
              }
            }
            if (outcome.completedPost && !completedPosts.some((c: any) => c.topic === r.topic_name && !c.skipped)) completedPosts.push(outcome.completedPost);
            if (outcome.failedPost) failedPosts.push(outcome.failedPost);
            await supabase.from('mistral_batch_topics').update({ status: 'assembled', error: outcome.failedPost?.error?.slice(0, 500) || null }).eq('id', r.id);
          }));
          await persistCounts();
        }
        return 'done';
      };

      const all = await loadTopicRowsCols(LIGHT_COLS, ['returned', 'failed']);
      const todo = byTopicIndex(all.filter((r: any) => wanted.has(r.topic_name) && (r.status === 'returned' || r.status === 'failed')));
      if (await assembleRows(todo) === 'continue') return { kind: 'continue' };

      // ---------- PHASE E: Mistral repair batch (preserve already-submitted repairs) ----------
      // Repairs run in fixed slices (stable id order) so one window never holds every prompt in memory;
      // a slice stays 'needs_repair' while in flight, so the same ids are re-derived on every invocation.
      const allRepairIds = (await loadTopicRowsCols('id', 'needs_repair')).map((r: any) => String(r.id)).sort();
      const needRepairIds = allRepairIds.slice(0, REPAIR_SLICE);
      const needRepair: any[] = [];
      for (let ci = 0; ci < needRepairIds.length; ci += 25) needRepair.push(...await rowsByIds('id, topic_name, carry_count, repair_kind, prepared->l27Repairs', needRepairIds.slice(ci, ci + 25)));
      if (needRepair.length) {
        const js = await readJobStatus();
        if (js === 'paused' || js === 'cancelled') { await persistCounts(); return { kind: 'continue' }; }
        await setBatchPhase('repairing');
        if (!batchRow.repair_batch_id) {
          const lines = l27Batch ? uniqueLines(needRepair.flatMap((r: any) => (r.l27Repairs || []).map((pr: any) => l27Line(r.id, pr)))) : needRepair.map((r: any) => {
            const rp = buildDeepinfraRecipeRequest(r.topic_name, template, r.repair_kind === 'full' ? 'all' : 'prose');
            return JSON.stringify({
              custom_id: `${r.id}::repair`, method: 'POST', url: '/v1/chat/completions',
              body: {
                model: resolveDeepinfraRepairModel(),
                messages: [{ role: 'system', content: rp.system }, { role: 'user', content: rp.user }],
                temperature: 0.6, max_tokens: r.repair_kind === 'full' ? 6000 : 3000,
                response_format: { type: 'json_object' },
              },
            });
          });
          if (!lines.length) throw new Error('Repair batch has no requests');
          const fid = await deepinfraUpload(lines.join('\n') + '\n', `bulk-${jobId}-${batchRow.id}-repair.jsonl`);
          const bid = await deepinfraCreateBatch(fid, { bulk_job_id: jobId, batch_row: batchRow.id, repair: 'true' });
          await supabase.from('mistral_batch_jobs').update({ repair_batch_id: bid, repair_file_id: fid, repair_status: 'submitted' }).eq('id', batchRow.id);
          batchRow = { ...batchRow, repair_batch_id: bid, repair_status: 'submitted' };
          console.log(`Repair batch: submitted ${lines.length} Mistral request(s) as ${bid}`);
        }
        const pollStart = Date.now();
        while (true) {
          const info = await deepinfraGetBatch(batchRow.repair_batch_id);
          const st = String(info?.status || '');
          const done = Number(info?.request_counts?.completed ?? 0) + Number(info?.request_counts?.failed ?? 0);
          await setActivity(`DeepInfra repair batch — ${st} (${done} done; ${allRepairIds.length} topics left to repair)`);
          if (['completed', 'failed', 'cancelled', 'expired'].includes(st)) {
            const parsed = info?.output_file_id ? parseBatchOutput(await deepinfraDownload(info.output_file_id)) : {};
            for (let ci = 0; ci < needRepairIds.length; ci += 50) for (const r of await rowsByIds('id, carry_count, repair_kind, results, prepared->l27Repairs', needRepairIds.slice(ci, ci + 50))) {
              if (l27Batch) {
                // Missing repair answers leave those items out at assembly; nothing is re-billed live.
                const labels = (r.l27Repairs || []).map((pr: any) => pr.label);
                const { merged } = l27MergeRepairs(r.results, parsed, r.id, labels);
                await supabase.from('mistral_batch_topics').update({ results: merged, status: 'returned' }).eq('id', r.id);
                continue;
              }
              const rep = parsed[`${r.id}::repair`] || { error: `Repair batch ${st}: no output` };
              if (!rep.text) {
                const kind = classifyBatchFailure(rep.error, (rep as any).statusCode);
                if (shouldCarry(kind, r.carry_count)) {
                  await supabase.from('mistral_batch_topics').update({ status: 'retry_next_batch', error: `Carried to next batch: ${rep.error || 'no output'}`.slice(0, 500) }).eq('id', r.id);
                  continue;
                }
              }
              await supabase.from('mistral_batch_topics').update({ results: { ...(r.results || {}), repair: rep }, status: 'returned' }).eq('id', r.id);
            }
            if (allRepairIds.length > needRepairIds.length) {
              // More slices remain: clear the slot so the next invocation submits the next slice.
              await supabase.from('mistral_batch_jobs').update({ repair_batch_id: null, repair_file_id: null, repair_status: null }).eq('id', batchRow.id);
              batchRow = { ...batchRow, repair_batch_id: null, repair_status: null };
            } else {
              await supabase.from('mistral_batch_jobs').update({ repair_status: 'returned' }).eq('id', batchRow.id);
            }
            break;
          }
          if (Date.now() - pollStart > (liveRecipe ? 0 : BATCH_POLL_BUDGET) || Date.now() - startTime > MAX_EXECUTION_TIME) {
            await persistCounts();
            return { kind: 'continue' };
          }
          await new Promise((res) => setTimeout(res, BATCH_POLL_INTERVAL));
        }
        await setBatchPhase('assembling');
        const again = (await loadTopicRowsCols(LIGHT_COLS, 'returned')).filter((r: any) => wanted.has(r.topic_name));
        if (await assembleRows(again) === 'continue') return { kind: 'continue' };
      } else {
        // Rows already repaired in an earlier invocation that still need publishing.
        const again = (await loadTopicRowsCols(`${LIGHT_COLS}, repair_kind`, 'returned')).filter((r: any) => wanted.has(r.topic_name) && r.repair_kind);
        if (again.length && await assembleRows(again) === 'continue') return { kind: 'continue' };
      }

      const finalRows = await loadTopicRowsCols('id, status, topic_name, topic_keywords, topic_index, carry_count');
      const left = finalRows.filter((r: any) => r.status !== 'assembled' && r.status !== 'retry_next_batch' && r.status !== 'carried').length;
      if (left === 0) await supabase.from('mistral_batch_jobs').update({ status: 'assembled' }).eq('id', batchRow.id);
      await setBatchPhase(null);
      // Failed-for-a-timeout topics: bundle into the next batch (or one small catch-up batch).
      const carryNow = finalRows.filter((r: any) => r.status === 'retry_next_batch');
      if (!drainRow && carryNow.length && left === 0 && !leftoverTopics.length && depth < 4) {
        console.log(`Batch: sending catch-up batch for ${carryNow.length} carried topic(s)`);
        return runBatchWindow([], baseIndex, indexFor, depth + 1, true);
      }
      // Topics past the end of the reused batch go into the next batch, once this one is used up.
      if (!drainRow && leftoverTopics.length && left === 0 && depth < 1) {
        return runBatchWindow(leftoverTopics, baseIndex, indexFor, depth + 1);
      }
      // Draining unrelated paid output never means this scan's topics were handled.
      if (left > 0 || leftoverTopics.length > 0) return { kind: 'continue' };
      return { kind: 'results', results: [] };
    }
    const rows = await loadTopicRows();
    const results: Array<{ topic: TopicItem; topicIndex: number; success: boolean; completedPost?: any; failedPost?: any }> = [];
    for (const r of rows) {
      const topic: TopicItem = { name: r.topic_name, keywords: r.topic_keywords || [] };
      if (r.status === 'failed' || !r.prepared) {
        results.push({ topic, topicIndex: r.topic_index, success: false, failedPost: { topic: r.topic_name, error: r.error || 'Batch topic failed' } });
        continue;
      }
      const resultTexts = r.results || {};
      const batchTexts: Record<string, string> = {};
      let bPrompt = 0;
      let bCompletion = 0;
      const byLabel: Record<string, any> = {};
      for (const [label, v] of Object.entries<any>(resultTexts)) {
        if (v && typeof v.text === 'string' && v.text.trim()) {
          batchTexts[label] = v.text;
          bPrompt += Number(v.promptTokens) || 0;
          bCompletion += Number(v.completionTokens) || 0;
          byLabel[label] = { prompt_tokens: Number(v.promptTokens) || 0, completion_tokens: Number(v.completionTokens) || 0, calls: 1, batch: true };
        }
      }
      if (Object.keys(batchTexts).length === 0) {
        await supabase.from('mistral_batch_topics').update({ status: 'failed', error: 'Batch output empty' }).eq('id', r.id);
        results.push({ topic, topicIndex: r.topic_index, success: false, failedPost: { topic: r.topic_name, error: 'Batch output empty' } });
        continue;
      }

      await setActivity(`Batch mode — assembling & publishing: ${r.topic_name}`);
      const gen = await processSingleTopic(r.topic_index, topic, {
        batchMode: 'assemble',
        batchPrepared: r.prepared,
        batchTexts,
      });
      if (!gen.success || !gen.result) {
        await supabase.from('mistral_batch_topics').update({ status: 'failed', error: (gen.error || 'Assemble failed').slice(0, 500) }).eq('id', r.id);
        results.push({ topic, topicIndex: r.topic_index, success: false, failedPost: { topic: r.topic_name, error: gen.error || 'Assemble failed' } });
        continue;
      }
      // Fold the batch (half-price) writer tokens + the prepare-phase Searlo credits
      // into the usage recorded on the post.
      const gr = gen.result;
      gr.usage = gr.usage || {};
      gr.usage.prompt_tokens = (Number(gr.usage.prompt_tokens) || 0) + bPrompt;
      gr.usage.completion_tokens = (Number(gr.usage.completion_tokens) || 0) + bCompletion;
      gr.usage.calls = (Number(gr.usage.calls) || 0) + Object.keys(byLabel).length;
      gr.usage.by_label = { ...(gr.usage.by_label || {}), ...byLabel };
      gr.usage.batch = true;
      gr.searloCalls = (Number(gr.searloCalls) || 0) + (Number(r.prepare_searlo_calls) || 0);

      const saved = await saveAndPublishPost(r.topic_index, topic, gr);
      await supabase.from('mistral_batch_topics').update({ status: 'assembled' }).eq('id', r.id);
      results.push({ topic, topicIndex: r.topic_index, ...saved });
    }
    await supabase.from('mistral_batch_jobs').update({ status: 'assembled' }).eq('id', batchRow.id);
    await setBatchPhase(null);
    return { kind: 'results', results };
  }

  const dupHelpers = getDupCheckHelpers();
  const shouldCheckDuplicates = job.site_id && siteInfo && !job.skip_duplicate_check && dupHelpers;

  // Two-phase processing loop
  let scanIndex = currentIndex;
  let consecutiveFailures = 0;
  let consecutiveRateLimitFailures = 0;
  let rateLimitCooldownUsed = false;
  console.log(`Pacing config: PARALLEL_BATCH_SIZE=${PARALLEL_BATCH_SIZE}, INTER_TOPIC_DELAY=${INTER_TOPIC_DELAY}ms, INTER_BATCH_DELAY=${INTER_BATCH_DELAY}ms, MAX_RETRIES=${MAX_RETRIES}`);
  let lastCompletedIndex = currentIndex - 1; // tracks highest absolute index successfully published

  // DeepInfra: while the batch is still running, only poll (no duplicate scans,
  // no WordPress traffic). Hand off at the poll budget; fall through once done.
  if (liveRecipe) {
    // Reserve every unsettled paid topic, including earlier windows, before live writing.
    const windows = await loadAllBatchRows<any>((from, to) => supabase.from('mistral_batch_jobs')
      .select('*').eq('bulk_job_id', jobId).not('status', 'in', '("assembled","failed")')
      .order('created_at', { ascending: true }).order('id', { ascending: true }).range(from, to));
    const paidRows = await loadAllBatchRows<any>((from, to) => supabase.from('mistral_batch_topics')
      .select('topic_name,status').eq('bulk_job_id', jobId).neq('status', 'assembled')
      .order('topic_index', { ascending: true }).order('id', { ascending: true }).range(from, to));
    for (const row of paidRows) reservedPaidTopics.add(row.topic_name);
    // One status read, never a queue wait: unpaid topics can progress independently.
    for (const window of windows) {
      if (!window.mistral_batch_id) continue;
      const main = await Promise.all(String(window.mistral_batch_id).split(',').map(id => deepinfraGetBatch(id)));
      const repair = window.repair_batch_id && window.repair_status !== 'returned'
        ? await Promise.all(String(window.repair_batch_id).split(',').map(id => deepinfraGetBatch(id))) : [];
      if (paidWindowReady(main, repair)) {
        await runBatchWindow([], currentIndex, topic => topics.findIndex(t => t.name === topic.name), 0, false, window);
        // A drain may consume the invocation budget; preserve the lease handoff.
        if (Date.now() - startTime > MAX_EXECUTION_TIME - MIN_BATCH_START_BUDGET_MS) {
          await handOffOrStop(firstUnhandledTopicIndex(topics, completedPosts, failedPosts), 'Continuing live recipes; paid output preserved');
          return;
        }
      }
    }
    // Draining can produce retry_next_batch rows. Submit only those at batch rate,
    // retaining the existing two-carry limit; never send paid topics through live writing.
    const { count: openCount, error: openError } = await supabase.from('mistral_batch_jobs')
      .select('id', { count: 'exact', head: true }).eq('bulk_job_id', jobId)
      .not('status', 'in', '("assembled","failed")');
    const { count: retryCount, error: retryError } = await supabase.from('mistral_batch_topics')
      .select('id', { count: 'exact', head: true }).eq('bulk_job_id', jobId).eq('status', 'retry_next_batch');
    if (openError || retryError) throw new Error(`Paid retry inventory failed: ${(openError || retryError)?.message}`);
    if (shouldStartPaidCarry(openCount || 0, retryCount || 0)) {
      await runBatchWindow([], currentIndex, topic => topics.findIndex(t => t.name === topic.name), 0, true);
      if (Date.now() - startTime > MAX_EXECUTION_TIME - MIN_BATCH_START_BUDGET_MS) {
        await handOffOrStop(firstUnhandledTopicIndex(topics, completedPosts, failedPosts), 'Continuing live recipes; paid catch-up submitted');
        return;
      }
    }
    scanIndex = nextLiveIndex();
    await setBatchPhase(null);
    await setActivity('Live recipe generation — paid batch topics reserved');
  }
  if (isDI && !liveRecipe) {
    // Resume paid, already-imported output before *any* new duplicate scan or
    // polling a newer batch. The drain path never creates a fresh paid window.
    try {
      const openRows = await loadAllBatchRows<any>((from, to) => supabase
        .from('mistral_batch_jobs').select('*').eq('bulk_job_id', jobId)
        .not('status', 'in', '("assembled","failed")')
        .order('created_at', { ascending: true }).order('id', { ascending: true }).range(from, to));
      const ready = returnedWindowFirst(openRows);
      if (ready) {
        console.log(`Draining saved paid batch ${ready.id} before new duplicate scans`);
        await runBatchWindow([], scanIndex, (topic) => topics.findIndex((t) => t.name === topic.name), 0, false, ready);
        await fencedJobUpdate({ transient_retries: 0 });
        await handOffOrStop(firstUnhandledTopicIndex(topics, completedPosts, failedPosts), 'Continuing after draining saved paid results');
        return;
      }
    } catch (error) {
      if (leaseLost) return;
      const msg = error instanceof Error ? error.message : 'Saved batch recovery failed';
      const retries = Number(job.transient_retries) || 0;
      if (transientAction(msg, retries) === 'retry') {
        await fencedJobUpdate({ transient_retries: retries + 1 });
        await handOffOrStop(scanIndex, 'Retrying saved paid results after a temporary interruption');
      } else {
        await fencedJobUpdate({ status: 'paused', error: msg, current_activity: 'Saved paid results preserved; recovery needs attention', worker_token: null, lease_expires_at: null });
      }
      return;
    }
    const { data: waitRows } = await supabase
      .from('mistral_batch_jobs').select('*').eq('bulk_job_id', jobId)
      .in('status', ['submitted', 'running']).order('created_at', { ascending: false }).limit(1);
    const w = Array.isArray(waitRows) && waitRows[0];
    if (w?.mistral_batch_id) {
      await setBatchPhase('waiting');
      const pollStart = Date.now();
      while (true) {
        // Hybrid runs store several per-model batch ids comma-joined; all must finish.
        const infos = await Promise.all(String(w.mistral_batch_id).split(',').map((id) => deepinfraGetBatch(id)));
        const terminal = ['completed', 'failed', 'cancelled', 'expired'];
        const st = infos.every((x) => terminal.includes(String(x?.status))) ? 'completed' : 'in_progress';
        const done = infos.reduce((a, x) => a + Number(x?.request_counts?.completed ?? 0) + Number(x?.request_counts?.failed ?? 0), 0);
        await supabase.from('mistral_batch_jobs').update({ status: 'running', returned_count: done }).eq('id', w.id);
        await setActivity(`Waiting on DeepInfra (${st}, ${done}/${w.request_count} done)`);
        if (['completed', 'failed', 'cancelled', 'expired'].includes(st)) break;
        const js = await readJobStatus();
        if (js === 'paused' || js === 'cancelled') return;
        if (Date.now() - pollStart > (liveRecipe ? 0 : BATCH_POLL_BUDGET)) { await handOffOrStop(scanIndex); return; }
        await new Promise((r) => setTimeout(r, 30000));
      }
    }
  }

  while (scanIndex < topics.length) {
    // === TIME/BATCH LIMIT CHECK ===
    const elapsedTime = Date.now() - startTime;
    if (leaseLost || elapsedTime > MAX_EXECUTION_TIME || topicsProcessedThisRun >= MAX_TOPICS_PER_RUN) {
      console.log(`Time/batch limit reached (${elapsedTime}ms, ${topicsProcessedThisRun} topics). Checking status before self-continue...`);
      
      const { data: checkJob } = await supabase
        .from('bulk_generation_jobs')
        .select('status')
        .eq('id', jobId)
        .single();
      
      if (checkJob?.status === 'cancelled') {
        console.log(`Job ${jobId} was cancelled during processing, stopping without self-continue`);
        return;
      }
      
      if (checkJob?.status === 'paused') {
        console.log(`Job ${jobId} was paused during processing, saving progress and stopping`);
        await fencedJobUpdate({
            current_index: scanIndex,
            completed_posts: completedPosts,
            failed_posts: failedPosts,
            worker_token: null,
            lease_expires_at: null,
          });
        return;
      }

      if (leaseLost) return;
      await handOffOrStop(scanIndex);
      return;

    }

    // === CHECK PAUSE/CANCEL ===
    const { data: currentJob } = await supabase
      .from('bulk_generation_jobs')
      .select('status')
      .eq('id', jobId)
      .single();
    
    if (currentJob?.status === 'cancelled') {
      console.log(`Job ${jobId} was cancelled, stopping`);
      return;
    }
    
    if (currentJob?.status === 'paused') {
      console.log(`Job ${jobId} was paused at index ${scanIndex}, saving progress and stopping`);
      await fencedJobUpdate({
          current_index: scanIndex,
          completed_posts: completedPosts,
          failed_posts: failedPosts,
          worker_token: null,
          lease_expires_at: null,
        });
      return;
    }

    // === PHASE 1: DUPLICATE SCAN (up to DUPLICATE_CHECK_BATCH_SIZE topics) ===
    const scanEnd = Math.min(scanIndex + (isDI ? DEEPINFRA_DUP_SCAN_SIZE : DUPLICATE_CHECK_BATCH_SIZE), topics.length);
    const rawScanBatch = topics.slice(scanIndex, scanEnd);

    // RESUME-SAFE FILTER: drop topics already handled in a prior pass of this job
    // (published/scheduled/skipped/errored). Prevents re-checking WP and prevents
    // appending duplicate completed_posts entries when the job resumes from an earlier index.
    const handledTopicNames = new Set(
      (isDI ? [...completedPosts, ...failedPosts] : completedPosts)
        .filter((cp: any) =>
          cp && typeof cp.topic === 'string' &&
          (cp.published === true || cp.scheduled === true || cp.skipped === true || cp.wordpressPostId || cp.error)
        )
        .map((cp: any) => cp.topic as string)
    );
    const scanBatch = rawScanBatch.filter((t) => !handledTopicNames.has(t.name) && !reservedPaidTopics.has(t.name));
    const preHandledCount = rawScanBatch.filter(t => handledTopicNames.has(t.name)).length;
    if (preHandledCount > 0) {
      console.log(`Skipping ${preHandledCount} already-handled topic(s) in scan batch (resume-safe filter)`);
      // Record duplicate-name occurrences as skipped so totals reconcile in the UI.
      // We count how many times this name appears in completedPosts already (incl. prior skips
      // for the same reason) vs. how many times it appears in the topics list overall, and only
      // add an entry when there's still an unrecorded occurrence to account for.
      const droppedNames = rawScanBatch.filter((t) => handledTopicNames.has(t.name)).map((t) => t.name);
      for (const name of droppedNames) {
        const totalInTopics = topics.filter((t) => t.name === name).length;
        const recordedForName = completedPosts.filter((cp: any) => cp.topic === name).length
          + failedPosts.filter((fp: any) => fp.topic === name).length;
        if (recordedForName < totalInTopics) {
          completedPosts.push({ topic: name, skipped: true, reason: 'Duplicate topic in input list' });
        }
      }
    }
    // In-window dedupe: if the same topic name appears twice in this scan batch,
    // both parallel WP lookups would miss each other and both would publish.
    // Drop in-batch duplicates here and record them as skipped.
    {
      const seenInBatch = new Set<string>();
      const deduped: TopicItem[] = [];
      for (const t of scanBatch) {
        const duplicateKey = job.skip_duplicate_check || /net\s*worth|biograph|celebrit/i.test(siteInfo?.niche || '') ? t.name : preferredTopicSlug(t.name);
        if (seenInBatch.has(duplicateKey)) {
          const totalInTopics = topics.filter((x) => x.name === t.name).length;
          const recordedForName = completedPosts.filter((cp: any) => cp.topic === t.name).length
            + failedPosts.filter((fp: any) => fp.topic === t.name).length;
          if (recordedForName < totalInTopics) {
            completedPosts.push({ topic: t.name, skipped: true, reason: 'Duplicate topic in scan window' });
          }
        } else {
          seenInBatch.add(duplicateKey);
          deduped.push(t);
        }
      }
      scanBatch.length = 0;
      scanBatch.push(...deduped);
    }
    let nonDuplicateTopics: TopicItem[] = scanBatch;

    // If every topic in this scan window was already handled, advance index and loop
    if (scanBatch.length === 0) {
      scanIndex = scanEnd;
      topicsProcessedThisRun += rawScanBatch.length;
      await fencedJobUpdate({
          current_index: scanEnd,
          completed_posts: completedPosts,
          failed_posts: failedPosts,
          updated_at: new Date().toISOString(),
        });
      continue;
    }

    if (shouldCheckDuplicates) {
      console.log(`\n=== Duplicate scan: topics ${scanIndex + 1}-${scanEnd}/${topics.length} (${scanBatch.length} checks) ===`);
      await setActivity(`Checking for duplicates: topics ${scanIndex + 1}–${scanEnd} of ${topics.length}`);

      // PHASE A: Local wp_slug_cache lookup — instant, no WP REST traffic.
      // We look up not just the exact slug but every "same subject" variant
      // (filler words stripped, one-letter name slips, swapped name order), so
      // "Charli Kirk Net Worth" matches the existing "charlie-kirk-net-worth".
      const variantsByTopic = new Map<string, string[]>();
      const allVariants = new Set<string>();
      for (const t of scanBatch) {
        const vs = dupHelpers.slugVariants(t.name);
        variantsByTopic.set(t.name, vs);
        for (const v of vs) allVariants.add(v);
      }
      const cacheRows = new Map<string, { status: string; wpPostId: number | null }>();
      try {
        const variantList = [...allVariants];
        // Chunk so a wide scan batch cannot build an oversized query.
        for (let i = 0; i < variantList.length; i += 200) {
          const { data: cached } = await supabase
            .from('wp_slug_cache')
            .select('slug,status,wp_post_id')
            .eq('site_id', job.site_id)
            .in('slug', variantList.slice(i, i + 200));
          if (Array.isArray(cached)) {
            for (const row of cached) {
              cacheRows.set(String(row.slug).toLowerCase(), { status: row.status || 'unknown', wpPostId: row.wp_post_id ?? null });
            }
          }
        }
      } catch (cacheErr) {
        console.warn('wp_slug_cache lookup failed (continuing with WP fallback):', cacheErr);
      }

      // topic name -> matched existing slug
      const cacheHits = new Map<string, { slug: string; status: string; wpPostId: number | null }>();
      for (const t of scanBatch) {
        const exact = dupHelpers.slugify(t.name);
        const ordered = [preferredTopicSlug(exact), exact, ...(variantsByTopic.get(t.name) || [])];
        for (const v of ordered) {
          const row = cacheRows.get(v);
          if (row) {
            cacheHits.set(t.name, { slug: v, status: row.status, wpPostId: row.wpPostId });
            if (v !== exact) console.log(`Dup-scan (variant): "${t.name}" matches existing slug "${v}"`);
            break;
          }
        }
      }
      // Confirm cache hits still exist: a post trashed since the last sync
      // must not block a fresh topic. Stale rows are removed from the cache.
      await Promise.all([...cacheHits.entries()].map(async ([name, hit]) => {
        if (!hit.wpPostId) return;
        try {
          const r = await fetch(`${dupHelpers.wpUrl}wp-json/wp/v2/posts/${hit.wpPostId}?_fields=id,status&context=edit`, {
            headers: { 'Authorization': `Basic ${dupHelpers.wpCredentials}` }, signal: AbortSignal.timeout(8000),
          });
          const body = await r.json().catch(() => null);
          if (isGoneFromWp(r.status, body)) {
            console.log(`Dup-scan: cached "${hit.slug}" no longer exists on WordPress — treating "${name}" as new`);
            cacheHits.delete(name);
            await supabase.from('wp_slug_cache').delete().eq('site_id', job.site_id).eq('slug', hit.slug);
          }
        } catch { /* keep the match on network errors */ }
      }));
      if (cacheHits.size > 0) {
        console.log(`Local cache hit: ${cacheHits.size}/${scanBatch.length} topics already in wp_slug_cache`);
      }

      // PHASE B: WP slug check only for topics NOT in the cache (catches posts
      // published since the last sync, and works for sites with no cache yet).
      const uncachedBatch = scanBatch.filter((t) => !cacheHits.has(t.name));

      const dupCheckResults = await Promise.all(
        uncachedBatch.map(async (topic) => {
          const topicSlug = dupHelpers.slugify(topic.name);
          try {
            const slugUrl = `${dupHelpers.wpUrl}wp-json/wp/v2/posts?slug=${encodeURIComponent(dupHelpers.slugVariants(topic.name).join(','))}&status=publish,future,draft,pending,private&_fields=id,slug,status&per_page=100`;
            const wpResponse = await fetch(slugUrl, {
              headers: { 'Authorization': `Basic ${dupHelpers.wpCredentials}` }
            });

            if (wpResponse.ok) {
              const wpPosts = await wpResponse.json();
              if (Array.isArray(wpPosts) && wpPosts.length > 0) {
                const found = wpPosts.find((p: any) => p.slug === preferredTopicSlug(topicSlug)) || wpPosts[0];
                const status = found.status || 'unknown';
                console.log(`Dup-scan: slug="${topicSlug}" → found id=${found.id} status=${status} — skipping "${topic.name}"`);
                // Backfill cache so the next run hits it locally
                supabase.from('wp_slug_cache').upsert({
                  site_id: job.site_id, slug: found.slug, wp_post_id: found.id, status,
                  synced_at: new Date().toISOString(),
                }, { onConflict: 'site_id,slug' }).then(() => {}, () => {});
                return { topic, isDuplicate: true, status, matchedSlug: found.slug, existingWordpressPostId: found.id };
              }
            } else if (isWpAccessBlocked(wpResponse.status)) {
              return { topic, isDuplicate: false, blockedStatus: wpResponse.status };
            } else {
              console.warn(`WordPress slug lookup failed for "${topic.name}" (slug=${topicSlug}): ${wpResponse.status}`);
            }
          } catch (err) {
            console.error(`Error checking WordPress slug for "${topic.name}" (slug=${topicSlug}):`, err);
          }
          return { topic, isDuplicate: false };
        })
      );

      const blocked = dupCheckResults.find((r: any) => r.blockedStatus);
      if (blocked) {
        const msg = wpBlockedMessage((blocked as any).blockedStatus);
        console.error(msg);
        await fencedJobUpdate({ status: 'paused', error: msg, current_activity: msg, worker_token: null, lease_expires_at: null });
        return;
      }

      // Merge local-cache hits as duplicates
      for (const t of scanBatch) {
        const hit = cacheHits.get(t.name);
        if (hit) dupCheckResults.push({ topic: t, isDuplicate: true, status: hit.status, matchedSlug: hit.slug, existingWordpressPostId: hit.wpPostId });
      }

      const duplicates = dupCheckResults.filter(r => r.isDuplicate);
      let correctionsThisPass = 0;
      for (const dup of duplicates) {
        const matched = (dup as any).matchedSlug;
        if (siteInfo && matched && renameTarget(matched, dup.topic.name) && !/net\s*worth|biograph|celebrit/i.test(siteInfo.niche || '')) {
          if (correctionsThisPass > 0 || Date.now() - startTime > MAX_EXECUTION_TIME - 45000) {
            await fencedJobUpdate({ completed_posts: completedPosts });
            await handOffOrStop(firstUnhandledTopicIndex(topics, completedPosts, failedPosts), 'Continuing URL corrections');
            return;
          }
          try {
            correctionsThisPass++;
            await setActivity(`Correcting URL to plural: ${dup.topic.name}`);
            const corrected = await correctTopicUrl(supabase, { ...siteInfo, id: job.site_id }, matched, dup.topic.name, 'bulk');
            if (corrected.changed) (dup as any).matchedSlug = corrected.slug;
          } catch (error) {
            // Confirmed duplicate either way; failures stay in URL Change History for Retry.
            console.warn(`URL correction failed for "${dup.topic.name}":`, error instanceof Error ? error.message : String(error));
          }
        }
        // Avoid double-counting if this topic was already recorded (e.g. from a previous run's re-scan)
        const alreadyRecorded = completedPosts.some((cp: any) => cp.topic === dup.topic.name && cp.skipped);
        if (!alreadyRecorded) {
          completedPosts.push({
            topic: dup.topic.name,
            skipped: true,
            matchedSlug: (dup as any).matchedSlug || dupHelpers.slugify(dup.topic.name),
            existingWordpressPostId: (dup as any).existingWordpressPostId ?? null,
            reason: `WordPress slug "${(dup as any).matchedSlug || dupHelpers.slugify(dup.topic.name)}" already exists (${dup.status})`,
          });
        }
        // Topics-tab cleanup: confirmed already on WordPress (always remove, even if previously recorded)
        await deleteTopicByName(dup.topic.name);
        if (isDI) {
          const { error } = await supabase.from('mistral_batch_topics')
            .update({ status: 'assembled' }).eq('bulk_job_id', jobId).eq('topic_name', dup.topic.name).neq('status', 'assembled');
          if (error) throw new Error(`Could not settle duplicate batch topic: ${error.message}`);
        }
      }
      nonDuplicateTopics = scanBatch.filter(t => !duplicates.some(d => d.topic.name === t.name));
      
      console.log(`Duplicate scan complete: ${duplicates.length} duplicates, ${nonDuplicateTopics.length} to generate`);

      // Persist duplicates to DB immediately so they aren't lost if the function is killed during generation
      if (duplicates.length > 0) {
        await fencedJobUpdate({
            completed_posts: completedPosts,
            updated_at: new Date().toISOString(),
          });
      }

      // FAST-SKIP: If ALL topics in scan batch are duplicates, update index and loop immediately
      // without checking time limits — allows burning through hundreds of duplicates quickly
      if (nonDuplicateTopics.length === 0) {
        console.log('All topics in scan batch are duplicates, fast-skipping to next batch');
        scanIndex = scanEnd;
        topicsProcessedThisRun += scanBatch.length;
        
        await fencedJobUpdate({
            current_index: scanEnd,
            completed_posts: completedPosts,
            failed_posts: failedPosts,
            updated_at: new Date().toISOString(),
          });
        
        continue; // Skip time check — go straight to next scan batch
      }
    } else {
      if (job.skip_duplicate_check) {
        console.log('Duplicate check disabled — skipping WordPress check');
      }
      console.log(`\n=== Processing ${nonDuplicateTopics.length} topic(s) starting at index ${scanIndex} ===`);
    }

    // === PHASE 2: GENERATE non-duplicate topics with adaptive parallelism ===
    // Paid tier pacing (restored): the paid Z.ai model handled 2 → 6 comfortably.
    // Free GLM models are throttle-prone; they only get the gentler pacing when
    // explicitly selected. Paid GLM-5.3 is the default and runs the full ladder.
    const isZaiFree = job.ai_provider === 'zai' && /^glm-4\.[57]-flash$/.test(String(job.ai_model || ''));
    const CONCURRENCY_LADDER = liveRecipe ? [1] : [2, 3, 4, 6];
    const providerCeiling = liveRecipe ? 1 : job.ai_provider === 'zai' ? 6 : 4;
    let ladderIndex = Math.max(0, CONCURRENCY_LADDER.indexOf(providerCeiling));
    if (CONCURRENCY_LADDER.indexOf(providerCeiling) === -1) ladderIndex = CONCURRENCY_LADDER.length - 1;
    let cleanBatchStreak = 0;
    // While cooling off after a refusal we neither step up nor rush topics.
    let cooldownUntil = 0;
    const COOLDOWN_MS = 0;
    const CLEAN_BATCHES_TO_STEP_UP = 2;
    const effectiveInterBatchDelay = template.type === 'joke' ? 500 : INTER_BATCH_DELAY;
    console.log(`Pacing: standard ladder=[${CONCURRENCY_LADDER.join(',')}] start=${CONCURRENCY_LADDER[ladderIndex]} ceiling=${providerCeiling}`);
    let effectiveBatchSize = useBatch
      ? Math.max(1, Math.min(isDI ? nonDuplicateTopics.length : BATCH_WINDOW_SIZE, nonDuplicateTopics.length))
      : CONCURRENCY_LADDER[ladderIndex];
    for (let genStart = 0; genStart < nonDuplicateTopics.length; genStart += effectiveBatchSize) {
      if (!useBatch) effectiveBatchSize = CONCURRENCY_LADDER[ladderIndex];

      // Check time again before each generation batch
      const genElapsed = Date.now() - startTime;
      if (leaseLost || genElapsed > MAX_EXECUTION_TIME - HANDOFF_RESERVE_MS || topicsProcessedThisRun >= MAX_TOPICS_PER_RUN) {
        // Resume AFTER the last topic that was successfully published to WordPress in this run.
        // This prevents duplicate WP posts from being created on the next self-continue.
        const saveIndex = Math.max(scanIndex, lastCompletedIndex + 1);
        console.log(`Time/batch limit reached during generation (${genElapsed}ms). lastCompletedIndex=${lastCompletedIndex}, saving current_index=${saveIndex}`);
        
        if (leaseLost) return;
        await handOffOrStop(saveIndex);
        return;
      }

      if (MAX_EXECUTION_TIME - genElapsed < MIN_BATCH_START_BUDGET_MS) {
        const saveIndex = Math.max(scanIndex, lastCompletedIndex + 1);
        console.log(`Only ${MAX_EXECUTION_TIME - genElapsed}ms remains — handing off before another generation batch`);
        await handOffOrStop(saveIndex);
        return;
      }

      // A manual pause must stop generation promptly, not only at the top of the
      // outer loop — check once per parallel batch (one cheap read per ~6 posts).
      {
        const batchStatus = await readJobStatus();
        if (batchStatus === 'paused' || batchStatus === 'cancelled') {
          const saveIndex = Math.max(scanIndex, lastCompletedIndex + 1);
          console.log(`Job ${jobId} was ${batchStatus} mid-run — saving current_index=${saveIndex} and stopping`);
          await fencedJobUpdate({
            current_index: saveIndex,
            completed_posts: completedPosts,
            failed_posts: failedPosts,
            worker_token: null,
            lease_expires_at: null,
            current_activity: null,
          });
          return;
        }
      }


      const genEnd = Math.min(genStart + effectiveBatchSize, nonDuplicateTopics.length);
      let genBatch = nonDuplicateTopics.slice(genStart, genEnd);

      // SAFETY NET: skip topics already published to WordPress in a prior attempt of this job
      const beforeGuardCount = genBatch.length;
      genBatch = genBatch.filter((topic) => {
        const alreadyPublished = completedPosts.some(
          (cp: any) => cp.topic === topic.name && (cp.wordpressPostId || cp.published === true || cp.scheduled === true)
        );
        if (alreadyPublished) {
          console.log(`Skipping WordPress publish — already published in prior attempt: "${topic.name}"`);
        }
        return !alreadyPublished;
      });
      if (genBatch.length === 0) {
        console.log(`All ${beforeGuardCount} topic(s) in this gen batch already published — advancing.`);
        // mark these as completed indices so lastCompletedIndex advances
        for (let k = 0; k < beforeGuardCount; k++) {
          lastCompletedIndex = Math.max(lastCompletedIndex, scanIndex + genStart + k);
        }
        continue;
      }

      console.log(`\n=== Generating batch: ${genBatch.length} topic(s) (parallel=${effectiveBatchSize}) ===`);
      await setActivity(`${liveRecipe ? 'Live generation' : 'Generating'} ${genBatch.length} in parallel: ${genBatch.map(t => t.name).join(', ')}`);

      let batchHadRateLimit = false;
      
      // Pipeline: generate + save/publish in one parallel pass per topic
      let saveResults: Array<{ topic: TopicItem; topicIndex: number; success: boolean; completedPost?: any; failedPost?: any }>;
      if (useBatch) {
        let windowResult: BatchWindowResult;
        try {
          windowResult = await runBatchWindow(
            genBatch,
            scanIndex + genStart,
            (topic, idx) => {
              const originalIdx = topics.findIndex((t) => t.name === topic.name);
              return originalIdx >= 0 ? originalIdx : scanIndex + genStart + idx;
            }
          );
        } catch (batchErr) {
          const msg = batchErr instanceof Error ? batchErr.message : 'Batch mode failed';
          console.error('Batch mode error:', msg);
          const retries = Number((job as any).transient_retries) || 0;
          if (transientAction(msg, retries) === 'retry') {
            console.warn(`Temporary batch error (retry ${retries + 1}/${MAX_TRANSIENT_RETRIES}); topics kept for next pass: ${msg}`);
            await fencedJobUpdate({ transient_retries: retries + 1 });
            (job as any).transient_retries = retries + 1;
            await handOffOrStop(Math.max(scanIndex, lastCompletedIndex + 1));
            return;
          }
          windowResult = {
            kind: 'results',
            results: genBatch.map((topic, idx) => ({
              topic,
              topicIndex: scanIndex + genStart + idx,
              success: false,
              failedPost: { topic: topic.name, error: msg },
            })),
          };
        }
        if (windowResult.kind === 'continue') {
          const saveIndex = Math.max(scanIndex, lastCompletedIndex + 1);
          console.log(`Batch mode: pausing this invocation, saving current_index=${saveIndex} and self-continuing`);
          await handOffOrStop(saveIndex);

          return;
        }
        saveResults = windowResult.results;
        if ((job as any).transient_retries) {
          (job as any).transient_retries = 0;
          await fencedJobUpdate({ transient_retries: 0 });
        }
      } else {
      const pipelinePromises = genBatch.map((topic, idx) => {
        const originalIdx = topics.findIndex(t => t.name === topic.name);
        const topicIndex = liveRecipe ? livePublicationIndex(topics, topic.name, scanIndex + genStart + idx) : scanIndex + genStart + idx;
        // Steady gap between topics so a burst never trips the free limit;
        // widened while cooling off after a refusal.
        const perTopicGap = Date.now() < cooldownUntil ? INTER_TOPIC_DELAY * 4 : (isZaiFree ? INTER_TOPIC_DELAY * 2 : INTER_TOPIC_DELAY);
        const delay = idx * perTopicGap;
        return new Promise<{ topic: TopicItem; topicIndex: number; success: boolean; completedPost?: any; failedPost?: any }>(resolve => {
          setTimeout(async () => {
            const genResult = await processSingleTopic(originalIdx >= 0 ? originalIdx : topicIndex, topic);
            if (genResult.success && genResult.result) {
              const saveResult = await saveAndPublishPost(topicIndex, topic, genResult.result);
              resolve({ topic, topicIndex, ...saveResult });
            } else {
              resolve({
                topic, topicIndex,
                success: false,
                failedPost: { topic: topic.name, error: genResult.error || 'Generation failed' },
              });
            }
          }, delay);
        });
      });
      saveResults = await Promise.all(pipelinePromises);
      }
      
      for (const saveResult of saveResults) {
        if (saveResult.completedPost) {
          // Dedup guard: prevent duplicate entries on job restart
          const alreadyCompleted = completedPosts.some(
            (cp: any) => cp.topic === saveResult.topic.name && !cp.skipped
          );
          if (!alreadyCompleted) {
            completedPosts.push(saveResult.completedPost);
          } else {
            console.log(`Skipping duplicate completedPost for "${saveResult.topic.name}" — recording as skipped`);
            completedPosts.push({ topic: saveResult.topic.name, skipped: true, reason: 'Duplicate topic in input list' });
          }
          const failedCountBefore = failedPosts.length;
          for (let i = failedPosts.length - 1; i >= 0; i--) {
            if (failedPosts[i]?.topic === saveResult.topic.name) failedPosts.splice(i, 1);
          }
          if (failedPosts.length !== failedCountBefore) {
            console.log(`Removing all prior failures for "${saveResult.topic.name}" (succeeded on retry)`);
          }
          const cp = saveResult.completedPost;
          if (cp.published === true || cp.scheduled === true) {
            consecutiveFailures = 0;
            consecutiveRateLimitFailures = 0;
            // Track highest absolute index that was successfully published, so a mid-batch
            // timeout resumes after this topic instead of re-publishing it.
            lastCompletedIndex = Math.max(lastCompletedIndex, saveResult.topicIndex);
          } else if (cp.error) {
            consecutiveFailures++;
            if (isRateLimitError(cp.error)) { consecutiveRateLimitFailures++; batchHadRateLimit = true; }
            else consecutiveRateLimitFailures = 0;
          }
        }
        if (saveResult.failedPost) {
          failedPosts.push(saveResult.failedPost);
          consecutiveFailures++;
          if (isRateLimitError(saveResult.failedPost.error)) { consecutiveRateLimitFailures++; batchHadRateLimit = true; }
          else consecutiveRateLimitFailures = 0;
        }
        
        topicsProcessedThisRun++;

        // Real-time counts update after each topic finishes
        await persistCounts();
        const doneCp = completedPosts.filter((p: any) => !p.skipped).length;
        const doneSk = completedPosts.filter((p: any) => p.skipped).length;
        const doneFa = failedPosts.length;
        const justFinished = saveResult.topic.name;
        const verb = saveResult.failedPost ? 'Failed' : (saveResult.completedPost?.skipped ? 'Skipped' : 'Finished');
        await setActivity(`${verb}: ${justFinished} • ${doneCp} done · ${doneSk} skipped · ${doneFa} failed`);

        const blockErr = String(saveResult.failedPost?.error || saveResult.completedPost?.error || '');
        if (blockErr.startsWith('Paused: WordPress refused')) {
          await fencedJobUpdate({ status: 'paused', error: blockErr, current_activity: blockErr, current_index: saveResult.topicIndex, worker_token: null, lease_expires_at: null });
          return;
        }

        if (consecutiveFailures >= 5) {
          // If all recent failures are rate-limit and we haven't used the cooldown reset yet,
          // wait it out and resume instead of pausing the job.
          if (consecutiveRateLimitFailures >= 5 && !rateLimitCooldownUsed) {
            rateLimitCooldownUsed = true;
            console.log(`5 consecutive rate-limit failures — cooling down ${RATE_LIMIT_COOLDOWN/1000}s before resuming (one-time per run)...`);
            await new Promise(r => setTimeout(r, RATE_LIMIT_COOLDOWN));
            consecutiveFailures = 0;
            consecutiveRateLimitFailures = 0;
            continue;
          }

          const allRateLimit = consecutiveRateLimitFailures >= 5;
          const pauseIndex = saveResult.topicIndex + 1;
          const pauseMsg = allRateLimit
            ? 'Paused: AI Gateway rate limits exceeded repeatedly. Wait a few minutes and click Restart.'
            : 'Paused: 5 consecutive non-rate-limit failures. Check API credentials, WordPress, or template.';
          console.log(`Auto-pausing job ${jobId}: ${consecutiveFailures} consecutive failures (rateLimit=${consecutiveRateLimitFailures}) at index ${pauseIndex}`);
          await fencedJobUpdate({
              status: 'paused',
              current_index: pauseIndex,
              completed_posts: completedPosts,
              failed_posts: failedPosts,
              error: pauseMsg,
              updated_at: new Date().toISOString(),
              worker_token: null,
              lease_expires_at: null,
            });
          return;
        }
      }

      // Adaptive concurrency: step down one rung on a rate limit and hold there
      // for a cooldown window; step back up only after N consecutive clean batches.
      if (!useBatch) {
        if (batchHadRateLimit) {
          cleanBatchStreak = 0;
          cooldownUntil = Date.now() + COOLDOWN_MS;
          if (ladderIndex > 0) {
            ladderIndex--;
            console.log(`Rate limit hit — stepping parallelism down to ${CONCURRENCY_LADDER[ladderIndex]}${COOLDOWN_MS ? ` (holding ${COOLDOWN_MS / 1000}s)` : ''}`);
          }
        } else {
          cleanBatchStreak++;
          const ceilingIndex = Math.max(0, CONCURRENCY_LADDER.indexOf(providerCeiling));
          const coolingDown = Date.now() < cooldownUntil;
          if (!coolingDown && cleanBatchStreak >= CLEAN_BATCHES_TO_STEP_UP && ladderIndex < ceilingIndex) {
            ladderIndex++;
            cleanBatchStreak = 0;
            console.log(`${CLEAN_BATCHES_TO_STEP_UP} clean batches — stepping parallelism up to ${CONCURRENCY_LADDER[ladderIndex]}`);
          } else if (coolingDown) {
            console.log(`Cooling off after a rate limit — holding parallelism at ${CONCURRENCY_LADDER[ladderIndex]}`);
          }
        }
      }

      // Adaptive cooldown: only sleep between batches if the just-finished batch had a rate-limit hit.
      // Healthy batches continue immediately to save wall time.
      if (batchHadRateLimit && template.type !== 'joke' && genStart + effectiveBatchSize < nonDuplicateTopics.length) {
        console.log(`Inter-batch cooldown ${INTER_BATCH_DELAY}ms (previous batch had rate-limit hit)`);
        await new Promise(r => setTimeout(r, INTER_BATCH_DELAY));
      } else if (template.type === 'joke' && effectiveInterBatchDelay > 0 && genStart + effectiveBatchSize < nonDuplicateTopics.length) {
        await new Promise(r => setTimeout(r, effectiveInterBatchDelay));
      }

    }

    // Update progress after processing the full scan batch
    if (isDI) {
      const firstUnhandled = liveRecipe ? nextLiveIndex() : firstUnhandledTopicIndex(topics, completedPosts, failedPosts);
      if (firstUnhandled < scanEnd) {
        await handOffOrStop(firstUnhandled, 'Continuing remaining topics without skipping unpaid or saved results');
        return;
      }
    }
    scanIndex = scanEnd;
    
    await fencedJobUpdate({
        current_index: scanEnd,
        completed_posts: completedPosts,
        failed_posts: failedPosts,
        updated_at: new Date().toISOString(),
      });
    
    console.log(`Scan batch complete. Processed up to ${scanEnd}/${topics.length} topics total.`);
  }
  
  // Mark job as completed - ATOMIC: only if still running (prevents overwriting if another instance already completed)
  if (isDI) {
    const firstUnhandled = firstUnhandledTopicIndex(topics, completedPosts, failedPosts);
    if (firstUnhandled < topics.length) {
      await handOffOrStop(firstUnhandled, liveRecipe ? 'Live recipes continuing; already-paid topics awaiting batch results' : 'Recovering remaining topics before completing the run');
      return;
    }
  }
  try {
    const { data: completionResult } = await fencedJobUpdate({
        status: 'completed',
        current_index: topics.length,
        completed_posts: completedPosts,
        failed_posts: failedPosts,
        current_activity: null,
        worker_token: null,
        lease_expires_at: null,
      })
      .eq('status', 'running') // Only complete if WE are still the owner
      .select('id')
      .maybeSingle();
    
    if (completionResult) {
      console.log(`Job ${jobId} completed! Generated ${completedPosts.length} posts, ${failedPosts.length} failed`);
    } else {
      console.log(`Job ${jobId} was already completed/cancelled by another process, skipping completion update`);
    }
  } catch (finalError) {
    console.error('Failed to mark job as completed:', finalError);
  }
}

// Add shutdown handler to log when function is shutting down
addEventListener('beforeunload', (ev: any) => {
  console.log('Function shutdown triggered:', ev.detail?.reason || 'unknown reason');
});

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  const body = await req.json().catch(() => ({}));
  const jobId = body?.jobId;
  const isWatchdog = body?.watchdog === true && !jobId;

  // Auth guard: signed-in users/service role may start jobs. The public app key
  // may only trigger the idempotent watchdog path and can never select a job.
  const authHeader = req.headers.get('Authorization');
  if (!isWatchdog && (!authHeader || !authHeader.toLowerCase().startsWith('bearer '))) {
    return new Response(
      JSON.stringify({ success: false, error: 'Unauthorized' }),
      { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
  if (!isWatchdog && authHeader) {
    const token = authHeader.slice(7).trim();
    const serviceKeyEnv = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!serviceKeyEnv || token !== serviceKeyEnv) {
      const authClient = createClient(
        Deno.env.get('SUPABASE_URL')!,
        Deno.env.get('SUPABASE_ANON_KEY')!,
      );
      const { data, error } = await authClient.auth.getUser(token);
      if (error || !data?.user) {
        return new Response(
          JSON.stringify({ success: false, error: 'Unauthorized' }),
          { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
    }
  }



  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
    
    if (!supabaseUrl || !serviceRoleKey || !anonKey) {
      throw new Error('Missing Supabase configuration');
    }
    
    // Create a service client to check for stuck jobs
    const supabase = createClient(supabaseUrl, serviceRoleKey);
    
    // Only the independent watchdog recovers jobs. Direct starts and self-
    // continuations must not recursively spawn a competing recovery request.
    if (shouldRunRecovery(jobId)) {
      EdgeRuntime.waitUntil(recoverStuckJobs(supabase, supabaseUrl, anonKey));
    }
    
    if (jobId) {
      console.log(`Received bulk generation request for job: ${jobId}`);
      // Start background processing for the requested job
      EdgeRuntime.waitUntil(processJob(jobId, supabaseUrl, serviceRoleKey, anonKey));
    } else {
      console.log('Health check / stuck job recovery invocation (no jobId)');
    }
    
    return new Response(
      JSON.stringify({ success: true, message: jobId ? 'Bulk generation started in background' : 'Stuck job recovery triggered' }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('Error in bulk-generate:', error);
    return new Response(
      JSON.stringify({ success: false, error: error instanceof Error ? error.message : 'Unknown error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
