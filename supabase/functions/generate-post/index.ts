import { DI_VISION_CHAIN, DI_VISION_PRIMARY, parseVisionJson } from './vision-chain.ts';
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { recipeImageQueries, recipeSubjectNoun } from './recipe-image-queries.ts';
import { AsyncLocalStorage } from 'node:async_hooks';
import { l27ChunkSize, ECONOMY_PROSE, economyModel, economyTokenLimit, economyPrompts, economyRows, economyCriteria, economyProseFor, ECONOMY_PROSE_TURBO, l27BatchPrompt, l27RepairLabel, type L27BatchPrompt, isL27Lite, liteCombinedPrompt, LITE_FACTS_MAX, L27_MIN_PRODUCTS, extrasShort, BRIEF_FACTS_MAX, needsBatchRepair, descriptionLengthOk } from './listicle-economy.ts';
import { spreadParagraphs, stepLinesHtml, wordCount, flattenSteps } from './recipe-spacing.ts';
import { resolveDeepinfraLiveModel, deepinfraLiveError } from './deepinfra-live.ts';
import { liveRecipeCardModel } from '../_shared/recipe-live-mode.ts';
import { infolistImageQueries, hostMatchesItem, ogImageFromHtml, rankItemCandidates, itemVisionPrompt, bannerFileName, ITEM_TRUSTED_SCORE, type ItemImageCandidate } from './infolist-images.ts';
import { infolistNamesPrompt, parseInfolistNames, splitInfolistNames, infolistChunkPrompt, mergeInfolistChunks } from './infolist-chunks.ts';
import { needsListicleRepair, LISTICLE_LLAMA, isListicleLlamaOnly, isListicleMistralOnly, isListicleLlamaQwen, LISTICLE_QWEN, isListicleDeepSeekOnly, resolveListicleModel, listicleRepairModel } from './listicle-models.ts';
import { l27FallbackQueries, l27KeepProduct, L27_POOL_GOAL } from './l27-search.ts';
import { pickTop3ByReviews, pickTop3ByReviewOrder, top3AmazonQuery, top3BroaderQueries, pickTop3ByAmazonOrder, audienceGender, productConflictsAudience, audienceAge, productConflictsAge, nameFromAmazonTitle, acceptProductName, acceptLooseProductName, productNameKey, buildTop3Section, buildTop3ProductBlock, amazonButtonStyle, top3FontStyle, buildExtrasPrompt, parseExtras, stripIntroPreamble, isRefusalDescription, chunkIndexes, TOP3_DESC_CHUNK, productFactSheet, itemTypeWord, descriptionDrifts, isFillerOnlyName, isVagueProductName, properCaseName, nameMatchesDescription, factFallbackName, copiesAmazonWording, copiedPhrases, moreHeading, listOrderTopLast } from './listicle-top3.ts';
import { brandPalette, build2027Card, toBlocks2027, pickDealItems, renderDealsBox, renderCriteriaBox, buildCriteriaPrompt, cleanCriteria, fallbackCriteria, build2027FilterBar, build2027Styles, build2027Script, buildCategoryPrompt, parseCategories, normalizeCategory, l27ItemCount, PRICE_BANDS, priceBandOf, pickByPriceBands, giftIdeasHeading } from './listicle-2027.ts';
import { createClient as createAuthClient } from "https://esm.sh/@supabase/supabase-js@2";
import { scoreResearch, groundingReport } from "../_shared/grounding.ts";
import { creatorsConfigured, creatorsSearch } from "../_shared/amazon-creators.ts";
import { creatorInventoryForJob, fetchCampaignPicks, stillActiveCreatorIds } from './creator-inventory.ts';
import { mergeCreatorFirst } from './creator-picks.ts';
import { creatorAffiliateUrl } from '../_shared/creator-links.ts';

const BUILD_TAG = 'v2026-09-09-grounding-gate';

// ===== Mistral batch mode (50% pricing) =====
// 'prepare'  : run all research/bio/image work live, capture the three writer
//              prompts instead of sending them, return them for batch upload.
// 'assemble' : re-run with the captured research context restored from cache and
//              the writer texts supplied from the batch output — zero paid
//              research calls, zero live writer calls.
export type BatchPreparedContext = {
  research?: string;
  headingFigure?: string;
  isUnknownNetWorth?: boolean;
  bioCascade?: { data: Record<string, string>; sources: Record<string, string>; sufficient: boolean; diag: Record<string, unknown> };
  bioFinal?: Record<string, string>;
  image?: { url: string; alternates: string[]; diag: unknown };
  youtube?: string;
  searloCalls?: number;
  subjectClass?: SubjectClass;
  l27?: { products: any[]; chunkSize?: number };
  l27RepairsDone?: boolean;
};
type BatchCapturedPrompt = {
  label: string;
  prompt: string;
  strictUserPrompt: boolean;
  systemPrompt: string | null;
  jsonMode: boolean;
  model: string | null;
};
const BATCH_WRITER_LABELS = new Set(['article', 'intro', 'section2']);
const BATCH_PLACEHOLDER = 'Batch mode placeholder sentence one. Batch mode placeholder sentence two. Batch mode placeholder sentence three.';
let batchMode: 'off' | 'prepare' | 'assemble' = 'off';
let batchPrepared: BatchPreparedContext = {};
let batchPrompts: BatchCapturedPrompt[] = [];
let batchTexts: Record<string, string> = {};
function resetBatchState(mode: unknown, prepared: unknown, texts: unknown, scopedOnly = false) {
  batchMode = mode === 'prepare' ? 'prepare' : mode === 'assemble' ? 'assemble' : 'off';
  batchPrepared = (batchMode === 'assemble' && prepared && typeof prepared === 'object')
    ? { ...(prepared as BatchPreparedContext) }
    : {};
  batchTexts = (batchMode === 'assemble' && texts && typeof texts === 'object')
    ? { ...(texts as Record<string, string>) }
    : {};
  batchPrompts = [];
  const ctx = l27Als.getStore();
  if (ctx) { ctx.mode = batchMode; ctx.prepared = { ...batchPrepared }; ctx.texts = { ...batchTexts }; ctx.queue = []; }
  // Listicle 2027 batch state lives only in the request scope, so concurrent requests never see it.
  if (scopedOnly) { batchMode = 'off'; batchPrepared = {}; batchTexts = {}; }
}
// Listicle 2027 batch assemble: texts come from the DeepInfra batch; failed items queue one batch repair round, never live calls.
// Request-scoped: one isolate can serve concurrent requests, and module globals leaked repair prompts between them.
type L27Ctx = { mode: 'off' | 'prepare' | 'assemble'; prepared: BatchPreparedContext; texts: Record<string, string>; queue: L27BatchPrompt[]; prose?: string; lite?: boolean };
const l27Als = new AsyncLocalStorage<L27Ctx>();
const l27Ctx = (): L27Ctx => l27Als.getStore() || { mode: 'off', prepared: {}, texts: {}, queue: [] };
const runL27Scoped = (req: Request) => l27Als.run({ mode: 'off', prepared: {}, texts: {}, queue: [] }, () => handleRequest(req));
const l27Prose = () => l27Ctx().prose || ECONOMY_PROSE;
const isL27BatchAssemble = () => l27Ctx().mode === 'assemble' && !!l27Ctx().prepared.l27;

// Shared regex: any heading matching these tokens is treated as a per-year /
// per-project earnings section and is EXEMPT from the total-net-worth
// normalization rule. Used by both the intermediate post-processor and the
// final HTML sanitizer.
const EARNINGS_HEADING_RE = /yearly|annual|salary|earnings|per\s*(?:year|film|movie|episode|project|show|match|season|fight)|income/i;

// Hardened prompt instruction appended whenever a headingFigure is known.
// Tells the AI to (a) use the exact figure for total net worth mentions, and
// (b) NEVER reference total net worth inside earnings/salary/per-year sections.
function buildNetWorthPromptRule(headingFigure: string): string {
  return `\n\nIMPORTANT — Net worth figure rule:
• The total net worth is exactly ${headingFigure}. Use this exact figure wherever you mention total / overall / cumulative net worth.
• In ANY section whose heading mentions "Yearly Earnings", "Annual Salary", "Income in <year>", "Per Film / Per Project / Per Episode / Per Match", "Endorsements", "Brand Deals", or any other per-year / per-project figure:
   – Do NOT quote, restate, or reference the total net worth figure (${headingFigure}).
   – Write ONLY about the realistic annual / per-project dollar amount for that specific income stream.
   – Do not use the phrase "net worth" anywhere inside these sections.`;
}
console.log(`generate-post BUILD=${BUILD_TAG} (module load)`);

// ============================================================================
// Children-field formatter (general — applies to every subject).
// Renders "N - Name1 (Son) & Name2 (Daughter) & Name3 (Child)" with proper
// English serial joining. Returns "" when no entries (caller decides what to
// show — typically "Not publicly disclosed" via the glance fallback).
// ============================================================================
type ChildGender = 'Son' | 'Daughter' | 'Child';
function formatChildrenDisplay(entries: Array<{ name: string; gender: ChildGender }>): string {
  const cleaned = entries
    .filter(e => e && e.name && e.name.trim().length > 0)
    .map(e => ({ name: e.name.trim().replace(/\s+/g, ' '), gender: (e.gender || 'Child') as ChildGender }));
  // De-dupe by name (case-insensitive), preserving order
  const seen = new Set<string>();
  const uniq = cleaned.filter(e => {
    const k = e.name.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  if (uniq.length === 0) return '';
  const labeled = uniq.map(e => `${e.name} (${e.gender})`);
  let joined: string;
  if (labeled.length === 1) joined = labeled[0];
  else if (labeled.length === 2) joined = `${labeled[0]} & ${labeled[1]}`;
  else joined = `${labeled.slice(0, -1).join(', ')} & ${labeled[labeled.length - 1]}`;
  return `${uniq.length} - ${joined}`;
}

// Detect whether a string is already in the canonical "N - Name (Gender)" form.
function isFormattedChildrenString(s: string): boolean {
  if (!s) return false;
  return /^\d+\s+-\s+.+\((?:Son|Daughter|Child)\)/.test(s.trim());
}

// Best-effort upgrade of a raw children string (e.g. "Jaycee Chan, Etta Ng")
// into the canonical format with gender = Child for each entry. Used as the
// last-mile renderer when an upstream resolver gave us a list of names but
// no structured gender data.
function coerceChildrenStringToDisplay(raw: string): string {
  const v = (raw || '').trim();
  if (!v) return '';
  if (isFormattedChildrenString(v)) return v;
  if (/^unknown$/i.test(v)) return '';
  // "3 (incl. A, B)" / "3 (A, B)" / "3 including A, B" forms → keep count + names.
  const legacyM = v.match(/^(\d+)\s*(?:\(\s*(?:incl\.?|including)?\s*([^)]+)\)|\s*(?:incl\.?|including)\s+(.+))\s*$/i);
  if (legacyM) {
    const count = parseInt(legacyM[1], 10);
    const namesRaw = (legacyM[2] || legacyM[3] || '');
    const names = namesRaw.split(/\s*,\s*|\s+and\s+|\s*&\s*/i).map(s => s.trim()).filter(Boolean);
    const looksNameLegacy = (s: string) => /^[A-Z][A-Za-z'’\-]+(?:\s+[A-Z][A-Za-z'’\-\.]+)*$/.test(s);
    const entries = names.filter(looksNameLegacy).slice(0, Math.max(count, 1)).map(n => ({ name: n, gender: 'Child' as ChildGender }));
    const formatted = formatChildrenDisplay(entries);
    if (formatted) return formatted;
    if (count > 0) return String(count);
  }
  // Pure integer "2" → no names to render; let caller fall back.
  if (/^\d+$/.test(v)) return '';

  // Comma / "and" separated name list
  const tokens = v.split(/\s*,\s*|\s+and\s+|\s*&\s*/i).map(s => s.trim()).filter(Boolean);
  // Filter out obvious non-names (single word, lowercase, status phrases)
  const looksName = (s: string) => /^[A-Z][A-Za-z'’\-]+(?:\s+[A-Z][A-Za-z'’\-\.]+)+$/.test(s);
  const names = tokens.filter(looksName);
  if (names.length === 0) return '';
  return formatChildrenDisplay(names.map(n => ({ name: n, gender: 'Child' as ChildGender })));
}

// ============================================================================
// Parents-field formatter (general — applies to every subject).
// Renders "Father Name (Father) & Mother Name (Mother)" or single labels.
// ============================================================================
function formatParentsDisplay(p: { father?: string; mother?: string }): string {
  const f = (p.father || '').trim().replace(/\s+/g, ' ');
  const m = (p.mother || '').trim().replace(/\s+/g, ' ');
  if (f && m) return `${f} (Father) & ${m} (Mother)`;
  if (f) return `${f} (Father)`;
  if (m) return `${m} (Mother)`;
  return '';
}

// Detect canonical form "X (Father)" / "Y (Mother)" / both.
function isFormattedParentsString(s: string): boolean {
  if (!s) return false;
  return /\((?:Father|Mother|Parent)\)/.test(s);
}

// Upgrade a legacy comma-joined parents string ("William Mebarak, Nidia Ripoll")
// into the canonical labeled form. When only one name is present and gender is
// unknown, render "Name (Parent)".
function coerceParentsStringToDisplay(raw: string): string {
  const v = (raw || '').trim();
  if (!v || /^unknown$/i.test(v)) return '';
  if (isFormattedParentsString(v)) return v;
  const tokens = v.split(/\s*,\s*|\s+and\s+|\s*&\s*/i).map(s => s.trim()).filter(Boolean);
  const looksName = (s: string) => /^[A-Z][A-Za-z'’\-]+(?:\s+[A-Z][A-Za-z'’\-\.]+)+$/.test(s);
  const names = tokens.filter(looksName);
  if (names.length === 0) return '';
  if (names.length === 1) return `${names[0]} (Parent)`;
  // Assume convention "father, mother" (matches our internal joining order).
  return formatParentsDisplay({ father: names[0], mother: names[1] });
}

// ============================================================================
// Partners-field formatter (general — for subjects with no formal marriages).
// Renders "Name1 (YYYY–YYYY), Name2 (YYYY–Present) & Name3 (Never Married)"
// with a trailing " (Never Married)" tag on the whole list.
// ============================================================================
function formatPartnersDisplay(
  partners: Array<{ name: string; start?: string; end?: string }>
): string {
  const cleaned = partners
    .filter(p => p && p.name && p.name.trim().length > 0)
    .map(p => ({
      name: p.name.trim().replace(/\s+/g, ' '),
      start: (p.start || '').trim(),
      end: (p.end || '').trim(),
    }));
  const seen = new Set<string>();
  const uniq = cleaned.filter(p => {
    const k = p.name.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  if (uniq.length === 0) return '';
  const labeled = uniq.map(p => {
    if (p.start && p.end) return `${p.name} (${p.start}–${p.end})`;
    if (p.start) return `${p.name} (${p.start}–Present)`;
    if (p.end) return `${p.name} (–${p.end})`;
    return p.name;
  });
  let joined: string;
  if (labeled.length === 1) joined = labeled[0];
  else if (labeled.length === 2) joined = `${labeled[0]} & ${labeled[1]}`;
  else joined = `${labeled.slice(0, -1).join(', ')} & ${labeled[labeled.length - 1]}`;
  return `${joined} (Never Married)`;
}

// Canonical-form recognisers. Values THIS pipeline formatted must never be
// deleted by the free-text validators further down (that self-inflicted
// mismatch is what blanked Shakira's children and partner rows).
// Free year backfill: when the spouse row holds bare names (no marriage years),
// read "Name (m. YYYY–YYYY)" out of the subject's Wikipedia infobox and merge the
// years in. Wikipedia is free, so this never costs a search credit.
async function backfillSpouseYears(subjectName: string, current: string): Promise<string> {
  const names = (current || '')
    .split(/\s*,\s*|\s+and\s+|\s*&\s*/i)
    .map(n => n.trim())
    .filter(n => n && !/\(/.test(n));
  if (names.length === 0 || !subjectName) return current;
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    const r = await fetch(`https://en.wikipedia.org/wiki/${encodeURIComponent(subjectName.replace(/\s+/g, '_'))}`, {
      signal: ctl.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CineNetWorthBot/1.0)' },
    });
    clearTimeout(timer);
    if (!r.ok) return current;
    const html = await r.text();
    const pairRe = /<a\b[^>]*>([^<]+)<\/a>[^<]*(?:<small>)?\s*\(\s*m\.?\s*([0-9]{4})\s*[\u2013\-\u2014]\s*(present|[0-9]{4})\s*\)/gi;
    const years = new Map<string, string>();
    let m: RegExpExecArray | null;
    while ((m = pairRe.exec(html)) !== null) {
      const nm = m[1].trim();
      if (nm) years.set(nm.toLowerCase(), `${m[2]}\u2013${m[3].toLowerCase() === 'present' ? 'present' : m[3]}`);
    }
    if (years.size === 0) return current;
    const out = names.map(n => {
      const y = years.get(n.toLowerCase());
      return y ? `${n} (m. ${y})` : n;
    });
    const joined = out.join(', ');
    if (joined !== current) console.log(`Spouse years backfilled from Wikipedia: "${current}" -> "${joined}"`);
    return joined;
  } catch {
    return current;
  }
}

function isFormattedPartnersString(s: string): boolean {
  if (!s) return false;
  const v = s.trim();
  return /\((?:m\.\s*)?\d{4}\s*[–-]\s*(?:\d{4}|present)\)/i.test(v) || /\(Never Married\)\s*$/i.test(v);
}
function isCanonicalFamilyValue(kind: 'spouse' | 'children' | 'parents', v: string): boolean {
  const s = (v || '').trim();
  if (!s) return false;
  if (kind === 'children') return isFormattedChildrenString(s);
  if (kind === 'parents') return isFormattedParentsString(s);
  return isFormattedPartnersString(s);
}

// Per-field reasons for an empty At-a-Glance row, surfaced in posts.bio_diag.
const bioFieldReasons: Record<string, string> = {};
function noteBioReason(field: string, reason: string) { bioFieldReasons[field] = reason; }






const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// ============================================================================
// Live progress reporter — when invoked from bulk-generate, every meaningful
// step (AI call, Searlo call, image search, etc.) pushes a line into the
// bulk_generation_jobs.current_activity column so the UI can show real-time,
// multi-line progress for the topic currently being generated.
// ============================================================================
let currentJobId: string | null = null;
let currentTopic: string | null = null;
let activityBuffer: string[] = [];
const ACTIVITY_MAX_LINES = 6;
let lastPingAt = 0;
let pendingPing: number | null = null;
function resetProgress(jobId: string | null, topic: string | null) {
  currentJobId = jobId || null;
  currentTopic = topic || null;
  activityBuffer = [];
  lastPingAt = 0;
  if (pendingPing) { clearTimeout(pendingPing); pendingPing = null; }
}
function flushProgress(): Promise<void> {
  if (!currentJobId) return Promise.resolve();
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) return Promise.resolve();
  const body = JSON.stringify({
    current_activity: activityBuffer.join('\n'),
    updated_at: new Date().toISOString(),
  });
  lastPingAt = Date.now();
  return fetch(`${supabaseUrl}/rest/v1/bulk_generation_jobs?id=eq.${currentJobId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      Prefer: 'return=minimal',
    },
    body,
  }).then(() => undefined).catch(() => undefined);
}

// ===== Persistent bio-fact cache (public.bio_facts) =====
// Family fields (parents / children / spouse) are resolved from flaky external
// sources. Once a value is confirmed we remember it so a later lookup failure
// can never regress the At-a-Glance row back to "Not publicly disclosed".
const BIO_CACHE_FIELDS = ['fullName','birthDate','birthPlace','nationality','height','profession','gender','spouse','partner','children','parents'];

function bioSubjectKey(name: string): string {
  return String(name || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-+|-+$)/g, '');
}

function bioCacheRest(): { url: string; key: string } | null {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return null;
  return { url, key };
}

// Junk guard for the facts cache: a single short all-lowercase fragment (e.g.
// "an", "the", "his wife") is a scrape artifact, never a real value. Never read
// or write these — a poisoned cache row otherwise regresses every future run.
function isJunkBioFact(field: string, value: string): boolean {
  const v = String(value || '').trim();
  if (!v) return true;
  if (field === 'children' && /^[1-9]\d*$/.test(v)) return false;
  if (v.length < 3) return true;

  const NAME_FIELDS = ['fullName', 'spouse', 'partner', 'children', 'parents', 'birthPlace', 'nationality'];
  if (!NAME_FIELDS.includes(field)) return false;
  if (field === 'children' && /^\d/.test(v)) return false;
  // Must contain at least one capitalised word (a person/place name).
  if (!/[A-Z][a-z]{1,}/.test(v)) return true;
  const words = v.split(/\s+/).filter(Boolean);
  if (words.length === 1 && v.length < 4) return true;
  if (/^(?:his|her|the|and|an|a|of|is|was|with|to|not|none|n\/a|null|undefined)$/i.test(v)) return true;

  const PEOPLE_FIELDS = ['fullName', 'spouse', 'partner', 'parents', 'children'];
  if (PEOPLE_FIELDS.includes(field)) {
    // Sentence fragments scraped from prose: a dangling preposition/conjunction at
    // either end ("Mimi Rogers From", "and Nicole Kidman").
    if (/(?:^|\s)(?:from|and|with|for|of|in|on|at|to|but|who|whom|while|after|before|since|until|as|by)\s*$/i.test(v)) return true;
    if (/^(?:from|and|with|for|of|in|on|at|to|but|who|whom|while|after|before|since|until|as|by)\s+/i.test(v)) return true;
    // Prose leftovers.
    if (/\b(?:married|divorced|dated|separated|according to|reportedly|his wife|her husband|net worth)\b/i.test(v) && field !== 'spouse' && field !== 'partner') return true;
  }
  if (field === 'fullName') {
    // A work's title, not a person: colon subtitle, quotes, or far too long.
    if (/[:|–—]/.test(v)) return true;
    if (/["“”()\[\]]/.test(v)) return true;
    if (v.length > 60) return true;
    if (words.length > 6) return true;
    if (/\b(the|a|an|all|world|stage|story|movie|film|documentary|series|season|episode|biography|interview|show)\b/i.test(v)) return true;
  }
  return false;
}

async function loadBioFacts(name: string): Promise<Record<string, { value: string; source: string }>> {

  const cfg = bioCacheRest();
  const out: Record<string, { value: string; source: string }> = {};
  if (!cfg) return out;
  const key = bioSubjectKey(name);
  if (!key) return out;
  try {
    const r = await fetch(`${cfg.url}/rest/v1/bio_facts?subject_key=eq.${encodeURIComponent(key)}&select=field,value,source`, {
      headers: { apikey: cfg.key, Authorization: `Bearer ${cfg.key}` },
    });
    if (!r.ok) { console.log(`bio_facts load: status=${r.status}`); return out; }
    const rows = await r.json();
    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (row?.field && row?.value) {
          const fv = String(row.value);
          if (isJunkBioFact(String(row.field), fv)) {
            console.log(`bio_facts load: ignored junk cached ${row.field}="${fv}"`);
            continue;
          }
          out[row.field] = { value: fv, source: String(row.source || 'cache') };
        }

      }
    }
    console.log(`bio_facts load: subject="${name}" cachedFields=[${Object.keys(out).join(',')}]`);
  } catch (e) {
    console.log('bio_facts load error:', e instanceof Error ? e.message : e);
  }
  return out;
}

async function saveBioFacts(name: string, data: Record<string, string>, sources: Record<string, string>): Promise<void> {
  const cfg = bioCacheRest();
  if (!cfg) return;
  const key = bioSubjectKey(name);
  if (!key) return;
  const rows = BIO_CACHE_FIELDS
    .filter(f => {
      const v = (data[f] || '').trim();
      if (!v || /^unknown$/i.test(v)) return false;
      if (isJunkBioFact(f, v)) {
        console.log(`bio_facts save: skipped junk ${f}="${v}"`);
        return false;
      }
      return true;

    })
    .map(f => ({
      subject_key: key,
      subject_name: name,
      field: f,
      value: (data[f] || '').trim(),
      source: sources[f] || 'unknown',
      updated_at: new Date().toISOString(),
    }));
  if (!rows.length) return;
  try {
    const r = await fetch(`${cfg.url}/rest/v1/bio_facts?on_conflict=subject_key,field`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: cfg.key,
        Authorization: `Bearer ${cfg.key}`,
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify(rows),
    });
    if (!r.ok) console.log(`bio_facts save: status=${r.status} ${(await r.text()).slice(0, 160)}`);
    else console.log(`bio_facts save: subject="${name}" fields=[${rows.map(x => x.field).join(',')}]`);
  } catch (e) {
    console.log('bio_facts save error:', e instanceof Error ? e.message : e);
  }
}

function progress(line: string) {
  try {
    const prefix = currentTopic ? `[${currentTopic}] ` : '';
    const stamp = new Date().toISOString().slice(11, 19);
    const entry = `${stamp} • ${prefix}${line}`;
    activityBuffer.push(entry);
    if (activityBuffer.length > ACTIVITY_MAX_LINES) activityBuffer.shift();
    console.log(`PROGRESS ${entry}`);
    if (!currentJobId) return;
    const now = Date.now();
    if (now - lastPingAt > 600) {
      flushProgress();
    } else if (!pendingPing) {
      pendingPing = setTimeout(() => { pendingPing = null; flushProgress(); }, 700) as unknown as number;
    }
  } catch { /* never let progress break generation */ }
}

// Order-preserving concurrency limiter — runs at most `limit` tasks in flight,
// returns results in input order. Used to throttle Mistral product calls and
// avoid the 429 stampede that drops products.
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIdx = 0;
  const workers: Promise<void>[] = [];
  const worker = async () => {
    while (true) {
      const i = nextIdx++;
      if (i >= items.length) return;
      results[i] = await fn(items[i], i);
    }
  };
  const n = Math.min(Math.max(1, limit), items.length);
  for (let k = 0; k < n; k++) workers.push(worker());
  await Promise.all(workers);
  return results;
}
const MAX_CONCURRENT_PRODUCT_AI = 2;

interface AmazonProduct {
  asin: string;
  title: string;
  imageUrl: string;
  detailPageUrl: string;
  price: string;
  features: string[];
  isPrime: boolean;
  rating?: number;
  reviewCount?: number;
  brand?: string;
  productGroup?: string;
  color?: string;
  size?: string;
  unitCount?: number;
  deal?: { badge?: string; endTime?: string; savingsPct?: number };
  creatorProductId?: string;
  creatorCommission?: number;
}

interface GenerateRequest {
  siteUrl?: string;
  conclusionPrompt?: string;
  existingProducts?: { asin: string; title: string; imageUrl: string; features?: string[] }[];
  topic: string;
  keywords: string[];
  itemCount: number;
  introPrompt: string;
  productPrompt: string;
  contentPrompt?: string; // For article/recipe type templates
  section1Prompt?: string; // For article/recipe type - e.g. YouTube links
  section2Prompt?: string; // For article/recipe type - e.g. FAQs
  headingPrompt?: string; // For article type - AI-generated heading (e.g. net worth figure)
  recipePrompt?: string; // For recipe type - structured recipe JSON generation
  templateType?: string; // 'listicle' | 'howto' | 'review' | 'comparison' | 'article' | 'recipe' | 'infolist'
  tone: string;
  includeImages: boolean;
  includeAffiliateLinks: boolean;
  amazonAffiliateTag?: string; // Site-specific Amazon affiliate tag
  aiProvider?: string; // 'mistral' | 'claude' | 'deepseek' | 'openai' | ...
  aiModel?: string;
  factsModel?: string; // Model for the four fact-extraction helper calls. Defaults to mistral-large-2512.
  openaiApiKeys?: string[]; // List of OpenAI keys to rotate through (used when aiProvider === 'openai')
  customTopImageUrl?: string; // Custom top image for infolist template
  jokePrompt?: string; // For joke type - looped joke generation prompt
  useResearch?: boolean; // When true, run Searlo Google-scrape research + bio cascade for lesser-known subjects. Default false.
  batchMode?: 'prepare' | 'assemble'; // Mistral batch mode phase (see resetBatchState)
  batchPrepared?: BatchPreparedContext; // Research/bio/image context captured during 'prepare'
  batchTexts?: Record<string, string>; // Writer texts returned by the Mistral batch job
  precomputed?: { blogIntro?: string; recipe?: any; faq?: string; conclusion?: string }; // DeepInfra batch output (recipe template)
  jobId?: string; // Optional bulk_generation_jobs.id — when present, real-time progress lines are written back to current_activity.
  prioritizeCreator?: boolean;
}

function normalizeProductTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Deduplicate products strictly by ASIN + normalized title
function deduplicateProducts(products: AmazonProduct[]): AmazonProduct[] {
  const seenAsins = new Set<string>();
  const seenTitles = new Set<string>();
  const unique: AmazonProduct[] = [];

  for (const product of products) {
    const asin = (product.asin || '').trim().toUpperCase();
    const normalizedTitle = normalizeProductTitle(product.title || '');

    if (!asin || seenAsins.has(asin)) continue;
    if (normalizedTitle && seenTitles.has(normalizedTitle)) continue;

    seenAsins.add(asin);
    if (normalizedTitle) seenTitles.add(normalizedTitle);
    unique.push({ ...product, asin });
  }

  return unique;
}

async function searchAmazon(
  query: string,
  itemCount: number,
  customTag?: string,
  searchIndex: string = 'All',
  itemPage: number = 1,
  sortBy?: string,
  priceRange?: { minPrice?: number; maxPrice?: number }
): Promise<AmazonProduct[]> {
  const accessKey = Deno.env.get('AMAZON_ACCESS_KEY');
  const secretKey = Deno.env.get('AMAZON_SECRET_KEY');
  const defaultTag = Deno.env.get('AMAZON_PARTNER_TAG');
  
  const partnerTag = customTag || defaultTag;

  if (partnerTag && creatorsConfigured()) {
    const safeIdx = safeSearchIndex(searchIndex);
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const r = await creatorsSearch({ keywords: query, partnerTag, itemCount, itemPage, searchIndex: safeIdx, sortBy, ...(priceRange || {}) });
        if (r.ok) return r.products;
        const blob = JSON.stringify(r.data || '');
        if (r.status === 400 && /searchIndex/i.test(blob) && safeIdx !== 'All') {
          return await searchAmazon(query, itemCount, customTag, 'All', itemPage, sortBy, priceRange);
        }
        // Price limits rejected → search without them; callers re-check price locally.
        if (r.status === 400 && priceRange) return await searchAmazon(query, itemCount, customTag, safeIdx, itemPage, sortBy);
        const throttle = r.status === 429 || r.status === 503 || /Throttl|TooManyRequests/i.test(blob);
        console.error(`Creators API error (attempt ${attempt}, status ${r.status}):`, blob.slice(0, 500));
        if (!throttle) break;
      } catch (e) {
        console.error('Creators API failure:', e);
        break;
      }
      await new Promise(res => setTimeout(res, 1200 * attempt));
    }
    return [];
  }

  if (!accessKey || !secretKey || !partnerTag) {
    console.log('Amazon API credentials not configured, using placeholders');
    return [];
  }

  try {
    async function hmacSha256(key: ArrayBuffer, data: string): Promise<ArrayBuffer> {
      const cryptoKey = await crypto.subtle.importKey(
        "raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
      );
      return await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(data));
    }

    async function getSignatureKey(key: string, dateStamp: string, regionName: string, serviceName: string): Promise<ArrayBuffer> {
      const kDate = await hmacSha256(new TextEncoder().encode("AWS4" + key).buffer as ArrayBuffer, dateStamp);
      const kRegion = await hmacSha256(kDate, regionName);
      const kService = await hmacSha256(kRegion, serviceName);
      return await hmacSha256(kService, "aws4_request");
    }

    function toHex(buffer: ArrayBuffer): string {
      return Array.from(new Uint8Array(buffer)).map(b => b.toString(16).padStart(2, '0')).join('');
    }

    async function sha256(message: string): Promise<string> {
      const msgBuffer = new TextEncoder().encode(message);
      const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
      return toHex(hashBuffer);
    }

    const host = 'webservices.amazon.com';
    const region = 'us-east-1';
    const service = 'ProductAdvertisingAPI';
    const endpoint = `https://${host}/paapi5/searchitems`;

    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.substring(0, 8);

    const payload = JSON.stringify({
      Keywords: query,
      PartnerTag: partnerTag,
      PartnerType: 'Associates',
      Marketplace: 'www.amazon.com',
      Resources: [
        'Images.Primary.Large',
        'ItemInfo.Title',
        'ItemInfo.Features',
        'ItemInfo.ProductInfo',
        'ItemInfo.ByLineInfo',
        'ItemInfo.Classifications',
        'Offers.Listings.Price',
        'Offers.Listings.DeliveryInfo.IsPrimeEligible',
        'CustomerReviews.Count',
        'CustomerReviews.StarRating'
      ],
      SearchIndex: safeSearchIndex(searchIndex),
      ItemCount: Math.min(itemCount, 10),
      ItemPage: Math.max(1, Math.min(itemPage, 10)),
      ...(sortBy ? { SortBy: sortBy } : {}),
      ...(priceRange?.minPrice ? { MinPrice: priceRange.minPrice } : {}),
      ...(priceRange?.maxPrice ? { MaxPrice: priceRange.maxPrice } : {})
    });

    const payloadHash = await sha256(payload);

    const canonicalHeaders = 
      `content-encoding:amz-1.0\n` +
      `content-type:application/json; charset=utf-8\n` +
      `host:${host}\n` +
      `x-amz-date:${amzDate}\n` +
      `x-amz-target:com.amazon.paapi5.v1.ProductAdvertisingAPIv1.SearchItems\n`;

    const signedHeaders = 'content-encoding;content-type;host;x-amz-date;x-amz-target';
    const canonicalRequest = `POST\n/paapi5/searchitems\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;

    const algorithm = 'AWS4-HMAC-SHA256';
    const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
    const canonicalRequestHash = await sha256(canonicalRequest);
    const stringToSign = `${algorithm}\n${amzDate}\n${credentialScope}\n${canonicalRequestHash}`;

    const signingKey = await getSignatureKey(secretKey, dateStamp, region, service);
    const signatureBuffer = await hmacSha256(signingKey, stringToSign);
    const signature = toHex(signatureBuffer);

    const authorizationHeader = 
      `${algorithm} Credential=${accessKey}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

    console.log(`Searching Amazon for: "${query}" in category: ${searchIndex}`);

    // Retry on PA-API throttling (allows ~1 req/sec; bulk runs often hit 429/503).
    const MAX_AMAZON_ATTEMPTS = 3;
    let lastErrPayload: any = null;
    for (let attempt = 1; attempt <= MAX_AMAZON_ATTEMPTS; attempt++) {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Encoding': 'amz-1.0',
          'Host': host,
          'X-Amz-Date': amzDate,
          'X-Amz-Target': 'com.amazon.paapi5.v1.ProductAdvertisingAPIv1.SearchItems',
          'Authorization': authorizationHeader,
        },
        body: payload,
      });

      const data = await response.json();

      if (response.ok) {
        return (data.SearchResult?.Items || []).map((item: any) => ({
          asin: item.ASIN,
          title: item.ItemInfo?.Title?.DisplayValue || 'Unknown Product',
          imageUrl: item.Images?.Primary?.Large?.URL || '',
          detailPageUrl: item.DetailPageURL || '',
          price: item.Offers?.Listings?.[0]?.Price?.DisplayAmount || 'Price not available',
          features: item.ItemInfo?.Features?.DisplayValues || [],
          isPrime: item.Offers?.Listings?.[0]?.DeliveryInfo?.IsPrimeEligible || false,
          rating: Number(item.CustomerReviews?.StarRating?.Value) || undefined,
          reviewCount: Number(item.CustomerReviews?.Count) || undefined,
          brand: item.ItemInfo?.ByLineInfo?.Brand?.DisplayValue || undefined,
          productGroup: item.ItemInfo?.Classifications?.ProductGroup?.DisplayValue || undefined,
          color: item.ItemInfo?.ProductInfo?.Color?.DisplayValue || undefined,
          size: item.ItemInfo?.ProductInfo?.Size?.DisplayValue || undefined,
          unitCount: Number(item.ItemInfo?.ProductInfo?.UnitCount?.DisplayValue) || undefined,
          deal: (() => { const pct = Number(item.Offers?.Listings?.[0]?.Price?.Savings?.Percentage); return pct > 0 ? { savingsPct: pct } : undefined; })(),
        }));
      }

      lastErrPayload = data;
      const errBlob = JSON.stringify(data || '');
      const isThrottle = response.status === 429 || response.status === 503 ||
        /TooManyRequests|RequestThrottled|Throttl/i.test(errBlob);
      // If Amazon rejects the SearchIndex value, retry once with 'All' instead of failing the topic.
      const isInvalidSearchIndex = response.status === 400 &&
        /InvalidParameterValue/i.test(errBlob) && /SearchIndex/i.test(errBlob);
      if (isInvalidSearchIndex && searchIndex !== 'All') {
        console.warn(`Amazon rejected SearchIndex "${searchIndex}" for "${query}" — retrying with "All".`);
        return await searchAmazon(query, itemCount, customTag, 'All', itemPage);
      }
      if (!isThrottle || attempt === MAX_AMAZON_ATTEMPTS) {
        console.error(`Amazon API error (attempt ${attempt}/${MAX_AMAZON_ATTEMPTS}, status ${response.status}):`, data);
        return [];
      }
      const backoff = 1200 * attempt + Math.floor(Math.random() * 400);
      console.warn(`Amazon throttled (attempt ${attempt}/${MAX_AMAZON_ATTEMPTS}) for "${query}". Backing off ${backoff}ms.`);
      await new Promise(r => setTimeout(r, backoff));
    }
    console.error('Amazon API exhausted retries:', lastErrPayload);
    return [];
  } catch (error) {
    console.error('Error searching Amazon:', error);
    return [];
  }
}

// Deterministically clean a topic/title into the true Amazon buyer keyword.
// Strips editorial/ranking prefixes ("best", "top 10", "ultimate guide to", years)
// but PRESERVES words like "for" that are part of the real product search phrase.
// Examples:
//   "Best Face Wash for Seborrheic Dermatitis" -> "face wash for seborrheic dermatitis"
//   "Top 10 Hair Mousse for Volume 2025"       -> "hair mousse for volume"
//   "Best Dual Voltage Hair Dryer"             -> "dual voltage hair dryer"
function cleanTopicToAmazonKeyword(input: string): string {
  let s = (input || '').toLowerCase().replace(/[^\w\s-]/g, ' ').replace(/\s+/g, ' ').trim();
  // Strip leading editorial prefixes (repeatedly)
  const leadStrip = /^(the\s+|our\s+|my\s+|best\s+|top\s+\d+\s+|top\s+|ultimate\s+(guide\s+to\s+)?|complete\s+(guide\s+to\s+)?|definitive\s+(guide\s+to\s+)?|essential\s+|must[-\s]?have\s+|review\s+of\s+|reviews\s+of\s+|guide\s+to\s+|\d+\s+best\s+|\d+\s+top\s+)/i;
  let prev = '';
  while (prev !== s) { prev = s; s = s.replace(leadStrip, ''); }
  // Remove standalone years anywhere
  s = s.replace(/\b(19|20)\d{2}\b/g, ' ');
  // Drop trailing filler
  s = s.replace(/\b(review|reviews|guide|list|roundup|edition)\b\s*$/i, '');
  return s.replace(/\s+/g, ' ').trim() || (input || '').toLowerCase().trim();
}

// Valid US PA-API SearchIndex values.
// Reference: https://webservices.amazon.com/paapi5/documentation/locale-reference/united-states.html#search-index
const VALID_US_SEARCH_INDEXES = new Set<string>([
  'All','Apparel','Appliances','ArtsAndCrafts','Automotive','Baby','Beauty','Books','Classical',
  'Computers','DigitalMusic','Electronics','EverythingElse','Fashion','ForeignBooks','GardenAndOutdoor',
  'GiftCards','GroceryAndGourmetFood','HealthPersonalCare','HomeAndKitchen','Industrial','Jewelry',
  'KindleStore','Luggage','MagazineSubscriptions','Movies','MoviesAndTV','Music',
  'MusicalInstruments','OfficeProducts','PetSupplies','Photo','Shoes','Software','SportsAndOutdoors',
  'ToolsAndHomeImprovement','ToysAndGames','VHS','VideoGames','Watches',
]);

// Map a topic/query to an Amazon SearchIndex via simple keyword heuristics.
function pickSearchIndex(input: string): string {
  const t = (input || '').toLowerCase();
  const map: Array<[RegExp, string]> = [
    [/\b(jewelry|jewellery|necklace|earring|earrings|bracelet|ring|rings|pendant|charm|anklet|brooch)\b/, 'Jewelry'],
    [/\b(face wash|cleanser|cleansers|moisturizer|moisturiser|serum|toner|sunscreen|spf|exfoliant|exfoliator|retinol|eye cream|face cream|night cream|dermatitis|seborrheic|eczema|psoriasis|rosacea|acne|blemish|blackhead|whitehead|pimple|dark spot|hyperpigmentation|shampoo|conditioner|hair mask|hair mousse|hair gel|hair spray|hairspray|hair dryer|hair tie|hair ties|hair oil|dry scalp|dandruff|nail polish|cuticle|makeup|skincare|skin care|hair care|haircare|perfume|cologne|fragrance|cosmetic|cosmetics|lipstick|lip balm|mascara|eyeliner|eyeshadow|foundation|concealer|blush|primer|beauty)\b/, 'Beauty'],
    [/\b(clothing|outfit|outfits|dress|dresses|shirt|tee|t-?shirt|jacket|coat|hoodie|sweater|jeans|pants|skirt|handbag|bag|purse|wallet|belt|hat|scarf|sunglasses|fashion|apparel|accessory|accessories)\b/, 'Fashion'],
    [/\b(shoes|sneaker|sneakers|boots|heels|sandals|loafer|loafers)\b/, 'Shoes'],
    [/\b(book|books|novel|novels|journal|planner|notebook|cookbook)\b/, 'Books'],
    [/\b(toy|toys|game|games|puzzle|lego|plush|figurine|figurines|doll|dolls)\b/, 'ToysAndGames'],
    [/\b(kitchen|cookware|mug|knife|knives|blender|cookbook|appliance|home decor|bedding|pillow|pillows|rug|rugs|furniture|lamp)\b/, 'HomeAndKitchen'],
    [/\b(phone|laptop|computer|headphone|headphones|earbuds|gadget|gadgets|electronic|electronics|tablet|monitor|camera|tv|speaker)\b/, 'Electronics'],
    [/\b(tool|tools|drill|hardware|wrench|screwdriver)\b/, 'ToolsAndHomeImprovement'],
    [/\b(pet|pets|dog|dogs|cat|cats|puppy|kitten|aquarium)\b/, 'PetSupplies'],
    [/\b(sport|sports|fitness|yoga|gym|running|hiking|camping|cycling|bike)\b/, 'SportsAndOutdoors'],
    [/\b(garden|gardening|plant|plants|outdoor|patio|lawn|backyard|greenhouse|succulent|succulents|herb|herbs)\b/, 'GardenAndOutdoor'],
    [/\b(baby|babies|toddler|infant|nursery|stroller|diaper)\b/, 'Baby'],
    [/\b(office|stationery|desk|pen|pens|notebook)\b/, 'OfficeProducts'],
    [/\b(automotive|car|cars|motorcycle|truck|tire)\b/, 'Automotive'],
    [/\b(grocery|food|snack|coffee|tea|wine|beverage)\b/, 'GroceryAndGourmetFood'],
    [/\b(health|vitamin|vitamins|supplement|supplements|wellness|deodorant|toothpaste|mouthwash|floss|razor|shaving)\b/, 'HealthPersonalCare'],
    [/\b(art|arts|crafts|craft|painting|drawing|knitting|crochet|sewing|scrapbook)\b/, 'ArtsAndCrafts'],
    [/\b(watch|watches)\b/, 'Watches'],
    [/\b(luggage|suitcase|travel bag|duffel)\b/, 'Luggage'],
    [/\b(musical instrument|guitar|piano|keyboard|drum|drums|violin)\b/, 'MusicalInstruments'],
    [/\b(video game|videogame|xbox|playstation|nintendo|switch)\b/, 'VideoGames'],
  ];
  for (const [rx, idx] of map) {
    if (rx.test(t)) {
      // Safety: if a mapping ever yields an invalid value, fall back to 'All'.
      return VALID_US_SEARCH_INDEXES.has(idx) ? idx : 'All';
    }
  }
  return 'All';
}

// Coerce any caller-provided SearchIndex to a valid US value, or 'All' as fallback.
function safeSearchIndex(idx: string | undefined | null): string {
  if (!idx) return 'All';
  if (VALID_US_SEARCH_INDEXES.has(idx)) return idx;
  console.warn(`Invalid SearchIndex "${idx}" — coercing to "All".`);
  return 'All';
}

const STOPWORDS = new Set(['the','and','for','with','your','best','from','into','that','this','top','amazon','gift','gifts','ideas','idea','guide','list','must','have','perfect','great','awesome','cool','cute','indie','outfit','outfits','style','styles','look','looks']);

// Synonym groups — if topic contains key on left, accept any of the right-side words in product titles too.
const RELEVANCE_SYNONYMS: Record<string, string[]> = {
  jewelry: ['jewelry','jewellery','necklace','necklaces','earring','earrings','bracelet','bracelets','ring','rings','pendant','pendants','charm','charms','anklet','brooch','choker','locket'],
  jewellery: ['jewelry','jewellery','necklace','earring','bracelet','ring','pendant','charm','anklet','brooch'],
  outfit: ['outfit','clothing','apparel','dress','shirt','jacket','top','blouse','skirt','pants','jeans'],
  outfits: ['outfit','clothing','apparel','dress','shirt','jacket','top','blouse','skirt','pants','jeans'],
  shoes: ['shoe','shoes','sneaker','sneakers','boot','boots','heels','sandals','loafer','loafers'],
  bag: ['bag','bags','handbag','purse','tote','backpack','clutch'],
  makeup: ['makeup','lipstick','mascara','eyeshadow','foundation','blush','concealer','palette','cosmetic','cosmetics'],
  skincare: ['skincare','moisturizer','serum','cleanser','toner','cream','lotion','sunscreen'],
  perfume: ['perfume','fragrance','cologne','eau','parfum'],
  kitchen: ['kitchen','cookware','pan','pot','knife','blender','utensil','cookbook'],
  book: ['book','books','novel','paperback','hardcover','journal'],
  toy: ['toy','toys','plush','figurine','playset','puzzle','game'],
  pet: ['pet','dog','cat','puppy','kitten','collar','leash','treat'],
};

// Hard-reject words per SearchIndex — if a returned title contains one of these, drop it.
const HARD_REJECT_BY_INDEX: Record<string, RegExp> = {
  Jewelry: /\b(coloring book|sticker pack|puzzle|action figure|plush|toy|cookbook|notebook|planner|t-shirt|tee shirt|mug|poster)\b/i,
  Fashion: /\b(coloring book|sticker pack|puzzle|action figure|plush|cookbook|kitchen knife|drill bit)\b/i,
  Beauty: /\b(coloring book|sticker pack|puzzle|action figure|plush|toy|cookbook|drill bit)\b/i,
};

function tokenizeTopic(topic: string): string[] {
  return (topic || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 4 && !STOPWORDS.has(w));
}

function expandedTokens(topic: string): Set<string> {
  const tokens = tokenizeTopic(topic);
  const expanded = new Set<string>(tokens);
  for (const tok of tokens) {
    const syns = RELEVANCE_SYNONYMS[tok];
    if (syns) syns.forEach(s => expanded.add(s));
  }
  return expanded;
}

function filterRelevantProducts(products: AmazonProduct[], topic: string, searchIndex: string): AmazonProduct[] {
  const tokens = expandedTokens(topic);
  if (tokens.size === 0) return products;
  const reject = HARD_REJECT_BY_INDEX[searchIndex];

  const kept = products.filter(p => {
    const title = (p.title || '').toLowerCase();
    if (reject && reject.test(title)) return false;
    const features = (p.features || []).join(' ').toLowerCase();
    const haystack = `${title} ${features}`;
    for (const tok of tokens) {
      if (haystack.includes(tok)) return true;
    }
    return false;
  });

  // If filter is too aggressive, fall back to unfiltered list (still drop hard-rejects).
  // Never strip below 10 candidates when the source pool is already thin — niche topics
  // (e.g. "dual voltage hair dryer") relevance-prune hard and we need ≥10 to ship a full listicle.
  const minKeep = Math.max(10, Math.floor(products.length * 0.2));
  if (kept.length < minKeep) {
    console.warn(`Relevance filter kept only ${kept.length}/${products.length}; falling back to hard-reject only.`);
    return products.filter(p => {
      const title = (p.title || '').toLowerCase();
      return !(reject && reject.test(title));
    });
  }
  console.log(`Relevance filter kept ${kept.length}/${products.length} products for topic "${topic}" (index=${searchIndex})`);
  return kept;
}

// Fetch top Amazon results for the exact topic/title (up to 50 via 5 pages)
async function searchAmazonTopResults(topic: string, targetCount: number, customTag?: string, searchIndex: string = 'All', priceRange?: { minPrice?: number; maxPrice?: number }): Promise<AmazonProduct[]> {
  const cappedTarget = Math.max(10, Math.min(targetCount, 50));
  const pageSize = 10;
  const pagesNeeded = Math.min(5, Math.ceil(cappedTarget / pageSize));
  const allProducts: AmazonProduct[] = [];

  for (let page = 1; page <= pagesNeeded; page++) {
    if (page > 1) {
      // Keep requests below throttle limits
      await new Promise(resolve => setTimeout(resolve, 600));
    }

    const pageResults = await searchAmazon(topic, pageSize, customTag, searchIndex, page, undefined, priceRange);
    allProducts.push(...pageResults);
    console.log(`Top-results page ${page} (index=${searchIndex}) returned ${pageResults.length} products`);

    if (pageResults.length < pageSize) {
      break;
    }
  }

  console.log(`Top-results search fetched ${allProducts.length} products (index=${searchIndex})`);
  return allProducts;
}


// Use AI to convert a verbose article title into a tight Amazon search query.
// Falls back to the original topic on any error or unusable output.
async function refineAmazonSearchQuery(topic: string): Promise<string> {
  const fallback = topic;
  try {
    const messages = [
      {
        role: "system",
        content:
          "You convert article titles into short Amazon product search queries. Rules: return ONLY the query, no quotes, no punctuation, no explanation. 3 to 6 words. Lowercase. Drop filler like 'best', 'top', 'guide', 'review', 'ultimate', years, and stop words like 'for', 'the', 'and', 'in', 'of'. Keep the core product noun(s) plus the key qualifier or audience. Examples:\nInput: Best Portable Scanners for Receipts and Invoices\nOutput: portable scanners invoices receipts\nInput: Best Label Makers for Accounting Offices\nOutput: label makers accountants\nInput: Top 10 Treadmills for Small Home Use in 2025\nOutput: small home treadmills",
      },
      { role: "user", content: topic },
    ];
    const raw = await generateWithAIMessages(messages);
    let cleaned = (raw || "")
      .split("\n")[0]
      .replace(/^["'`]+|["'`]+$/g, "")
      .replace(/[.!?,;:]+$/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
    if (!cleaned || cleaned.length > 80 || cleaned.split(" ").length < 2) {
      return fallback;
    }
    return cleaned;
  } catch (e) {
    console.error("refineAmazonSearchQuery failed, falling back to original topic:", e);
    return fallback;
  }
}

async function selectUniqueProductsWithAI(
  topic: string,
  candidates: AmazonProduct[],
  targetCount: number
): Promise<AmazonProduct[]> {
  // Token-cost optimization: cap at 30 (relevance filter already ranks upstream),
  // drop Price/Features (unused by diversity selector), compact titles.
  const uniqueCandidates = deduplicateProducts(candidates).slice(0, 30);
  // Skip the AI selection call entirely for thin pools — deterministic dedup is enough.
  if (uniqueCandidates.length <= Math.max(targetCount, 15)) {
    return uniqueCandidates.slice(0, Math.max(targetCount, uniqueCandidates.length));
  }

  const candidateMap = new Map(uniqueCandidates.map(product => [product.asin.toUpperCase(), product]));
  const candidateList = uniqueCandidates
    .map((product, index) => `${index + 1}. ${product.asin} ${compactAmazonTitle(product.title)}`)
    .join('\n');

  // Static rules go in the system block → Mistral prefix-cache hits across topics in bulk runs.
  const selectionSystem = `You pick diverse Amazon products by ASIN. Output STRICT JSON ONLY: {"asins":["ASIN1","ASIN2",...]}. No commentary. Pick only ASINs that appear in the user's candidate list. Never repeat an ASIN. Prefer different product types/styles.`;
  const selectionPrompt = `Topic: ${topic}
Pick exactly ${targetCount} ASINs.

Candidates:
${candidateList}`;

  // Cheap model for pure ASIN-picking task; only override when provider is mistral.
  const selectionModelOverride = currentProvider === 'mistral' ? 'ministral-3b-latest' : undefined;

  try {
    const aiResult = await generateWithAI(selectionPrompt, true, selectionModelOverride, selectionSystem);

    let rawAsins: string[] = [];
    const cleaned = aiResult.replace(/```json|```/gi, '').trim();

    try {
      const sanitized = cleaned
        .replace(/\/\/.*$/gm, '')
        .replace(/,\s*]/g, ']')
        .replace(/,\s*}/g, '}');
      const jsonMatch = sanitized.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (Array.isArray(parsed?.asins)) {
          rawAsins = parsed.asins.map((asin: unknown) => String(asin || '').trim().toUpperCase());
        }
      }
    } catch {
      // Fall back to ASIN extraction below
    }

    if (rawAsins.length === 0) {
      rawAsins = (cleaned.match(/\b[A-Z0-9]{10}\b/g) || []).map(asin => asin.toUpperCase());
    }

    const selected: AmazonProduct[] = [];
    const usedAsins = new Set<string>();

    for (const rawAsin of rawAsins) {
      const asin = String(rawAsin || '').trim().toUpperCase();
      if (!asin || usedAsins.has(asin)) continue;
      const product = candidateMap.get(asin);
      if (!product) continue;
      selected.push(product);
      usedAsins.add(asin);
      if (selected.length >= targetCount) break;
    }

    if (selected.length < targetCount) {
      for (const product of uniqueCandidates) {
        const asin = product.asin.toUpperCase();
        if (usedAsins.has(asin)) continue;
        selected.push(product);
        usedAsins.add(asin);
        if (selected.length >= targetCount) break;
      }
    }

    console.log(`AI selected ${selected.length} unique products from ${uniqueCandidates.length} candidates`);
    return selected.slice(0, targetCount);
  } catch (error) {
    console.error('AI selection failed, falling back to deterministic selection:', error);
    return uniqueCandidates.slice(0, targetCount);
  }
}

// Deterministic fallback: clean up an Amazon title without AI
function cleanAmazonTitle(amazonTitle: string): string {
  if (!amazonTitle) return 'Featured Product';
  let s = String(amazonTitle);
  // Strip parenthetical/bracket content
  s = s.replace(/\([^)]*\)/g, ' ').replace(/\[[^\]]*\]/g, ' ');
  // Cut at first comma, pipe, or hyphen-with-space (Amazon marketing tail)
  s = s.split(/[,|]| - | – | — /)[0];
  // Tokenize
  const filler = new Set([
    'for','with','and','the','a','an','of','to','in','on','by','or',
    'pack','set','piece','pieces','pcs','pc','count','ct','ounce','ounces','oz',
    'inch','inches','in','ft','feet','lb','lbs','kg','g','ml','l',
    'new','best','premium','professional','quality','original','classic','genuine',
    'size','sizes','large','medium','small','xl','xxl',
    'gift','gifts','present','presents'
  ]);
  const tokens = s.split(/\s+/).filter(Boolean).filter((t) => {
    const low = t.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!low) return false;
    if (/^\d/.test(low)) return false; // drop tokens starting with digit (sizes, years, models)
    if (/\d/.test(low) && low.length <= 6) return false; // short alphanumerics like 14k, 12oz, m3
    if (filler.has(low)) return false;
    return true;
  });
  const picked = tokens.slice(0, 6).map((t) => {
    const clean = t.replace(/[^A-Za-z0-9'&-]/g, '');
    if (!clean) return '';
    return clean.charAt(0).toUpperCase() + clean.slice(1);
  }).filter(Boolean);
  const result = picked.join(' ').trim();
  if (result) return result;
  // Extreme fallback: first 5 words of original, capitalized
  const fallback = String(amazonTitle).split(/\s+/).slice(0, 5).join(' ').trim();
  return fallback || 'Featured Product';
}

// Cost-saver: shorten Amazon SEO-junk titles before sending to the LLM.
// Only used for prompt text — original p.title is still used everywhere else.
function compactAmazonTitle(t: string, maxChars = 90, maxWords = 14): string {
  const cleaned = (t || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  const words = cleaned.split(' ').slice(0, maxWords).join(' ');
  return words.length > maxChars ? words.slice(0, maxChars).trimEnd() + '…' : words;
}

// AI-powered product title rewriting - generates a short, generic, relevant title
async function rewriteProductTitle(amazonTitle: string, topic: string): Promise<string> {
  const prompt = `Rewrite this Amazon product title into a short product title (3-6 words). Start with the brand name (capitalize first letter), then add the product type and 1-2 relevant descriptive words. Remove numbers, years, sizes, model numbers, and unnecessary details. Do NOT include the topic or occasion in the title.

Amazon title: "${amazonTitle}"
Post topic: "${topic}"

Examples:
- "YeohJoy 37th Birthday Gifts for Her Canvas Tote Bag Travel Gear, Unique 37 Years Old Birthday Gifts" → "Yeohjoy Vintage Tote Bag"
- "PAVOI 14K Gold Plated Sterling Silver Post Chunky Hoops" → "Pavoi Gold Plated Hoop Earrings"
- "Barefoot Dreams CozyChic Throw Blanket" → "Barefoot Dreams Cozy Throw Blanket"
- "Braun IPL Long-lasting Laser Hair Removal Device" → "Braun Laser Hair Removal Device"

Reply with ONLY the rewritten title, nothing else.`;

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const result = await generateWithAI(prompt);
      const cleaned = result
        .replace(/[*#`]/g, '')
        .replace(/["'\n]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (cleaned && cleaned.length <= 60) return cleaned;
      console.warn(`rewriteProductTitle attempt ${attempt}: empty or too long (${cleaned.length} chars)`);
    } catch (error) {
      console.error(`rewriteProductTitle attempt ${attempt} failed:`, error);
    }
    if (attempt < 2) await new Promise((r) => setTimeout(r, 500));
  }
  const fallback = cleanAmazonTitle(amazonTitle);
  console.warn(`rewriteProductTitle: using cleaned Amazon fallback "${fallback}"`);
  return fallback;
}

function cleanDescription(s: string): string {
  let out = (s || '')
    .replace(/\b(TASK\s*\d+|DESCRIPTION_TASK|TITLE_TASK|PRODUCT\s*\d+|PRODUCT DESCRIPTION)[^:\n]{0,40}:/gi, '')
    .replace(/\*\*/g, '')
    .replace(/\*/g, '')
    .replace(/^#+\s*/gm, '')
    .replace(/\r\n/g, '\n')
    // Strip any line that is a leaked "Title" label (with or without colon / content after)
    .replace(/^[ \t]*title[ \t]*:?.*$/gim, '');

  // Cut at the first dash-wrapped LABEL line (e.g. "—FABRIC FOCUS—", "--SECTION--", "–HEADING–").
  // The model occasionally emits these as a custom delimiter before the rewritten title.
  const labelCutRe = /(?:^|\n)[ \t]*(?:[—–]|-{2,}|\|{2,})[^\n]{1,200}?(?:[—–]|-{2,}|\|{2,})[ \t]*(?=\n|$)/;
  const cutIdx = out.search(labelCutRe);
  if (cutIdx >= 0) out = out.slice(0, cutIdx);

  out = out
    .replace(/\n\s*\n/g, '\n\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]+/g, ' ')
    .trim();

  // Pre-pass: promote single \n soft breaks between a sentence-ending line and
  // a short (≤8 word) follow-up line into proper \n\n paragraph breaks, so
  // leaked "Brand Title" / tagline lines become standalone paragraphs the pop
  // loop below can recognise.
  const promoteSoftBreaks = (text: string): string => {
    const lines = text.split('\n');
    const rebuilt: string[] = [];
    for (let i = 0; i < lines.length; i++) {
      rebuilt.push(lines[i]);
      const cur = lines[i].trim();
      const next = (lines[i + 1] ?? '').trim();
      if (!cur || !next) continue;
      const curEndsSentence = /[.!?]["')\]]?$/.test(cur);
      const nextWords = next.split(/\s+/).filter(Boolean).length;
      const nextIsShort = nextWords > 0 && nextWords <= 8 && next.length <= 60;
      if (curEndsSentence && nextIsShort) {
        rebuilt.push('');
      }
    }
    return rebuilt.join('\n').replace(/\n{3,}/g, '\n\n');
  };
  out = promoteSoftBreaks(out);

  // Drop trailing short lines that look like leaked label/title/tagline fragments.
  // A paragraph is a "fragment" if it is short (≤60 chars, ≤8 words) AND has no
  // internal comma/colon/semicolon (so we don't eat a real short structured
  // sentence). The terminal-punctuation gate is intentionally removed — taglines
  // often end with a period. We require at least one substantive paragraph
  // (≥12 words OR ≥80 chars) to remain after popping, and cap at 3 pops.
  const paras = out.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  const isSubstantive = (p: string) => {
    const w = p.split(/\s+/).filter(Boolean).length;
    return w >= 12 || p.length >= 80;
  };
  let pops = 0;
  while (paras.length > 1 && pops < 3) {
    const last = paras[paras.length - 1];
    const wordCount = last.split(/\s+/).filter(Boolean).length;
    const isShort = last.length <= 60 && wordCount <= 8;
    const hasInternalPunct = /[,:;]/.test(last);
    const isFragment = isShort && !hasInternalPunct;
    if (!isFragment) break;
    const remaining = paras.slice(0, -1);
    if (!remaining.some(isSubstantive)) break;
    paras.pop();
    pops++;
  }
  out = paras.join('\n\n').trim();
  return out;
}

// Extract hard limits (max words, max sentences, paragraph count) from the
// user's product prompt template. Used both to nudge the model in the prompt
// tail AND to deterministically trim AI output afterwards.
interface ProductLimits {
  maxWords?: number;
  maxSentences?: number;
  paragraphs?: number;
}
function extractProductLimits(template: string): ProductLimits {
  const t = (template || '').toLowerCase();
  const out: ProductLimits = {};
  const wm = t.match(/(\d{2,4})\s*words?\b/);
  if (wm) out.maxWords = parseInt(wm[1], 10);
  // Match "4 sentences", "4-5 sentences", "4 to 5 sentences" — use the HIGHER bound as max
  const sm = t.match(/(\d+)\s*(?:[-–]|to)\s*(\d+)\s*sentences?\b/) || t.match(/(\d+)\s*sentences?\b/);
  if (sm) out.maxSentences = parseInt(sm[2] ?? sm[1], 10);
  const pm = t.match(/(\d+)\s*(?:small\s+|short\s+)?paragraphs?\b/);
  if (pm) out.paragraphs = parseInt(pm[1], 10);
  return out;
}

// Deterministically cap a description to maxSentences and maxWords. Preserves
// paragraph breaks where possible. Runs AFTER the AI returns so it never
// affects Mistral prompt caching.
function enforceDescriptionLimits(desc: string, limits: ProductLimits): string {
  if (!desc) return desc;
  if (!limits.maxWords && !limits.maxSentences) return desc;

  const paragraphs = desc.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  // Split each paragraph into sentences while remembering paragraph index.
  type Sent = { text: string; para: number };
  const sentences: Sent[] = [];
  for (let pi = 0; pi < paragraphs.length; pi++) {
    const parts = paragraphs[pi].match(/[^.!?]+[.!?]+["')\]]?|\S[^.!?]*$/g) || [];
    for (const s of parts) {
      const trimmed = s.trim();
      if (trimmed) sentences.push({ text: trimmed, para: pi });
    }
  }
  if (sentences.length === 0) return desc;

  const kept: Sent[] = [];
  let words = 0;
  const maxS = limits.maxSentences ?? Infinity;
  const maxW = limits.maxWords ?? Infinity;
  for (const s of sentences) {
    if (kept.length >= maxS) break;
    const w = s.text.split(/\s+/).filter(Boolean).length;
    if (words + w > maxW) {
      // If nothing kept yet, take this one truncated to word budget.
      if (kept.length === 0) {
        const tokens = s.text.split(/\s+/).filter(Boolean).slice(0, maxW);
        let truncated = tokens.join(' ');
        if (!/[.!?]$/.test(truncated)) truncated += '.';
        kept.push({ text: truncated, para: s.para });
      }
      break;
    }
    kept.push(s);
    words += w;
  }

  // Reassemble preserving paragraph breaks.
  const byPara = new Map<number, string[]>();
  for (const s of kept) {
    if (!byPara.has(s.para)) byPara.set(s.para, []);
    byPara.get(s.para)!.push(s.text);
  }
  let paraGroups = [...byPara.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, arr]) => arr.join(' '));

  // Enforce target paragraph count by redistributing kept sentences.
  const targetParas = limits.paragraphs ?? 0;
  if (targetParas > 0 && kept.length >= targetParas && paraGroups.length !== targetParas) {
    const sents = kept.map(k => k.text);
    const perPara = Math.floor(sents.length / targetParas);
    const remainder = sents.length % targetParas;
    const redistributed: string[] = [];
    let idx = 0;
    for (let p = 0; p < targetParas; p++) {
      const count = perPara + (p < remainder ? 1 : 0);
      redistributed.push(sents.slice(idx, idx + count).join(' '));
      idx += count;
    }
    paraGroups = redistributed.filter(Boolean);
  }
  const result = paraGroups.join('\n\n').trim();

  const beforeWords = desc.split(/\s+/).filter(Boolean).length;
  const beforeSents = sentences.length;
  const beforeParas = paragraphs.length;
  const afterWords = result.split(/\s+/).filter(Boolean).length;
  const afterSents = kept.length;
  const afterParas = paraGroups.length;
  if (afterSents < beforeSents || afterWords < beforeWords || afterParas !== beforeParas) {
    console.log(`enforceDescriptionLimits trimmed: sentences ${beforeSents}->${afterSents}, words ${beforeWords}->${afterWords}, paragraphs ${beforeParas}->${afterParas} (limits: ${maxS === Infinity ? '∞' : maxS}s/${maxW === Infinity ? '∞' : maxW}w/${targetParas || '∞'}p)`);
  }
  return result;
}


// Sanitize a rewritten product title: strip markdown, leaked label prefixes,
// leading numbering, and collapse whitespace. Returns '' if nothing useful left.
function sanitizeBatchedTitle(s: string): string {
  let t = (s || '')
    .replace(/[*#`]/g, '')
    .replace(/["'\n\r]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  // Strip leaked label prefixes (up to twice in case they stack)
  const labelRe = /^(TITLE_TASK|DESCRIPTION_TASK|TASK\s*\d+|TITLE|PRODUCT\s*\d+)\s*[:\-–]\s*/i;
  for (let i = 0; i < 2; i++) {
    const next = t.replace(labelRe, '');
    if (next === t) break;
    t = next.trim();
  }
  // Strip leading numbering like "1. " or "1) "
  t = t.replace(/^\d+\s*[.)]\s*/, '').trim();
  return t;
}

// Description-only retry path (no separator gymnastics)
async function generateProductDescriptionOnly(productPrompt: string): Promise<string> {
  try {
    const result = await generateWithAI(productPrompt, true);
    return cleanDescription(result);
  } catch (error) {
    console.error('Description-only retry failed:', error);
    return '';
  }
}

// OPTIMIZED: Combined product description + title rewrite in single AI call.
// Returns description: null when no real description could be generated (caller should skip product).
// Deterministic, AI-free description used only as a last-resort safety net so that
// rate-limited products are never silently dropped from the listicle.
function buildFallbackDescription(amazonTitle: string, topic: string): string {
  const cleanName = cleanAmazonTitle(amazonTitle) || amazonTitle.split(/[,|-]/)[0].trim();
  const topicClean = (topic || '').replace(/^best\s+/i, '').trim() || topic;
  return `The ${cleanName} is a solid pick to consider when shopping for ${topicClean}. ` +
    `It covers the core features shoppers look for in this category and pairs well with the other options on this list.\n\n` +
    `Reviewers consistently highlight its everyday usability, which is why it earns a spot among our recommendations for ${topicClean}.`;
}

async function generateProductContentCombined(amazonTitle: string, topic: string, productPrompt: string): Promise<{ description: string | null; displayTitle: string }> {
  const MIN_DESC_LEN = 40;
  let description = '';
  let displayTitle = '';
  let combinedCallRateLimited = false;

  try {
    const combinedPrompt = `You have TWO tasks. Output them separated by |||SEPARATOR|||

TASK 1 - PRODUCT DESCRIPTION:
${productPrompt}

TASK 2 - REWRITE TITLE:
Rewrite this Amazon product title into a short product title (3-6 words). Start with the brand name (capitalize first letter), then add the product type and 1-2 relevant descriptive words. Remove numbers, years, sizes, model numbers, and unnecessary details. Do NOT include the topic or occasion in the title.
Amazon title: "${amazonTitle}"

Output format (strictly follow):
[Your product description paragraphs here]
|||SEPARATOR|||
[Short rewritten title only]`;

    const result = await generateWithAI(combinedPrompt, true, undefined, undefined, false, 'product');
    const parts = result.split('|||SEPARATOR|||');

    if (parts.length >= 2) {
      description = cleanDescription(parts[0]);
      displayTitle = (parts[1] || '')
        .replace(/TASK\s*2[^:]*:/gi, '')
        .replace(/REWRITE TITLE[^:]*:/gi, '')
        .replace(/[*#`]/g, '')
        .replace(/["'\n\r]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    } else {
      // Model didn't include the separator — treat whole output as description.
      description = cleanDescription(result);
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (/rate.?limit|429/i.test(msg)) combinedCallRateLimited = true;
    console.error('Error in combined generation:', error);
  }

  // Description-only retry if missing or too short — but skip it when we already
  // know the provider is rate-limited (avoids worsening the 429 spiral).
  if ((!description || description.length < MIN_DESC_LEN) && !combinedCallRateLimited) {
    console.warn(`Combined call yielded weak description (${description.length} chars). Retrying description-only.`);
    try {
      description = await generateProductDescriptionOnly(productPrompt);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/rate.?limit|429/i.test(msg)) combinedCallRateLimited = true;
    }
  }

  // Title fallback. Skip the extra rewrite AI call when rate-limited so we don't
  // burn more requests; cleaned Amazon title is always good enough.
  if (!displayTitle || displayTitle.length > 60) {
    if (combinedCallRateLimited) {
      displayTitle = cleanAmazonTitle(amazonTitle);
    } else {
      try {
        displayTitle = await rewriteProductTitle(amazonTitle, topic);
      } catch (e) {
        displayTitle = cleanAmazonTitle(amazonTitle);
      }
    }
  }

  // SAFETY NET: never drop a real Amazon product just because AI was rate-limited.
  // Use a deterministic fallback description so the listicle always renders the
  // full requested item count.
  if (!description || description.length < MIN_DESC_LEN) {
    console.warn(`Using deterministic fallback description for "${amazonTitle}" (AI unavailable / rate-limited)`);
    description = buildFallbackDescription(amazonTitle, topic);
  }

  const finalTitle = (displayTitle || cleanAmazonTitle(amazonTitle))
    .replace(/[*#`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return { description, displayTitle: finalTitle };
}

// OPTIMIZED: Batched product generation — one AI call returns descriptions + rewritten titles
// for ALL products at once. Cuts ~10 calls per listicle post down to 1.
// Uses the user-selected model throughout (no cheap-model override).
// Falls back to per-product generation for any product that comes back malformed or too short.
interface BatchedProductResult {
  index: number;
  skipped: boolean;
  product?: AmazonProduct;
  productDescription?: string;
  displayTitle?: string;
  economyExtras?: { long: string; pros: string[]; cons: string[] };
}

async function generateEconomyProducts(products: AmazonProduct[], topic: string, rules: string): Promise<BatchedProductResult[]> {
  const limits = extractProductLimits(rules);
  // Assembly must regroup exactly as the batch was prepared; the saved size (or the legacy size) decides, never the current one.
  const groups = chunkIndexes(products.length, l27ChunkSize(!!l27Ctx().lite, isL27BatchAssemble(), l27Ctx().prepared.l27?.chunkSize));
  const usedDescriptions = new Set<string>();
  const fromBatch = isL27BatchAssemble();
  const liteInput = (ids: number[]) => ids.map((id) => ({ id, title: products[id].title, facts: '', briefFacts: productFactSheet(products[id], LITE_FACTS_MAX) }));
  const parts = await mapWithConcurrency(groups, 3, async (ids) => {
    const g = groups.indexOf(ids);
    const input = ids.map((id) => ({ id, title: products[id].title, facts: productFactSheet(products[id]), briefFacts: productFactSheet(products[id], BRIEF_FACTS_MAX) }));
    const lite = !!l27Ctx().lite;
    const prompts = economyPrompts(topic, rules, input);
    const [prose, structured] = lite
      ? await (async () => { const t = fromBatch ? (l27Ctx().texts[`l27-combined-${g}`] || '') : await generateWithAI(liteCombinedPrompt(topic, rules, liteInput(ids)), true, undefined, undefined, false, 'l27-combined'); return [t, t]; })()
      : fromBatch
      ? [l27Ctx().texts[`l27-prose-${g}`] || '', l27Ctx().texts[`l27-structured-${g}`] || '']
      : await Promise.all([
        generateWithAI(prompts.prose, false, undefined, undefined, false, 'l27-prose'),
        generateWithAI(prompts.structured, true, undefined, undefined, false, 'l27-structured'),
      ]);
    const descriptions = economyRows(prose, ids);
    const details = economyRows(structured, ids);
    return await Promise.all(ids.map(async (id): Promise<BatchedProductResult> => {
      const product = products[id];
      const validDescription = (raw: string) => {
        const d = enforceDescriptionLimits(cleanDescription(raw), limits);
        return descriptionLengthOk(d) && !isRefusalDescription(d)
          && !descriptionDrifts(d, product) && !copiesAmazonWording(d, product) ? d : '';
      };
      const validTitle = (raw: string, description: string) => {
        const source = `${product.title} ${productFactSheet(product)} ${description}`;
        const name = acceptProductName(raw, source, topic, new Set<string>()) || acceptLooseProductName(raw, topic, new Set<string>());
        return name && !isFillerOnlyName(name) && !isVagueProductName(name) && nameMatchesDescription(name, description) ? properCaseName(name) : '';
      };
      let lastDescription = descriptions.get(id)?.description || '';
      let description = validDescription(lastDescription);
      let detail = details.get(id);
      let name = validTitle(detail?.title || '', description);
      const fingerprint = (d: string) => d.toLowerCase().replace(/[^a-z]+/g, ' ').trim().slice(0, 80);
      if (description && usedDescriptions.has(fingerprint(description))) description = '';
      if (description) usedDescriptions.add(fingerprint(description));
      let queued = false;
      // Batch runs cannot re-ask names live at assembly, so a weak name joins the one batch repair round.
      const weakName = () => fromBatch && !name;
      for (let repair = 0; repair < 2 && (!description || !detail?.title || !detail?.pros?.length || !detail?.cons?.length || (repair === 0 && (weakName() || extrasShort(detail)))); repair++) {
        // Only failed fields for this product are paid for again; successful prose is retained.
        const single = economyPrompts(topic, rules, [{ id, title: product.title, facts: productFactSheet(product), briefFacts: productFactSheet(product, BRIEF_FACTS_MAX) }]);
        const forbidden = copiedPhrases(lastDescription, product);
        const noun = itemTypeWord(product);
        const repairRules = rules.replace(/\{\{PRODUCT_TITLE\}\}|\{product_title\}|\{product_name\}/g, 'this item').replace(/\{\{TOPIC\}\}|\{topic\}/g, topic);
        const rewrite = lastDescription
          ? `Reword this description for ${topic}, keeping the same factual meaning, without adding any claims.\n${lastDescription}\n\nUser instructions: ${repairRules}\nAvoid ALL these verbatim phrases: ${JSON.stringify(forbidden)}. Use different sentence openings. ${noun ? `Include the literal word "${noun}" in the first sentence.` : ''} Output only ===ITEM ${id}===, two fresh paragraphs, and ===END===.`
          : `${single.prose}\n${noun ? `The first sentence MUST contain the exact word "${noun}".` : ''}`;
        const tasks = [!description ? { prompt: rewrite, json: false } : null,
          (!detail?.title || extrasShort(detail) || weakName()) ? { prompt: weakName() && detail?.title ? `${single.structured}\nThe earlier title "${detail.title}" did not clearly name the item. Name the actual item type and one real feature, e.g. "Insulated Coffee Tumbler".` : single.structured, json: true } : null];
        if (lite) {
          // Lite repairs re-ask one combined item, so facts are again sent only once.
          const hint = weakName() && detail?.title ? `\nThe earlier title "${detail.title}" did not clearly name the item; name the actual item type.` : '';
          tasks.splice(0, tasks.length, null, { prompt: liteCombinedPrompt(topic, rules, liteInput([id])) + hint, json: true });
        }
        let repaired: string[];
        if (fromBatch) {
          // One batch repair round: round-0 prompts are queued, their answers arrive on the next assemble.
          if (repair > 0) break;
          const keys = tasks.map((task, k) => task ? l27RepairLabel(repair, id, lite ? 'c' : k === 0 ? 'd' : 's') : '');
          if (keys.some((k) => k && !(k in l27Ctx().texts)) && !l27Ctx().prepared.l27RepairsDone) {
            tasks.forEach((task, k) => { if (task) l27Ctx().queue.push(l27BatchPrompt(keys[k], task.prompt, l27Prose())); });
            queued = true;
            break;
          }
          repaired = keys.map((k) => (k && l27Ctx().texts[k]) || '');
        } else {
          repaired = await Promise.all(tasks.map((task) => task ? generateWithAI(task.prompt, task.json, undefined, undefined, false, 'l27-repair') : Promise.resolve('')));
        }
        for (const raw of repaired) {
          const row = economyRows(raw, [id]).get(id);
          if (!description && row?.description) {
            lastDescription = row.description;
            const candidate = validDescription(row.description);
            if (candidate && !usedDescriptions.has(fingerprint(candidate))) { description = candidate; usedDescriptions.add(fingerprint(candidate)); }
          }
          if (row?.title) {
            // Keep whichever answer has the longer pros/cons lists; never lose earlier good points.
            const pick = (a?: string[], b?: string[]) => ((b?.length || 0) >= (a?.length || 0) ? b : a) || [];
            detail = { ...row, pros: pick(detail?.pros, row.pros), cons: pick(detail?.cons, row.cons) };
          }
        }
        name = validTitle(detail?.title || '', description);
      }
      if (queued) return { index: id, skipped: true, product };
      if (fromBatch && (!description || !detail?.pros?.length || !detail?.cons?.length)) {
        // After its batch repair, a still-failing item is left out (no live re-bill); the post must keep 20+ items.
        console.warn(`L27 batch: dropping product ${id + 1} after repair batch`);
        return { index: id, skipped: true, product };
      }
      if (!description || !detail?.pros?.length || !detail?.cons?.length) {
        console.warn(`L27 rejected product ${id}: amazon=${product.title.slice(0, 180)} descriptionValid=${!!description} nameValid=${!!name} pros=${detail?.pros?.length || 0} cons=${detail?.cons?.length || 0} rawName=${detail?.title || ''} rawDescription=${descriptions.get(id)?.description || ''}`);
        const reason = !lastDescription ? 'missing description' : descriptionDrifts(lastDescription, product) ? 'description misses item type' : copiesAmazonWording(lastDescription, product) ? 'description copies Amazon' : !description ? 'description word length or uniqueness' : !name ? 'product name' : 'pros/cons';
        console.warn(`L27 final rejected description: ${lastDescription}`);
        throw new Error(`Listicle 2027 quality check failed for product ${id + 1} (${reason}); retry this post rather than publishing incomplete content.`);
      }
      // Final assembly retains its existing unique-name validation and hinted 8B re-asks.
      return { index: id, skipped: false, product, productDescription: description, displayTitle: name || detail.title || cleanAmazonTitle(product.title),
        economyExtras: { long: '', pros: detail.pros, cons: detail.cons } };
    }));
  });
  return parts.flat().sort((a, b) => a.index - b.index);
}

async function generateProductsBatched(
  products: AmazonProduct[],
  topic: string,
  productPromptTemplate: string,
  chunkSize?: number,
  facts = false,
  concurrency = 3
): Promise<BatchedProductResult[]> {
  if (chunkSize && products.length > chunkSize) {
    const groups = chunkIndexes(products.length, chunkSize);
    const parts = await mapWithConcurrency(groups, concurrency, (idxs) =>
      generateProductsBatched(idxs.map((i) => products[i]), topic, productPromptTemplate, undefined, facts));
    const merged: BatchedProductResult[] = [];
    groups.forEach((idxs, g) => parts[g].forEach((r, k) => { merged[idxs[k]] = { ...r, index: idxs[k] }; }));
    // Cross-chunk copy guard: a description repeated from an earlier product is redone alone.
    const seen = new Set<string>();
    for (let i = 0; i < merged.length; i++) {
      const r = merged[i];
      if (!r || r.skipped || !r.productDescription) continue;
      const key = r.productDescription.toLowerCase().replace(/[^a-z]+/g, ' ').trim().slice(0, 80);
      if (seen.has(key)) {
        const [redo] = await generateProductsBatched([products[i]], topic, productPromptTemplate, undefined, facts);
        merged[i] = { ...redo, index: i };
      } else seen.add(key);
    }
    // Drift guard: a description that never names its item (e.g. a mug written up as a photo album) is redone alone once.
    if (facts) {
      for (let i = 0; i < merged.length; i++) {
        const r = merged[i];
        if (!r || r.skipped || !r.productDescription || !descriptionDrifts(r.productDescription, products[i])) continue;
        console.log(`Drift guard: product ${i + 1} description skips its item (${itemTypeWord(products[i])}); rewriting alone.`);
        const [redo] = await generateProductsBatched([products[i]], topic, productPromptTemplate, undefined, facts);
        if (redo && !redo.skipped && redo.productDescription && !descriptionDrifts(redo.productDescription, products[i])) merged[i] = { ...redo, index: i };
      }
      // Copy guard: a description that copies Amazon's wording or lists recipients is redone alone once.
      for (let i = 0; i < merged.length; i++) {
        const r = merged[i];
        if (!r || r.skipped || !r.productDescription || !copiesAmazonWording(r.productDescription, products[i])) continue;
        console.log(`Copy guard: product ${i + 1} description copies Amazon wording; rewriting alone.`);
        const [redo] = await generateProductsBatched([products[i]], topic, productPromptTemplate, undefined, facts);
        if (redo && !redo.skipped && redo.productDescription && !copiesAmazonWording(redo.productDescription, products[i]) && !descriptionDrifts(redo.productDescription, products[i])) merged[i] = { ...redo, index: i };
      }
    }
    return merged;
  }
  const MIN_DESC_LEN = 40;
  const batchEnabled = (Deno.env.get("LISTICLE_BATCH_MODE") ?? "1") !== "0";
  const limits = extractProductLimits(productPromptTemplate);

  // No model override — use whatever model the user selected for the whole template.
  const batchModelOverride: string | undefined = undefined;

  // Per-product fallback used when batching fails or yields a weak result.
  const fallbackOne = async (product: AmazonProduct, i: number): Promise<BatchedProductResult> => {
    const sheet = facts ? productFactSheet(product) : '';
    const filled = productPromptTemplate
      .replace(/\{\{PRODUCT_TITLE\}\}/g, product.title)
      .replace(/\{\{TOPIC\}\}/g, topic)
      .replace(/\{product_title\}/g, product.title)
      .replace(/\{topic\}/g, topic) + (sheet ? `\n\nPRODUCT FACTS (from Amazon):\n${sheet}\n\nDescribe only what these facts say. Name what the item is in the first sentence and explain why it suits "${topic}". Never invent features or talk about other gifts. Use your own words; never copy the facts word for word and never list recipients.` : '');
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const { description, displayTitle } = await generateProductContentCombined(product.title, topic, filled);
        if (description && !isRefusalDescription(description)) return { index: i, skipped: false, product, productDescription: enforceDescriptionLimits(description, limits), displayTitle };
      }
      return { index: i, skipped: true };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/rate.?limit|429/i.test(msg)) {
        console.log(`fallbackOne[${i}] rate-limited, retrying in 8s...`);
        await new Promise(r => setTimeout(r, 8000));
        try {
          const { description, displayTitle } = await generateProductContentCombined(product.title, topic, filled);
          if (description) return { index: i, skipped: false, product, productDescription: enforceDescriptionLimits(description, limits), displayTitle };
        } catch {}
      }
    }
    return { index: i, skipped: true };
  };


  if (!batchEnabled || products.length === 0) {
    console.log(`Batched product mode DISABLED — falling back to per-product (${products.length} products).`);
    return mapWithConcurrency(products, MAX_CONCURRENT_PRODUCT_AI, fallbackOne);
  }

  // COST-OPTIMIZED prompt: instructions appear ONCE in the system block,
  // per-product entries carry only the (compacted) Amazon title.
  // Reduces input tokens ~60-75% vs. repeating template per product.
  // Mistral prefix-caches identical system blocks across calls in the same job
  // for an additional discount on subsequent topics in a bulk run.

  // Fill template ONCE using a placeholder the model will substitute per product.
  const sharedDescriptionRules = productPromptTemplate
    .replace(/\{\{PRODUCT_TITLE\}\}/g, '__PRODUCT_TITLE__')
    .replace(/\{product_title\}/g, '__PRODUCT_TITLE__')
    .replace(/\{\{TOPIC\}\}/g, topic)
    .replace(/\{topic\}/g, topic);

  const systemPrompt = `Generate product descriptions and short rewritten titles.

DESCRIPTION RULES (substitute the product's AMAZON_TITLE wherever you see __PRODUCT_TITLE__):
${sharedDescriptionRules}
${facts ? `\nFACTS RULE: each product comes with FACTS from Amazon. Describe only what its FACTS and AMAZON_TITLE say. Name what the item actually is (mug, blanket, tumbler...) in the first sentence and explain why it suits the topic. Never invent features, never describe a different item, never talk about other gifts. Never copy FACTS lines or start with the brand code.\n` : ''}
TITLE RULES: rewrite AMAZON_TITLE into 3-6 words starting with the capitalized brand, then product type + 1-2 descriptors. No numbers, years, sizes, models, quotes, topic, or occasion.

OUTPUT FORMAT — repeat per product, in order, nothing else:
===PRODUCT N===
<two description paragraphs separated by a blank line>
|||TITLE_BLOCK|||
<short rewritten title>
===END===

Do NOT add category labels, headings, taglines, or dash-wrapped section names. The description is plain prose only. Do NOT append the product name, brand, a short tagline, a category label, a CTA, or any line shorter than 10 words after the description paragraphs. Never repeat AMAZON_TITLE as a line. Write the literal token |||TITLE_BLOCK||| exactly as shown. Between the last description paragraph and |||TITLE_BLOCK||| there must be only a single blank line — nothing else.`;

  const productList = products.map((p, i) =>
    `===PRODUCT ${i + 1}===\nAMAZON_TITLE: ${compactAmazonTitle(p.title)}${facts ? (() => { const sh = productFactSheet(p); return sh ? `\nFACTS:\n${sh}` : ''; })() : ''}`
  ).join('\n\n');

  // Re-state any strict per-product limits the user wrote into productPromptTemplate
  // at the END of the user message. Small models (esp. ministral-3b) weight the
  // tail of the prompt strongest, so this counteracts the long shared cache
  // preamble at the head of the message without breaking the cache.
  const limitHints: string[] = [];
  if (limits.maxWords) limitHints.push(`max ${limits.maxWords} words total per product (stop writing when you hit this number)`);
  if (limits.maxSentences) limitHints.push(`max ${limits.maxSentences} sentences per product`);
  if (limits.paragraphs) limitHints.push(`exactly ${limits.paragraphs} paragraph${limits.paragraphs === 1 ? '' : 's'} per product`);
  const hardLimitsTail = limitHints.length
    ? `\n\nHARD LIMITS (these override any general style guidance): ${limitHints.join('; ')}. Follow the DESCRIPTION RULES in the system message exactly for every product.`
    : `\n\nFollow the DESCRIPTION RULES in the system message exactly for every product, including any word, sentence, or paragraph limits.`;

  const batchedPrompt = `Topic: ${topic}

Products (${products.length}):

${productList}

Produce the output for all ${products.length} products in order, using the strict format from the system instructions.${hardLimitsTail}`;


  let raw = '';
  try {
    console.log(`Batched product call: ${products.length} products, model=${batchModelOverride || currentModel}, sys=${systemPrompt.length}c, user=${batchedPrompt.length}c`);
    raw = await generateWithAI(batchedPrompt, true, batchModelOverride, systemPrompt);
  } catch (e) {
    console.warn('Batched product call failed, falling back per-product:', e instanceof Error ? e.message : e);
    return mapWithConcurrency(products, MAX_CONCURRENT_PRODUCT_AI, fallbackOne);
  }

  // Parse: split on ===PRODUCT N===, then split each on ---TITLE---, trim on ===END===.
  const blocks = raw.split(/===PRODUCT\s+\d+===/i).slice(1); // drop preamble
  const results: BatchedProductResult[] = new Array(products.length);
  const needsFallback: number[] = [];

  for (let i = 0; i < products.length; i++) {
    const block = blocks[i];
    if (!block) {
      needsFallback.push(i);
      continue;
    }
    // Strip trailing ===END=== and anything after it
    const cleaned = block.split(/===END===/i)[0];
    // Tolerant separator: ---TITLE--- OR a line that's just Title/TITLE (optionally
    // with markdown/colon) OR Title:/TITLE: at line start. Use the FIRST match.
    const sepRegex = /(?:^|\n)[ \t]*(?:-{2,}\s*title\s*-{2,}|(?:\*\*|#+\s*)?title(?:\*\*)?\s*[:\-]?\s*|\|{2,}\s*title(?:_block)?\s*\|{2,}|(?:[—–]|-{2,})[^\n]{1,200}?(?:[—–]|-{2,})[ \t]*)\n?/i;
    const sepMatch = cleaned.match(sepRegex);
    let descRaw: string;
    let titleRaw: string;
    if (sepMatch && sepMatch.index !== undefined) {
      descRaw = cleaned.slice(0, sepMatch.index);
      titleRaw = cleaned.slice(sepMatch.index + sepMatch[0].length);
    } else {
      descRaw = cleaned;
      titleRaw = '';
    }
    descRaw = descRaw.replace(/^\s*AMAZON_TITLE\s*:.*$/gim, '').replace(/^\s*(FACTS|Brand|Category|Specs)\s*:.*$/gim, '').replace(facts ? /^\s*-\s.*$/gm : /(?!)/, '');
    {
      const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const full = norm(products[i].title || '');
      const compact = norm(compactAmazonTitle(products[i].title || ''));
      descRaw = descRaw.split('\n').filter((ln) => {
        const n = norm(ln);
        if (!n || /[.!?]["')\]]?\s*$/.test(ln.trim())) return true;
        return !(n === full || n === compact || (n.length >= 20 && (full.startsWith(n) || n.startsWith(compact))));
      }).join('\n');
    }
    let desc = cleanDescription(descRaw);
    desc = enforceDescriptionLimits(desc, limits);
    let title = sanitizeBatchedTitle(titleRaw);

    if (!desc || desc.length < MIN_DESC_LEN || isRefusalDescription(desc)) {
      needsFallback.push(i);
      continue;
    }
    // Enforce 2-paragraph minimum — regenerate per-product if batched output is too thin
    const paraCount = desc.split(/\n\s*\n/).filter(p => p.trim().length > 0).length;
    if (paraCount < 2) {
      needsFallback.push(i);
      continue;
    }
    if (!title || title.length > 60) {
      // Title is recoverable cheaply later; use clean Amazon title for now
      title = cleanAmazonTitle(products[i].title);
    }
    results[i] = {
      index: i,
      skipped: false,
      product: products[i],
      productDescription: desc,
      displayTitle: title,
    };
  }

  if (needsFallback.length > 0) {
    console.warn(`Batched parse: ${needsFallback.length}/${products.length} products need per-product fallback.`);
    const fallbackResults = await mapWithConcurrency(needsFallback, MAX_CONCURRENT_PRODUCT_AI, (idx) =>
      fallbackOne(products[idx], idx)
    );
    for (const r of fallbackResults) results[r.index] = r;
  } else {
    console.log(`Batched product call succeeded for all ${products.length} products in one call.`);
  }

  return results;
}


// Strip common suffixes from topic to get a cleaner image search query
function stripTopicSuffixes(topic: string): string {
  const suffixes = ['net worth', 'biography', 'bio', 'salary', 'wiki', 'age', 'height', 'weight', 'income', 'career', 'lifestyle', 'family', 'house', 'cars', 'awards'];
  let cleaned = topic;
  for (const suffix of suffixes) {
    const regex = new RegExp(`\\s+${suffix}\\s*$`, 'i');
    cleaned = cleaned.replace(regex, '');
  }
  return cleaned.trim() || topic;
}

// Bing Image search via async endpoint — returns the first relevant image URL
async function searchBingImage(query: string, opts?: { recent?: boolean }): Promise<string> {
  try {
    const qft = opts?.recent ? '&qft=+filterui:age-lt43200' : '';
    const searchUrl = `https://www.bing.com/images/async?q=${encodeURIComponent(query)}&first=1&mmasync=1${qft}`;
    console.log(`Searching Bing Images for: "${query}"${opts?.recent ? ' [recent]' : ''}`);

    const response = await fetch(searchUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });

    if (!response.ok) {
      console.error('Bing Images request failed:', response.status);
      return '';
    }

    const html = await response.text();
    
    // Bing embeds image metadata as JSON in the "m" attribute of anchor tags
    // The JSON contains "murl" (media URL) for the full-size image
    const mAttrMatches = html.match(/m="({[^"]*murl[^"]*})"/gi);
    if (mAttrMatches && mAttrMatches.length > 0) {
      for (const match of mAttrMatches.slice(0, 5)) {
        try {
          const jsonStr = match.slice(3, -1).replace(/&quot;/g, '"').replace(/&amp;/g, '&');
          const data = JSON.parse(jsonStr);
          if (data.murl && /\.(jpg|jpeg|png|webp)/i.test(data.murl)) {
            console.log(`Found Bing Image: ${data.murl.substring(0, 80)}...`);
            return data.murl;
          }
        } catch {
          continue;
        }
      }
    }

    // Fallback: try regex for murl directly in HTML
    const murlMatch = html.match(/"murl"\s*:\s*"(https?:\/\/[^"]+\.(?:jpg|jpeg|png|webp)[^"]*)"/i);
    if (murlMatch) {
      const url = murlMatch[1].replace(/\\u002f/gi, '/').replace(/\\\//g, '/');
      console.log(`Found Bing Image (fallback): ${url.substring(0, 80)}...`);
      return url;
    }

    console.log('No Bing Image found for:', query);
    return '';
  } catch (error) {
    console.error('Error searching Bing Images:', error);
    return '';
  }
}

// Google Image search via HTML scraping — fallback source
async function searchGoogleImage(query: string, opts?: { recent?: boolean }): Promise<string> {
  try {
    const tbs = opts?.recent ? '&tbs=qdr:y' : '';
    const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(query)}&tbm=isch${tbs}`;
    console.log(`Searching Google Images (scrape) for: "${query}"${opts?.recent ? ' [recent]' : ''}`);

    const response = await fetch(searchUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });

    if (!response.ok) return '';
    const html = await response.text();
    
    // Try multiple patterns as Google changes their HTML frequently
    const patterns = [
      /\["(https?:\/\/[^"]+\.(?:jpg|jpeg|png|webp))",\d+,\d+\]/gi,
      /"ou":"(https?:\/\/[^"]+\.(?:jpg|jpeg|png|webp)[^"]*)"/i,
      /\["(https?:\/\/encrypted-tbn[^"]+)"/gi,
    ];
    
    for (const pattern of patterns) {
      const matches = html.match(pattern);
      if (matches && matches.length > 0) {
        const urlMatch = matches[0].match(/(https?:\/\/[^"]+)/);
        if (urlMatch && !urlMatch[1].includes('encrypted-tbn0')) {
          console.log(`Found Google Image: ${urlMatch[1].substring(0, 80)}...`);
          return urlMatch[1];
        }
      }
    }
    
    console.log('No Google Image found for:', query);
    return '';
  } catch (error) {
    console.error('Error searching Google Images:', error);
    return '';
  }
}

// PRIMARY: Use Searlo (structured Google search API) to find outbound social profile URLs.
// Replaces the prior Firecrawl-based SERP render — Searlo returns the same outbound links
// without the cost / latency of a full JS page render.
async function searchSocialsViaSearlo(name: string): Promise<{
  instagram?: string; facebook?: string; twitter?: string; youtube?: string; tiktok?: string;
}> {
  const result: { instagram?: string; facebook?: string; twitter?: string; youtube?: string; tiktok?: string } = {};
  const apiKey = Deno.env.get('SEARLO_API_KEY');
  if (!apiKey) {
    console.log('Searlo socials: SEARLO_API_KEY not set, skipping');
    return result;
  }

  // Same reserved-path + matcher rules used previously for the Firecrawl flow.
  const reservedIG = new Set(['explore','reel','reels','p','tv','stories','about','accounts','directory','privacy','terms','legal','i','session','developer','web','direct']);
  const reservedFB = new Set(['sharer','sharer.php','login','login.php','help','help.php','privacy','policies','policy.php','recover','events','groups','marketplace','gaming','watch','watch.php','pages','public','business','ads','dialog','plugins','legal','about','settings','home','search']);
  const reservedTW = new Set(['share','intent','home','about','help','privacy','tos','login','signup','i','search','hashtag','explore','notifications','messages','settings','compose']);
  const reservedYT = new Set(['watch','results','shorts','playlist','feed','about','channels','gaming','music','movies','tv','live','trending','premium','embed']);
  const reservedTT = new Set(['discover','foryou','for_you','tag','trending','live','about','login','signup']);

  const matchers: Array<{
    key: 'instagram'|'facebook'|'twitter'|'youtube'|'tiktok';
    regex: RegExp;
    reserved: Set<string>;
    canonical: (h: string) => string;
  }> = [
    { key: 'instagram', regex: /^https?:\/\/(?:www\.)?instagram\.com\/([A-Za-z0-9_.]{2,30})\/?(?:[?#].*)?$/i, reserved: reservedIG, canonical: (h) => `https://instagram.com/${h.replace(/^@/, '')}` },
    { key: 'facebook',  regex: /^https?:\/\/(?:www\.|m\.)?facebook\.com\/([A-Za-z0-9.]{2,50})\/?(?:[?#].*)?$/i, reserved: reservedFB, canonical: (h) => `https://facebook.com/${h}` },
    { key: 'twitter',   regex: /^https?:\/\/(?:www\.)?(?:twitter|x)\.com\/([A-Za-z0-9_]{2,20})\/?(?:[?#].*)?$/i, reserved: reservedTW, canonical: (h) => `https://x.com/${h.replace(/^@/, '')}` },
    { key: 'youtube',   regex: /^https?:\/\/(?:www\.|m\.)?youtube\.com\/(@[A-Za-z0-9_.-]{2,40}|c\/[A-Za-z0-9_.-]{2,40}|channel\/[A-Za-z0-9_-]{2,40}|user\/[A-Za-z0-9_.-]{2,40})\/?(?:[?#].*)?$/i, reserved: reservedYT, canonical: (h) => `https://youtube.com/${h}` },
    { key: 'tiktok',    regex: /^https?:\/\/(?:www\.)?tiktok\.com\/(@[A-Za-z0-9_.]{2,30})\/?(?:[?#].*)?$/i, reserved: reservedTT, canonical: (h) => `https://tiktok.com/${h}` },
  ];

  // Reads the post's single shared paid search instead of buying its own.
  async function searlo(query: string, _timeoutMs = 8000): Promise<string[]> {
    const pool = await ensureEvidencePool(name);
    if (!pool) return [];
    const items = evidenceItemsFor(query, 20);
    const links = items.map(i => i.link).filter(Boolean);
    console.log(`Searlo socials: ${links.length} pooled links for "${query.substring(0, 60)}" (0 credits)`);
    return links;
  }

  function pickFromLinks(links: string[]) {
    for (const rawLink of links) {
      if (typeof rawLink !== 'string') continue;
      let url = rawLink;
      const redirMatch = url.match(/^https?:\/\/(?:www\.)?google\.[^/]+\/url\?(?:[^&]*&)*(?:q|url)=([^&]+)/i);
      if (redirMatch) {
        try { url = decodeURIComponent(redirMatch[1]); } catch { /* ignore */ }
      }
      const cleanUrl = url.split('#')[0].split('?')[0];
      for (const matcher of matchers) {
        if (result[matcher.key]) continue;
        const mm = cleanUrl.match(matcher.regex) || url.match(matcher.regex);
        if (!mm) continue;
        const handleRaw = mm[1];
        const firstSeg = handleRaw.replace(/^@/, '').split('/')[0].toLowerCase();
        if (matcher.reserved.has(firstSeg) || firstSeg.length < 2) continue;
        result[matcher.key] = matcher.canonical(handleRaw);
        console.log(`Searlo socials: ${matcher.key} =`, result[matcher.key]);
      }
    }
  }

  const countFound = () => (['instagram','facebook','twitter','youtube','tiktok'] as const).filter((k) => !!result[k]).length;

  try {
    // FREE FIRST: the bio cascade may already have run the same multi-platform
    // site: search for this owner. Reuse those links instead of paying again.
    const cachedLinks = getSocialLinks(name);
    if (cachedLinks.length > 0) {
      console.log(`Searlo socials: reusing ${cachedLinks.length} cached links for "${name}" (0 credits)`);
      pickFromLinks(cachedLinks);
    }

    if (countFound() === 0) {
      // Read the shared pool. If nothing in it is about this owner at all
      // (e.g. we pooled a fictional character and now need the actor), spend the
      // one allowed refine credit on the correct name.
      await ensureEvidencePool(name);
      if (!evidenceMentionsSubject(name)) {
        await refineEvidencePool(name, `socials owner "${name}" absent from pool`);
      }
      const linksA = await searlo(`"${name}" site:instagram.com OR site:facebook.com OR site:twitter.com OR site:x.com OR site:tiktok.com OR site:youtube.com`);
      putSocialLinks(name, linksA);
      pickFromLinks(linksA);
    }

    // Query C: only if we still have nothing at all.
    if (countFound() === 0) {
      const linksC = await searlo(`${name} instagram facebook tiktok`);
      putSocialLinks(name, linksC);
      pickFromLinks(linksC);
    }
    return result;
  } catch (e) {
    console.error('Searlo social scrape error:', e);
    return result;
  }
}

// Canonical money formatter: always prints an amount in the largest sensible

// unit, so a source that lists "2107 Million" becomes "$2.11 Billion".
function formatUsdFigure(v: number): string {
  if (!isFinite(v) || v <= 0) return '';
  if (v >= 1e9) return `$${+(v / 1e9).toFixed(2)} Billion`;
  if (v >= 1e6) return `$${+(v / 1e6).toFixed(2)} Million`;
  if (v >= 1e3) return `$${+(v / 1e3).toFixed(2)} Thousand`;
  return `$${Math.round(v)}`;
}

// Rewrite out-of-scale wording: "$2107 Million" -> "$2.11 Billion",
// "$1500 Thousand" -> "$1.5 Million". Leaves in-scale amounts untouched.
function rollUpMoneyUnits(s: string): string {
  if (!s) return s;
  return s.replace(/\$\s*([\d,]+(?:\.\d+)?)\s*(million|billion|thousand|k)\b/gi, (full, num: string, unit: string) => {
    const n = parseFloat(num.replace(/,/g, ''));
    if (!isFinite(n) || n < 1000) return full;
    const u = unit.toLowerCase();
    const mult = u.startsWith('b') ? 1e9 : u.startsWith('m') ? 1e6 : 1e3;
    return formatUsdFigure(n * mult) || full;
  });
}

// Free net-worth snippet scrape (Bing + DuckDuckGo + Yahoo HTML, plus a Bing
// site-search for the subject's Forbes profile and rich-list pages). Used to
// resolve a figure without spending a paid search credit. Returns plain text.
async function freeNetWorthSnippets(name: string): Promise<string> {
  const q = `${name} net worth`;

  const qForbes = `${name} net worth site:forbes.com OR site:wealthrank.in OR site:celebritynetworth.com`;
  const urls = [
    `https://www.bing.com/search?q=${encodeURIComponent(q)}&setlang=en-US&cc=US&count=30`,
    `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`,
    `https://search.yahoo.com/search?p=${encodeURIComponent(q)}`,
    `https://www.bing.com/search?q=${encodeURIComponent(qForbes)}&setlang=en-US&cc=US&count=20`,
  ];

  const chunks: string[] = [];
  await Promise.all(urls.map(async (u) => {
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 8000);
      const r = await fetch(u, {
        signal: ctl.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });
      clearTimeout(timer);
      if (!r.ok) return;
      const html = await r.text();
      const text = html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"')
        .replace(/\s+/g, ' ')
        .trim();
      if (text) chunks.push(text.slice(0, 8000));
    } catch { /* free source — a miss is fine */ }
  }));
  return chunks.join('\n');
}

// Free biography pages: IMDb bio plus the strongest biography-style results on
// page one of Bing/DuckDuckGo. Used before any paid search so lesser-known
// subjects still get real sourced facts instead of an invented article.
const BIO_HOST_ALLOW = [
  'imdb.com', 'wikipedia.org', 'wikiwand.com', 'britannica.com', 'famousbirthdays.com',
  'biography.com', 'thefamouspeople.com', 'allmovie.com', 'allmusic.com', 'discogs.com',
  'rottentomatoes.com', 'tvguide.com', 'forbes.com', 'people.com', 'variety.com',
  'deadline.com', 'hollywoodreporter.com', 'billboard.com', 'espn.com', 'olympics.com',
  'boxofficemojo.com', 'goodreads.com', 'iafd.com', 'adultfilmdatabase.com',
];

function htmlToText(html: string, cap = 6000): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, cap);
}

async function fetchTextWithTimeout(url: string, timeoutMs = 8000): Promise<string | null> {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    const r = await fetch(url, {
      signal: ctl.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    clearTimeout(timer);
    if (!r.ok) return null;
    return await r.text();
  } catch { return null; }
}

// Returns { block, hosts } — a research block of free biography material.
async function fetchFreeBioPages(name: string): Promise<{ block: string; hosts: string[] }> {
  const tokens = name.toLowerCase().split(/\s+/).filter((t) => t.length > 2);
  const searchUrls = [
    `https://www.bing.com/search?q=${encodeURIComponent(`${name} biography born age career`)}&setlang=en-US&cc=US&count=25`,
    `https://html.duckduckgo.com/html/?q=${encodeURIComponent(`${name} imdb biography`)}`,
  ];

  const candidates = new Map<string, string>(); // url -> host
  await Promise.all(searchUrls.map(async (su) => {
    const html = await fetchTextWithTimeout(su);
    if (!html) return;
    const decoded = html.replace(/&amp;/g, '&').replace(/&#x2F;/gi, '/');
    const urls = decoded.match(/https?:\/\/[^\s"'<>)]+/g) || [];
    for (const raw of urls) {
      let u = raw.replace(/[),.]+$/, '');
      // DuckDuckGo wraps results in /l/?uddg=<encoded>
      const wrapped = u.match(/uddg=([^&]+)/);
      if (wrapped) { try { u = decodeURIComponent(wrapped[1]); } catch { continue; } }
      let host = '';
      try { host = new URL(u).hostname.replace(/^www\./, ''); } catch { continue; }
      const allowed = BIO_HOST_ALLOW.find((h) => host === h || host.endsWith(`.${h}`));
      if (!allowed) continue;
      if (/\/(search|find|list|news|videos|images|photos|tag)\b/i.test(u)) continue;
      if (candidates.size >= 6) break;
      if (!candidates.has(u)) candidates.set(u, allowed);
    }
  }));

  const picks = Array.from(candidates.entries()).slice(0, 4);
  const blocks: string[] = [];
  const hosts: string[] = [];
  await Promise.all(picks.map(async ([u, host]) => {
    const html = await fetchTextWithTimeout(u);
    if (!html) return;
    const text = htmlToText(html, 9000);
    if (text.length < 300) return;
    // Only keep pages that actually name the subject.
    const lower = text.toLowerCase();
    const named = tokens.length ? tokens.filter((t) => lower.includes(t)).length >= Math.max(1, tokens.length - 1) : false;
    if (!named) return;
    // Keep sentences that carry facts, drop navigation noise.
    const sentences = text.split(/(?<=[.!?])\s+/).filter((s) => {
      if (s.length < 40 || s.length > 400) return false;
      return /\b(born|birth|age|grew up|raised|family|married|spouse|children|parents|school|university|college|career|debut|starred|appeared|released|signed|won|nominated|net worth|salary|earn|awards?|film|series|album|book|company|founded)\b/i.test(s);
    }).slice(0, 14);
    if (!sentences.length) return;
    hosts.push(host);
    blocks.push(`[${host}] ${sentences.join(' ')}`.slice(0, 1800));
  }));

  return { block: blocks.join('\n\n'), hosts };
}

// FALLBACK: Scrape Google Search HTML directly for social profile links.
async function searchGoogleSocialProfiles(name: string): Promise<{
  instagram?: string; facebook?: string; twitter?: string; youtube?: string; tiktok?: string;
}> {
  const result: { instagram?: string; facebook?: string; twitter?: string; youtube?: string; tiktok?: string } = {};
  try {
    const query = `${name} official instagram facebook x twitter youtube tiktok`;
    const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(query)}&hl=en&gl=us`;
    console.log(`Searching Google for social profiles: "${query}"`);

    const response = await fetch(searchUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (!response.ok) {
      console.log('Google social search HTTP', response.status);
      return result;
    }
    let html = await response.text();
    // Decode common HTML entities so URL regexes match cleanly
    html = html.replace(/&amp;/g, '&').replace(/&#x2F;/gi, '/').replace(/&#47;/g, '/').replace(/&quot;/g, '"');

    // Reserved/generic platform paths that aren't real profiles
    const reserved = new Set([
      'share','explore','reel','reels','p','tv','stories','watch','sharer','intent','home','about',
      'help','privacy','terms','login','signup','search','hashtag','tag','channel','user','c','embed',
      'feed','results','trending','discover','foryou','for_you','music','live','directory','pages',
      'public','policies','legal','i','settings','accounts','session','dialog','plugins','sharer.php',
      'recover','login.php','help.php','policy.php','events','groups','marketplace','gaming','watch.php'
    ]);

    // Collect every URL referenced in the page from multiple Google HTML patterns
    const urlSet = new Set<string>();
    const addUrl = (u: string) => {
      try { urlSet.add(decodeURIComponent(u)); } catch { urlSet.add(u); }
    };

    // Pattern 1: classic /url?q=<real>
    const urlQRegex = /\/url\?(?:[^"'\s]*?&)?(?:q|url)=(https?:\/\/[^&"'\s<>]+)/gi;
    let m: RegExpExecArray | null;
    while ((m = urlQRegex.exec(html)) !== null) addUrl(m[1]);

    // Pattern 2: Google's mobile/AMP redirector /imgres?imgrefurl=<real>
    const imgrefRegex = /imgrefurl=(https?:\/\/[^&"'\s<>]+)/gi;
    while ((m = imgrefRegex.exec(html)) !== null) addUrl(m[1]);

    // Pattern 3: bare platform URLs anywhere in the HTML (href attrs, JSON blobs, data-* attrs)
    const bareRegex = /https?:\/\/(?:www\.|m\.)?(?:instagram\.com|facebook\.com|twitter\.com|x\.com|youtube\.com|tiktok\.com)\/[A-Za-z0-9_@.\-/?=&%#]+/gi;
    let b: RegExpExecArray | null;
    while ((b = bareRegex.exec(html)) !== null) urlSet.add(b[0]);

    // Pattern 4: protocol-less mentions like "www.instagram.com/handle" — promote to https://
    const noProtoRegex = /\b(?:www\.|m\.)?(instagram\.com|facebook\.com|twitter\.com|x\.com|youtube\.com|tiktok\.com)\/([A-Za-z0-9_@.\-/]+)/gi;
    let n: RegExpExecArray | null;
    while ((n = noProtoRegex.exec(html)) !== null) {
      urlSet.add(`https://${n[0].replace(/^https?:\/\//i, '')}`);
    }

    const allUrls = Array.from(urlSet);
    console.log(`Google social: collected ${allUrls.length} candidate URLs`);
    if (allUrls.length > 0) {
      console.log(`Google social: sample URLs:`, allUrls.slice(0, 8).join(' | '));
    }

    // Platform matchers — strict, profile/channel only
    const matchers: Array<{
      key: 'instagram'|'facebook'|'twitter'|'youtube'|'tiktok';
      regex: RegExp;
      canonical: (handle: string) => string;
    }> = [
      { key: 'instagram', regex: /^https?:\/\/(?:www\.)?instagram\.com\/([A-Za-z0-9_.]{2,30})\/?(?:[?#].*)?$/i, canonical: (h) => `https://instagram.com/${h.replace(/^@/, '')}` },
      { key: 'facebook',  regex: /^https?:\/\/(?:www\.|m\.)?facebook\.com\/([A-Za-z0-9.]{2,50})\/?(?:[?#].*)?$/i, canonical: (h) => `https://facebook.com/${h}` },
      { key: 'twitter',   regex: /^https?:\/\/(?:www\.)?(?:twitter|x)\.com\/([A-Za-z0-9_]{2,20})\/?(?:[?#].*)?$/i, canonical: (h) => `https://x.com/${h.replace(/^@/, '')}` },
      { key: 'youtube',   regex: /^https?:\/\/(?:www\.|m\.)?youtube\.com\/(@[A-Za-z0-9_.-]{2,40}|c\/[A-Za-z0-9_-]{2,40}|channel\/[A-Za-z0-9_-]{2,40}|user\/[A-Za-z0-9_-]{2,40})\/?(?:[?#].*)?$/i, canonical: (h) => `https://youtube.com/${h}` },
      { key: 'tiktok',    regex: /^https?:\/\/(?:www\.)?tiktok\.com\/(@[A-Za-z0-9_.]{2,30})\/?(?:[?#].*)?$/i, canonical: (h) => `https://tiktok.com/${h}` },
    ];

    for (const url of allUrls) {
      for (const matcher of matchers) {
        if (result[matcher.key]) continue;
        const mm = url.match(matcher.regex);
        if (!mm) continue;
        const handleRaw = mm[1];
        const handleKey = handleRaw.replace(/^@/, '').split('/')[0].toLowerCase();
        if (reserved.has(handleKey) || handleKey.length < 2) continue;
        result[matcher.key] = matcher.canonical(handleRaw);
        console.log(`Google social: ${matcher.key} =`, result[matcher.key]);
      }
    }

    return result;
  } catch (error) {
    console.error('Error searching Google for social profiles:', error);
    return result;
  }
}

// Generate featured image by overlaying post title on the static template banner
// Overlay title text on any image (custom or template)
async function overlayTitleOnImage(imageUrl: string, topic: string): Promise<string> {
  try {
    const { Image, TextLayout } = await import("https://deno.land/x/imagescript@1.3.0/mod.ts");

    const titleCased = topic.split(' ').map(w => 
      w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
    ).join(' ');

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const fontUrl = `${supabaseUrl}/storage/v1/object/public/featured-templates/Outfit-Regular.ttf`;

    console.log(`Overlaying title on image for: "${titleCased}"`);

    // Fetch image and font in parallel
    const [imgResp, fontResp] = await Promise.all([
      fetch(imageUrl),
      fetch(fontUrl),
    ]);

    if (!imgResp.ok || !fontResp.ok) {
      console.error('Failed to fetch image or font for overlay');
      return imageUrl; // Return raw URL as fallback
    }

    const [imgData, fontData] = await Promise.all([
      imgResp.arrayBuffer(),
      fontResp.arrayBuffer(),
    ]);

    const image = await Image.decode(new Uint8Array(imgData));
    const font = new Uint8Array(fontData);

    // Render the title text as a separate image
    const textLayout = new TextLayout({
      maxWidth: image.width - 80,
      wrapStyle: 'word',
      verticalAlign: 'center',
      horizontalAlign: 'middle',
    });

    const textImage = await Image.renderText(
      font,
      55, // font scale
      titleCased,
      0xFFFFFFFF, // white color (RGBA)
      textLayout,
    );

    // Center the text on the lower portion of the banner
    const x = Math.floor((image.width - textImage.width) / 2);
    const y = Math.floor(image.height * 0.55);

    image.composite(textImage, x, y);

    // Save the titled banner as a public file. A data: URL cannot pass through the
    // image proxy, so publishing stripped it and the post went out with no banner.
    const encoded = await image.encodeJPEG(88);
    const saved = await saveTitleBanner(encoded, titleCased, imageUrl);
    if (saved) {
      console.log('Title overlay applied and saved:', saved);
      return saved;
    }
    console.warn('Title banner could not be saved — using the banner without the title');
    return imageUrl;
  } catch (error) {
    console.error('Error overlaying title on image:', error);
    return imageUrl; // Return raw URL as fallback
  }
}

async function saveTitleBanner(bytes: Uint8Array, title: string, sourceUrl: string): Promise<string> {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) return '';
  try {
    const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${sourceUrl}|${title}`));
    const hash = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
    const path = bannerFileName(title, hash);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15000);
    const r = await fetch(`${supabaseUrl}/storage/v1/object/featured-templates/${path}`, {
      method: 'POST',
      signal: ctl.signal,
      headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey, 'Content-Type': 'image/jpeg', 'x-upsert': 'true', 'cache-control': 'max-age=31536000' },
      body: bytes as unknown as BodyInit,
    });
    clearTimeout(timer);
    if (!r.ok) {
      console.error(`Title banner upload failed: ${r.status} ${(await r.text().catch(() => '')).slice(0, 160)}`);
      return '';
    }
    await r.body?.cancel().catch(() => {});
    return `${supabaseUrl}/storage/v1/object/public/featured-templates/${path}`;
  } catch (e) {
    console.error('Title banner upload error:', e instanceof Error ? e.message : e);
    return '';
  }
}

async function generateFeaturedImage(topic: string): Promise<string> {
  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const templateUrl = `${supabaseUrl}/storage/v1/object/public/featured-templates/banner-template.png`;
  return overlayTitleOnImage(templateUrl, topic);
}

// DuckDuckGo image search via HTML scraping — third fallback source
async function searchDuckDuckGoImage(query: string, opts?: { recent?: boolean }): Promise<string> {
  try {
    // DDG uses a 2-step flow: hit the HTML page to get a vqd token, then call i.js
    const tokenUrl = `https://duckduckgo.com/?q=${encodeURIComponent(query)}&iar=images&iax=images&ia=images`;
    const tokRes = await fetch(tokenUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (!tokRes.ok) return '';
    const tokHtml = await tokRes.text();
    const vqdM = tokHtml.match(/vqd=['"]?([\d-]+)['"]?/);
    if (!vqdM) return '';
    const vqd = vqdM[1];
    const dfParam = opts?.recent ? 'y' : '';
    const apiUrl = `https://duckduckgo.com/i.js?l=us-en&o=json&q=${encodeURIComponent(query)}&vqd=${vqd}&f=,,,,,${dfParam ? ',df:' + dfParam : ''}&p=1`;
    const apiRes = await fetch(apiUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
        'Referer': 'https://duckduckgo.com/',
        'X-Requested-With': 'XMLHttpRequest',
      },
    });
    if (!apiRes.ok) return '';
    const data = await apiRes.json().catch(() => null);
    const results = data?.results;
    if (!Array.isArray(results) || results.length === 0) return '';
    for (const r of results.slice(0, 5)) {
      const u: string = r?.image || r?.thumbnail || '';
      if (u && /^https?:\/\//i.test(u) && /\.(jpg|jpeg|png|webp)/i.test(u)) {
        console.log(`Found DDG Image: ${u.substring(0, 80)}...`);
        return u;
      }
    }
    return '';
  } catch (error) {
    console.error('Error searching DDG Images:', error);
    return '';
  }
}

type ImageSource = 'google' | 'bing' | 'ddg';
type ImageCandidate = { url: string; source: ImageSource; query: string; title?: string; pageUrl?: string; width?: number; height?: number };

function extractImageDimsFromUrl(url: string): { width?: number; height?: number } {
  const m = url.match(/(?:^|[^0-9])([3-9]\d{2,4})\s*[xX]\s*([3-9]\d{2,4})(?:[^0-9]|$)/);
  if (!m) return {};
  return { width: parseInt(m[1], 10), height: parseInt(m[2], 10) };
}

function decodeLooseUrl(value: string): string {
  return value.replace(/\\u002f/gi, '/').replace(/\\\//g, '/').replace(/&amp;/g, '&');
}

async function searchBingImageCandidates(query: string, opts?: { recent?: boolean }): Promise<ImageCandidate[]> {
  progress(`Searching Bing images: "${query.slice(0, 60)}"`);
  try {
    const qft = opts?.recent ? '&qft=+filterui:age-lt43200' : '';
    const searchUrl = `https://www.bing.com/images/async?q=${encodeURIComponent(query)}&first=1&mmasync=1${qft}`;
    const response = await fetch(searchUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (!response.ok) return [];
    const html = await response.text();
    const candidates: ImageCandidate[] = [];
    const seen = new Set<string>();
    const mAttrMatches = html.match(/m="({[^"}]*murl[^"}]*})"/gi) || [];
    for (const match of mAttrMatches.slice(0, 18)) {
      try {
        const data = JSON.parse(match.slice(3, -1).replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
        const url = decodeLooseUrl(data?.murl || '');
        if (!url || seen.has(url) || !/\.(jpg|jpeg|png|webp)(?:[?#].*)?$/i.test(url)) continue;
        seen.add(url);
        candidates.push({ url, source: 'bing', query, title: data?.t || data?.desc || '', pageUrl: data?.purl || '', ...extractImageDimsFromUrl(url) });
      } catch { /* ignore malformed Bing metadata */ }
    }
    const murlRe = /"murl"\s*:\s*"(https?:\/\/[^"\s]+?\.(?:jpg|jpeg|png|webp)(?:[^"\s]*)?)"/gi;
    let m: RegExpExecArray | null;
    while ((m = murlRe.exec(html)) !== null && candidates.length < 18) {
      const url = decodeLooseUrl(m[1]);
      if (seen.has(url)) continue;
      seen.add(url);
      candidates.push({ url, source: 'bing', query, ...extractImageDimsFromUrl(url) });
    }
    return candidates;
  } catch (error) {
    console.error('Error searching Bing image candidates:', error);
    return [];
  }
}

async function searchGoogleImageCandidates(query: string, opts?: { recent?: boolean }): Promise<ImageCandidate[]> {
  progress(`Searching Google images: "${query.slice(0, 60)}"`);
  try {
    const tbs = opts?.recent ? '&tbs=qdr:y' : '';
    const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(query)}&tbm=isch${tbs}`;
    const response = await fetch(searchUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (!response.ok) return [];
    const html = await response.text();
    const candidates: ImageCandidate[] = [];
    const seen = new Set<string>();
    const add = (raw: string, width?: number, height?: number) => {
      const url = decodeLooseUrl(raw);
      if (!url || seen.has(url) || url.includes('encrypted-tbn') || !/\.(jpg|jpeg|png|webp)(?:[?#].*)?$/i.test(url)) return;
      seen.add(url);
      const urlDims = extractImageDimsFromUrl(url);
      candidates.push({ url, source: 'google', query, width: width || urlDims.width, height: height || urlDims.height });
    };
    const tupleRe = /\["(https?:\/\/[^"\s]+?\.(?:jpg|jpeg|png|webp)(?:[^"\s]*)?)",(\d{2,5}),(\d{2,5})\]/gi;
    let m: RegExpExecArray | null;
    while ((m = tupleRe.exec(html)) !== null && candidates.length < 18) add(m[1], parseInt(m[2], 10), parseInt(m[3], 10));
    const ouRe = /"ou":"(https?:\/\/[^"\s]+?\.(?:jpg|jpeg|png|webp)(?:[^"\s]*)?)"/gi;
    while ((m = ouRe.exec(html)) !== null && candidates.length < 18) add(m[1]);
    return candidates;
  } catch (error) {
    console.error('Error searching Google image candidates:', error);
    return [];
  }
}

async function searchDuckDuckGoImageCandidates(query: string, opts?: { recent?: boolean }): Promise<ImageCandidate[]> {
  try {
    const tokenUrl = `https://duckduckgo.com/?q=${encodeURIComponent(query)}&iar=images&iax=images&ia=images`;
    const tokRes = await fetch(tokenUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (!tokRes.ok) return [];
    const vqdM = (await tokRes.text()).match(/vqd=['"]?([\d-]+)['"]?/);
    if (!vqdM) return [];
    const dfParam = opts?.recent ? 'y' : '';
    const apiUrl = `https://duckduckgo.com/i.js?l=us-en&o=json&q=${encodeURIComponent(query)}&vqd=${vqdM[1]}&f=,,,,,${dfParam ? ',df:' + dfParam : ''}&p=1`;
    const apiRes = await fetch(apiUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
        'Referer': 'https://duckduckgo.com/',
        'X-Requested-With': 'XMLHttpRequest',
      },
    });
    if (!apiRes.ok) return [];
    const data = await apiRes.json().catch(() => null);
    const results = Array.isArray(data?.results) ? data.results : [];
    return results.slice(0, 18).map((r: any) => {
      const url = r?.image || r?.thumbnail || '';
      return { url, source: 'ddg' as const, query, title: r?.title || '', pageUrl: r?.url || '', width: Number(r?.width) || undefined, height: Number(r?.height) || undefined, ...extractImageDimsFromUrl(url) };
    }).filter((c: ImageCandidate) => /^https?:\/\//i.test(c.url) && /\.(jpg|jpeg|png|webp)(?:[?#].*)?$/i.test(c.url));
  } catch (error) {
    console.error('Error searching DDG image candidates:', error);
    return [];
  }
}

type ImageProbe = { width: number; height: number; bytes: number; source: 'metadata' | 'source' | 'proxy' };

function readImageDimensions(bytes: Uint8Array): { width?: number; height?: number } {
  if (bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { width: (bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19], height: (bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23] };
  }
  if (bytes.length >= 12 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) { i++; continue; }
      const marker = bytes[i + 1];
      const len = (bytes[i + 2] << 8) | bytes[i + 3];
      if (len < 2) break;
      if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
        return { height: (bytes[i + 5] << 8) | bytes[i + 6], width: (bytes[i + 7] << 8) | bytes[i + 8] };
      }
      i += 2 + len;
    }
  }
  if (bytes.length >= 30 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    const chunk = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
    if (chunk === 'VP8X' && bytes.length >= 30) return { width: 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16), height: 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16) };
    if (chunk === 'VP8 ' && bytes.length >= 30) return { width: bytes[26] | ((bytes[27] & 0x3f) << 8), height: bytes[28] | ((bytes[29] & 0x3f) << 8) };
  }
  return {};
}

async function probeImage(candidate: ImageCandidate): Promise<ImageProbe | null> {
  const metaWidth = candidate.width || 0;
  const metaHeight = candidate.height || 0;
  // Engine-supplied dimensions are only trusted when they are clearly NOT a
  // thumbnail. Small/square metadata is frequently the search engine's own
  // preview size, not the real asset — probing the bytes avoids accepting a
  // 612x612 comp that then gets upscaled into a blurry hero.
  const metaLooksFullSize = metaWidth >= 900 && metaHeight >= 450;
  if (metaLooksFullSize) return { width: metaWidth, height: metaHeight, bytes: 0, source: 'metadata' };
  const urls = [candidate.url, `https://images.weserv.nl/?url=${encodeURIComponent(candidate.url.replace(/^https?:\/\//i, ''))}&w=1200&we&output=jpg&q=86`];
  for (let i = 0; i < urls.length; i++) {
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 7000);
      const response = await fetch(urls[i], {
        signal: ctl.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36', 'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8' },
      });
      clearTimeout(timer);
      if (!response.ok || !(response.headers.get('content-type') || '').toLowerCase().startsWith('image/')) continue;
      const buf = new Uint8Array(await response.arrayBuffer());
      const dims = readImageDimensions(buf);
      if (dims.width && dims.height) return { width: dims.width, height: dims.height, bytes: buf.byteLength, source: i === 0 ? 'source' : 'proxy' };
    } catch { /* try next source */ }
  }
  // No decodable bytes — fall back to whatever metadata we had (may be small).
  if (metaWidth && metaHeight) return { width: metaWidth, height: metaHeight, bytes: 0, source: 'metadata' };
  return null;
}


// AI vision validator for featured-image candidates. Uses Lovable AI Gateway
// (Gemini Flash, supports vision) to inspect the actual pixels and reject:
//   - back-view / from-behind shots
//   - face-only / extreme close-up crops (we want head + shoulders or wider)
//   - logos, large text overlays, watermarks, posters, collages
//   - AI-generated / synthetic-looking imagery
//   - vertical/portrait images
//   - obviously wrong person / irrelevant subjects
// Returns { ok, reason, unavailable } — `unavailable: true` means the check
// could not run (no key, HTTP error, timeout) and must NOT be treated as a
// rejection of the image itself.
type VisionVerdict = { ok: boolean; reason: string; unavailable?: boolean; cached?: boolean };

// Last gateway error text seen by the vision checker (persisted in diagnostics).
let LAST_VISION_ERROR = '';

// Cheap model does the first pass; the stronger one is only consulted when the
// cheap one rejects on identity or cannot answer — rejections are where a wrong
// verdict costs photo quality, passes are re-checked by the name guard below.
const VISION_MODEL_CHEAP = 'google/gemini-3.1-flash-lite';
// Multimodal Z.ai model used for photo checking when the run's provider is Z.ai.
// Paid GLM-5.3-Flash is the primary again (quality); the free vision model stays
// as a secondary attempt before we leave Z.ai for the Lovable AI fallback.
const ZAI_VISION_MODEL = 'glm-5.3-flash';
const ZAI_VISION_FALLBACK = 'glm-4.6v-flash';
// Count of paid-model fallbacks used in this invocation (surfaced in diagnostics).
let ZAI_PAID_FALLBACKS = 0;
const VISION_MODEL_STRONG = 'google/gemini-3-flash-preview';
// Per-invocation counters surfaced in image_diag.
let VISION_CACHE_HITS = 0;
let VISION_ESCALATIONS = 0;
// Which checker answered each photo check in this invocation.
let VISION_MODEL_COUNTS = { gemma12b: 0, gemma4b: 0, lovable: 0, zai: 0 };

// Fictional-character mode for the featured-image pipeline. A character has no
// candid press photography — the only images that exist are film/TV stills,
// promotional art, posters and (for animation) character artwork. When this is
// set, those are ACCEPTABLE and the identity check asks about the character (or
// the actor in that role) instead of "a real person at a public appearance".
let FICTIONAL_IMAGE_CTX: { name: string; franchise?: string; portrayedBy?: string; medium?: string } | null = null;


// Fetch the image bytes ourselves (through the weserv proxy, which works fine
// server-side) and inline them as a base64 data URL. Passing a proxy URL to the
// gateway fails deterministically: the model's fetcher honours robots.txt and
// weserv disallows crawlers, so every check returned HTTP 400.
async function fetchImageAsDataUrl(imageUrl: string): Promise<string | null> {
  const stripped = imageUrl.replace(/^https?:\/\//i, '');
  // 640px is plenty for every question the checker asks (orientation, sharpness,
  // watermarks, identity) and costs a fraction of the image tokens a 1024px
  // upload did. Real resolution is measured for free from the search result.
  const urls = [
    `https://images.weserv.nl/?url=${encodeURIComponent(stripped)}&w=640&we&output=jpg&q=70`,
    imageUrl,
    `https://images.weserv.nl/?url=${encodeURIComponent(stripped)}&w=640&we&output=jpg&q=70`,
    imageUrl,
  ];

  for (const u of urls) {

    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 12000);
      const r = await fetch(u, { signal: ctl.signal, headers: { 'User-Agent': 'Mozilla/5.0' } });
      clearTimeout(timer);
      if (!r.ok) continue;
      const buf = new Uint8Array(await r.arrayBuffer());
      if (buf.byteLength < 2000) continue;
      // Keep the payload small — ~6MB of raw bytes is the practical ceiling.
      if (buf.byteLength > 6_000_000) continue;
      let bin = '';
      const CHUNK = 0x8000;
      for (let i = 0; i < buf.length; i += CHUNK) {
        bin += String.fromCharCode(...buf.subarray(i, i + CHUNK));
      }
      const ct = (r.headers.get('content-type') || '').toLowerCase();
      const mime = ct.startsWith('image/') ? ct.split(';')[0] : 'image/jpeg';
      return `data:${mime};base64,${btoa(bin)}`;
    } catch { /* try next */ }
  }
  return null;
}

// The exact URL the WordPress post will render. MUST stay identical to
// toProxiedImageUrl() in publish-post and bulk-generate, otherwise the delivery
// gate below validates a URL that is not the one readers load.
function toProxiedImageUrl(src: string): string {
  if (!src) return src;
  const stripped = src.replace(/^https?:\/\//i, '');
  return `https://images.weserv.nl/?url=${encodeURIComponent(stripped)}&w=1600&we&output=jpg&q=88`;
}

async function fetchIsImage(url: string, timeoutMs = 12000, minBytes = 5000): Promise<boolean> {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    const r = await fetch(url, {
      signal: ctl.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36' },
    });
    clearTimeout(timer);
    if (!r.ok) { await r.body?.cancel().catch(() => {}); return false; }
    const ct = (r.headers.get('content-type') || '').toLowerCase();
    const buf = await r.arrayBuffer().catch(() => null);
    if (!buf) return false;
    // weserv answers refused hosts with a small JSON error body and HTTP 404/200,
    // so content-type + plausible size is the reliable signal.
    return ct.startsWith('image/') && buf.byteLength > minBytes;
  } catch {
    return false;
  }
}

// Can this candidate actually be displayed in the published article?
// 'proxy'  = the weserv URL the post renders works.
// 'direct' = the proxy refuses the host (403/302) but the source hot-links fine.
// null     = neither works — never publish it, a broken <img> is worse than none.
async function checkImageDelivery(src: string): Promise<'proxy' | 'direct' | null> {
  if (!src) return null;
  if (await fetchIsImage(toProxiedImageUrl(src))) return 'proxy';
  if (await fetchIsImage(src)) return 'direct';
  return null;
}



// Recipe template → photos are judged and searched as food, never as people.
function isFoodImageMode(): boolean { return currentTemplateType === 'recipe'; }

async function visionAttempt(imageUrl: string, subjectName: string, model: string = VISION_MODEL_CHEAP): Promise<VisionVerdict> {
  const apiKey = Deno.env.get('LOVABLE_API_KEY');
  const zaiKey = Deno.env.get('ZAI_API_KEY');
  // When the run is on Z.ai, the photo check rides the same multimodal model as the
  // writing (covered by the usage bundle). Any Z.ai failure falls back to Lovable AI.
  const useZaiFirst = currentProvider === 'zai' && !!zaiKey;
  const diKey = Deno.env.get('DEEPINFRA_API_KEY');
  if (!apiKey && !useZaiFirst && !diKey) return { ok: false, reason: 'vision-unavailable: no vision key', unavailable: true };
  if (!imageUrl) return { ok: false, reason: 'no-url' };
  try {
    const dataUrl = await fetchImageAsDataUrl(imageUrl);
    if (!dataUrl) {
      LAST_VISION_ERROR = 'could not download image bytes';
      return { ok: false, reason: 'vision-unavailable: image fetch failed', unavailable: true };
    }

    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15000);
    const foodMode = isFoodImageMode();
    const visionMessages = [
          {
            role: 'system',
            content: foodMode
              ? 'You validate featured photos for recipe blog posts. Accept any clear, appetizing real photo of food of the same kind or closely related to the dish named in the subject (it does NOT need to be the exact recipe or brand). Reject only: not food, collages, screenshots, AI-generated art, or images covered in text. Reply with ONLY a JSON object {"ok":bool,"person":"the dish you see","reason":"..."}.'
              : FICTIONAL_IMAGE_CTX
              ? 'You validate featured images for blog articles about fictional characters from films, TV, animation, comics and games. Film stills, promotional stills, key art and character artwork are ALL acceptable here. Be strict about identity: an image of a different character or an unrelated person must be rejected. Reply with ONLY a JSON object {"ok":bool,"person":"who/what you see, or unknown","reason":"..."}.'
              : 'You validate featured photos for blog articles about public figures. Be strict about identity: an image of a DIFFERENT person must always be rejected. Reply with ONLY a JSON object {"ok":bool,"person":"who you see, or unknown","reason":"..."}.',
          },
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: foodMode
                  ? `Recipe: "${subjectName}".\n\nDoes this image satisfy ALL of:\n1. A real photograph of food (not a cartoon, illustration, 3D render or obviously AI-generated image) and not blurry, pixelated or low-resolution.\n2. Prefer horizontal/landscape photos. Shows the prepared dish "${subjectName}" as the main subject. It must clearly be that exact dish — reject a different or related dish (e.g. a casserole, chili or soup when the recipe is enchiladas), raw ingredients only, a person as the main subject, a restaurant exterior, or packaging.\n3. Reject collages, grids, before/after splits, step-by-step multi-photo images, and YouTube-style thumbnails.\n4. Reject large text overlays, titles, banners, or big watermarks burned into the image. A small corner logo is acceptable.\n\nReply with JSON: {"ok": true, "person": "<dish you see>"} if ALL pass. Otherwise {"ok": false, "person": "<dish you see>", "reason": "<short reason>"}.`
                  : FICTIONAL_IMAGE_CTX
                  ? `Subject: the fictional character "${subjectName}"${FICTIONAL_IMAGE_CTX.franchise ? ` from ${FICTIONAL_IMAGE_CTX.franchise}` : ''}${FICTIONAL_IMAGE_CTX.portrayedBy ? `, played by ${FICTIONAL_IMAGE_CTX.portrayedBy}` : ''}.\n\nDoes this image satisfy ALL of:\n1. Horizontal/landscape orientation (wider than tall) and not blurry, pixelated or low-resolution.\n2. Shows the character clearly — a film/TV still, promotional still, key art, or animated/illustrated artwork of the character are all FINE. Reject only if no character is discernible.\n3. Reject collages, grids of multiple images, split images, and images that are mostly text (title treatments, credits blocks, tour/ticket banners).\n4. Reject large watermarks or stock-agency watermarking burned into the pixels. Small corner logos are acceptable.\n5. IDENTITY: the figure shown must be "${subjectName}"${FICTIONAL_IMAGE_CTX.portrayedBy ? ` (or ${FICTIONAL_IMAGE_CTX.portrayedBy} in that role)` : ''}. If you recognise a different character or an unrelated person, REJECT.\n\nReply with JSON: {"ok": true, "person": "<who you see>"} if ALL pass. Otherwise {"ok": false, "person": "<who you see, or unknown>", "reason": "<short reason>"}.`
                  : `Subject: "${subjectName}".\n\nDoes this image satisfy ALL of:\n1. Horizontal/landscape orientation (wider than tall) and not blurry, pixelated, compressed, or low-resolution.\n2. Shows a real person — not AI-generated, not a 3D render, not a cartoon.\n3. Person is facing the camera (front or 3/4 view). REJECT if shot from behind, back of head, or only side profile.\n4. Framing is head-and-shoulders or wider — NOT a tight face-only crop, mugshot, or extreme close-up.\n5. No logos, no large text overlays, no watermarks, no captions, no song lyrics, no movie posters, no album covers, no collages.\n6. Must be a public appearance, event, interview, press, candid, or single portrait photo. REJECT movie/TV/film stills, scenes from films, screenshots, character shots, promotional posters, or images where the person appears as a fictional role.\n7. IDENTITY: the person shown must actually be "${subjectName}". First identify who is in the photo. If you recognise a different public figure, or the person clearly cannot be "${subjectName}" (wrong gender, wrong ethnicity, wrong era, wrong age), REJECT. Do NOT accept an image just because it is a nice celebrity portrait. If the subject is not famous enough for you to recognise and nothing contradicts the identity, you may accept.\n\nReply with JSON: {"ok": true, "person": "<who you see>"} if ALL pass. Otherwise {"ok": false, "person": "<who you see, or unknown>", "reason": "<short reason>"}.`,
              },
              { type: 'image_url', image_url: { url: dataUrl } },
            ],
          },
        ];

    let resp: Response | null = null;
    if (useZaiFirst) {
      // Free vision model first, paid multimodal model second, Lovable AI last.
      for (const visionModel of [ZAI_VISION_MODEL, ZAI_VISION_FALLBACK]) {
        try {
          const zr = await zaiFetchWithRetry(
            {
              model: visionModel,
              messages: visionMessages,
              response_format: { type: 'json_object' },
              temperature: 0,
              max_tokens: 1024,
            },
            zaiKey!,
            ctl.signal,
            2,
          );
          if (zr.ok) {
            if (visionModel !== ZAI_VISION_MODEL) ZAI_PAID_FALLBACKS++;
            resp = zr;
            break;
          }
          const t = await zr.text().catch(() => '');
          console.log(`Vision (Z.ai ${visionModel}) http ${zr.status}: ${t.slice(0, 160)}`);
        } catch (e) {
          console.log(`Vision (Z.ai ${visionModel}) failed: ${e instanceof Error ? e.message : e}`);
        }
      }
      if (!resp) console.log('Vision (Z.ai) exhausted both models — trying DeepInfra Gemma');
    }

    // DeepInfra Gemma 12B → 4B before Lovable AI (last resort).
    let raw: string | null = null;
    if (resp) VISION_MODEL_COUNTS.zai++;
    if (!resp && diKey) {
      for (const diModel of DI_VISION_CHAIN) {
        const dctl = new AbortController();
        const dtimer = setTimeout(() => dctl.abort(), 15000);
        try {
          const dr = await fetch('https://api.deepinfra.com/v1/openai/chat/completions', {
            method: 'POST',
            signal: dctl.signal,
            headers: { Authorization: `Bearer ${diKey}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: diModel, messages: visionMessages, temperature: 0, max_tokens: 300 }),
          });
          if (!dr.ok) {
            const t = await dr.text().catch(() => '');
            LAST_VISION_ERROR = `deepinfra ${diModel} http ${dr.status}: ${t.slice(0, 120)}`;
            console.log(`Vision (DeepInfra ${diModel}) http ${dr.status}: ${t.slice(0, 160)}`);
            continue;
          }
          const dj = await dr.json();
          const p = parseVisionJson(dj?.choices?.[0]?.message?.content);
          if (!p) { console.log(`Vision (DeepInfra ${diModel}) unparseable answer`); continue; }
          raw = JSON.stringify(p);
          if (diModel === DI_VISION_PRIMARY) VISION_MODEL_COUNTS.gemma12b++; else VISION_MODEL_COUNTS.gemma4b++;
          break;
        } catch (e) {
          console.log(`Vision (DeepInfra ${diModel}) failed: ${e instanceof Error ? e.message : e}`);
        } finally { clearTimeout(dtimer); }
      }
      if (raw === null) console.log('Vision (DeepInfra Gemma) exhausted — falling back to Lovable AI');
    }

    if (!resp && raw === null) {
      if (!apiKey) {
        clearTimeout(timer);
        LAST_VISION_ERROR = 'z.ai vision failed and no LOVABLE_API_KEY for fallback';
        return { ok: false, reason: 'vision-unavailable: no fallback key', unavailable: true };
      }
      resp = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
        method: 'POST',
        signal: ctl.signal,
        headers: {
          'Lovable-API-Key': apiKey,
          'X-Lovable-AIG-SDK': 'edge-function-fetch',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ model, messages: visionMessages, response_format: { type: 'json_object' } }),
      });
      if (resp.ok) VISION_MODEL_COUNTS.lovable++;
    }
    clearTimeout(timer);
    if (raw === null) {
      if (!resp!.ok) {
        const txt = await resp!.text().catch(() => '');
        LAST_VISION_ERROR = `http ${resp!.status}: ${txt.slice(0, 160)}`;
        console.log(`Vision validate http ${resp!.status}: ${txt.slice(0, 200)}`);
        return { ok: false, reason: `vision-unavailable: http ${resp!.status}`, unavailable: true };
      }
      const j = await resp!.json();
      raw = String(j?.choices?.[0]?.message?.content || '{}');
    }
    const parsed: any = parseVisionJson(raw) || {};
    if (typeof parsed?.ok !== 'boolean') {
      return { ok: false, reason: 'vision-unavailable: unparseable response', unavailable: true };
    }
    const ok = parsed.ok === true;
    const person = String(parsed?.person || '').trim().slice(0, 60);
    // Second identity guard in code: if the model names a person whose name shares
    // no token with the subject, treat it as a wrong-person rejection even when it
    // answered ok (e.g. "Willie Nelson" returned for "DC Curry").
    if (ok && !foodMode && person && !/^(unknown|n\/?a|not sure|unrecognis|unrecogniz)/i.test(person)) {
      const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(t => t.length >= 3);
      const subjTok = norm(subjectName);
      const seenTok = norm(person);
      // For a character, naming the performer (or the franchise) is a correct
      // answer, so those tokens count as a match too.
      const allowTok = FICTIONAL_IMAGE_CTX
        ? [...subjTok, ...norm(FICTIONAL_IMAGE_CTX.portrayedBy || ''), ...norm(FICTIONAL_IMAGE_CTX.franchise || '')]
        : subjTok;
      const shares = allowTok.some(t => seenTok.includes(t));
      if (allowTok.length && seenTok.length && !shares) {
        return { ok: false, reason: `wrong person: looks like ${person}`.slice(0, 120) };
      }
    }
    const reason = `${String(parsed?.reason || (ok ? 'pass' : 'rejected'))}${person ? ` [person: ${person}]` : ''}`.slice(0, 160);
    return { ok, reason };

  } catch (e) {
    console.log('Vision validate error:', e instanceof Error ? e.message : e);
    return { ok: false, reason: 'vision-unavailable: error', unavailable: true };
  }
}

// ===== Persistent verdict cache (public.image_vision_verdicts) =====
// The same photo URL comes back for reruns, force-regenerations and repeated
// subjects. A remembered verdict costs nothing, so never pay for it twice.
async function visionCacheKey(imageUrl: string, subjectName: string): Promise<string> {
  // Character mode judges by different rules, so its verdicts live in a separate
  // keyspace — a strict-mode "movie still" reject must not block a character.
  const mode = isFoodImageMode() ? 'food2' : FICTIONAL_IMAGE_CTX ? 'fiction' : 'real';
  const norm = `${mode}|${bioSubjectKey(subjectName)}|${String(imageUrl || '').trim().toLowerCase()}`;
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(norm));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function loadVisionVerdict(cacheKey: string): Promise<VisionVerdict | null> {
  const cfg = bioCacheRest();
  if (!cfg) return null;
  try {
    const r = await fetch(
      `${cfg.url}/rest/v1/image_vision_verdicts?cache_key=eq.${encodeURIComponent(cacheKey)}&select=ok,reason&limit=1`,
      { headers: { apikey: cfg.key, Authorization: `Bearer ${cfg.key}` } },
    );
    if (!r.ok) return null;
    const rows = await r.json();
    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row || typeof row.ok !== 'boolean') return null;
    return { ok: row.ok, reason: `${row.reason || (row.ok ? 'pass' : 'rejected')} [cached]`, cached: true };
  } catch { return null; }
}

async function saveVisionVerdict(cacheKey: string, imageUrl: string, subjectName: string, v: VisionVerdict, model: string): Promise<void> {
  const cfg = bioCacheRest();
  if (!cfg) return;
  try {
    await fetch(`${cfg.url}/rest/v1/image_vision_verdicts?on_conflict=cache_key`, {
      method: 'POST',
      headers: {
        apikey: cfg.key,
        Authorization: `Bearer ${cfg.key}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify({
        cache_key: cacheKey,
        subject_key: bioSubjectKey(subjectName),
        image_url: String(imageUrl).slice(0, 2000),
        ok: v.ok,
        reason: String(v.reason || '').slice(0, 300),
        model,
      }),
    });
  } catch { /* cache write is best-effort */ }
}

// Wrapper: serves a remembered verdict for free, otherwise asks the cheap model,
// retries once when the checker itself was unavailable (so a transient gateway
// hiccup never silently discards every candidate), and escalates to the stronger
// model when the cheap one rejects on identity or cannot be understood.
async function validateImageWithVision(imageUrl: string, subjectName: string): Promise<VisionVerdict> {
  const cacheKey = imageUrl ? await visionCacheKey(imageUrl, subjectName).catch(() => '') : '';
  if (cacheKey) {
    const hit = await loadVisionVerdict(cacheKey);
    if (hit) {
      VISION_CACHE_HITS++;
      console.log(`Vision cache hit (${hit.ok ? 'ok' : 'reject'}) for: ${imageUrl.substring(0, 80)}`);
      return hit;
    }
  }

  let model = VISION_MODEL_CHEAP;
  let verdict = await visionAttempt(imageUrl, subjectName, model);
  if (verdict.unavailable) {
    console.log(`Vision retrying after unavailable (${verdict.reason})`);
    verdict = await visionAttempt(imageUrl, subjectName, model);
  }
  // Escalate: identity rejections and unreadable answers get a second opinion
  // from the stronger model before a candidate is discarded.
  const identityReject = !verdict.ok && !verdict.unavailable
    && /(different person|wrong person|not the subject|someone else|unrelated person|looks like)/i.test(verdict.reason || '');
  if (verdict.unavailable || identityReject) {
    VISION_ESCALATIONS++;
    model = VISION_MODEL_STRONG;
    console.log(`Vision escalating to ${model} (${verdict.reason})`);
    const strong = await visionAttempt(imageUrl, subjectName, model);
    if (!strong.unavailable) verdict = strong;
  }

  if (cacheKey && !verdict.unavailable) await saveVisionVerdict(cacheKey, imageUrl, subjectName, verdict, model);
  return verdict;
}



// ===== Info List item pictures (logos, product shots, screenshots) =====
// Photo check with the item rules: DeepInfra Gemma 12B → 4B, Lovable AI last.
// An unreadable answer is "unavailable", never a pass.
async function itemVisionCheck(imageUrl: string, name: string, topic: string): Promise<VisionVerdict> {
  const diKey = Deno.env.get('DEEPINFRA_API_KEY');
  const apiKey = Deno.env.get('LOVABLE_API_KEY');
  if (!diKey && !apiKey) return { ok: false, reason: 'vision-unavailable: no vision key', unavailable: true };
  const dataUrl = await fetchImageAsDataUrl(imageUrl);
  if (!dataUrl) return { ok: false, reason: 'vision-unavailable: image fetch failed', unavailable: true };
  const p = itemVisionPrompt(name, topic);
  const messages = [
    { role: 'system', content: p.system },
    { role: 'user', content: [{ type: 'text', text: p.user }, { type: 'image_url', image_url: { url: dataUrl } }] },
  ];
  const ask = async (url: string, headers: Record<string, string>, body: Record<string, unknown>) => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 12000);
    try {
      const r = await fetch(url, { method: 'POST', signal: ctl.signal, headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!r.ok) { await r.body?.cancel().catch(() => {}); return null; }
      const j = await r.json();
      return parseVisionJson(j?.choices?.[0]?.message?.content);
    } catch { return null; } finally { clearTimeout(timer); }
  };
  let parsed: { ok: boolean; person?: string; reason?: string } | null = null;
  if (diKey) {
    for (const model of DI_VISION_CHAIN) {
      parsed = await ask('https://api.deepinfra.com/v1/openai/chat/completions', { Authorization: `Bearer ${diKey}` }, { model, messages, temperature: 0, max_tokens: 200 });
      if (parsed) break;
    }
  }
  if (!parsed && apiKey) {
    parsed = await ask('https://ai.gateway.lovable.dev/v1/chat/completions', { 'Lovable-API-Key': apiKey, 'X-Lovable-AIG-SDK': 'edge-function-fetch' }, { model: VISION_MODEL_CHEAP, messages, response_format: { type: 'json_object' } });
  }
  if (!parsed) return { ok: false, reason: 'vision-unavailable: no readable answer', unavailable: true };
  return { ok: parsed.ok === true, reason: String(parsed.reason || parsed.person || (parsed.ok ? 'pass' : 'rejected')).slice(0, 120) };
}

// The official site's share picture — only when the address really carries the item's name.
async function fetchOfficialItemImage(websiteUrl: string, name: string): Promise<ItemImageCandidate | null> {
  if (!/^https?:\/\//i.test(websiteUrl || '') || !hostMatchesItem(websiteUrl, name)) return null;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch(websiteUrl, { signal: ctl.signal, headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36', Accept: 'text/html' } });
    if (!r.ok || !/html/i.test(r.headers.get('content-type') || '')) { await r.body?.cancel().catch(() => {}); return null; }
    if (!hostMatchesItem(r.url || websiteUrl, name)) { await r.body?.cancel().catch(() => {}); return null; }
    const url = ogImageFromHtml((await r.text()).slice(0, 200000), r.url || websiteUrl);
    return url && !/\.svg(?:[?#]|$)/i.test(url) ? { url, pageUrl: r.url || websiteUrl, official: true } : null;
  } catch { return null; } finally { clearTimeout(timer); }
}

function itemDisplayUrl(src: string): string {
  return `https://images.weserv.nl/?url=${encodeURIComponent(src.replace(/^https?:\/\//i, ''))}&w=900&we&output=jpg&q=85&bg=ffffff`;
}

async function searchInfolistItemImage(name: string, topic: string, websiteUrl: string, budgetMs = 20000): Promise<string> {
  const deadline = Date.now() + budgetMs;
  const itemName = String(name || '').trim();
  if (!itemName) return '';
  try {
    const queries = infolistImageQueries(itemName, topic);
    const [official, ...lists] = await Promise.all([
      fetchOfficialItemImage(websiteUrl, itemName),
      ...queries.map((q) => searchBingImageCandidates(q).catch(() => [] as ImageCandidate[])),
    ]);
    let found: ItemImageCandidate[] = lists.flat();
    if (!found.length && Date.now() < deadline - 8000) found = await searchDuckDuckGoImageCandidates(queries[0]).catch(() => [] as ImageCandidate[]);
    const ranked = rankItemCandidates([...(official ? [official] : []), ...found], itemName, websiteUrl, 3);
    for (const c of ranked) {
      if (Date.now() > deadline - 4000) break;
      const proxied = itemDisplayUrl(c.url);
      const shown = (await fetchIsImage(proxied, 8000, 1500)) ? proxied : (await fetchIsImage(c.url, 8000, 1500)) ? c.url : '';
      if (!shown) continue;
      const verdict = await itemVisionCheck(c.url, itemName, topic);
      if (verdict.ok || (verdict.unavailable && c.score >= ITEM_TRUSTED_SCORE)) {
        console.log(`Item image for "${itemName}": ${verdict.ok ? 'checked' : 'trusted by name'} (${c.official ? 'official site' : 'search'}) ${c.url.slice(0, 100)}`);
        return shown;
      }
      console.log(`Item image rejected for "${itemName}": ${verdict.reason} — ${c.url.slice(0, 100)}`);
    }
    console.log(`Item image for "${itemName}": none usable (${ranked.length} candidates)`);
  } catch (e) {
    console.warn(`Item image search failed for "${itemName}":`, e instanceof Error ? e.message : e);
  }
  return '';
}

// Combined image search: Google → Bing → DDG, with on-subject preference and
// a soft fallback so we always return a URL if any source produced one.
async function searchFeaturedImage(topic: string, subjectName?: string): Promise<string> {
  const first = await searchFeaturedImageOnce(topic, subjectName);
  if (first || !isFoodImageMode() || (batchMode === 'assemble' && batchPrepared.image)) return first;
  const ladder = recipeImageQueries(topic).slice(1);
  for (const q of ladder) {
    console.log(`Recipe image ladder: retrying with "${q}"`);
    const u = await searchFeaturedImageOnce(q, q);
    if (u) {
      const d = (searchFeaturedImage as any)._lastImageDiag;
      if (d) d.chosen_tier = `ladder:${q}|${d.chosen_tier}`;
      return u;
    }
  }
  return '';
}

async function searchFeaturedImageOnce(topic: string, subjectName?: string): Promise<string> {
  if (batchMode === 'assemble' && batchPrepared.image) {
    (searchFeaturedImage as any)._lastAlternates = Array.isArray(batchPrepared.image.alternates) ? batchPrepared.image.alternates : [];
    (searchFeaturedImage as any)._lastImageDiag = batchPrepared.image.diag || null;
    console.log('Batch assemble: reusing cached featured image:', batchPrepared.image.url || 'none');
    return batchPrepared.image.url || '';
  }
  // Fictional characters only exist as film/TV stills, promo art, posters and
  // (for animation) illustrated artwork, so those hints must stop being rejects.
  const fictionalMode = !!FICTIONAL_IMAGE_CTX;
  if (fictionalMode) console.log(`Image: FICTIONAL character mode for "${FICTIONAL_IMAGE_CTX?.name}" — stills/promo art/artwork allowed`);
  // Per-topic image diagnostics — persisted on the post so a run can be
  // explained afterwards instead of only reporting "no result".
  VISION_CACHE_HITS = 0;
  VISION_ESCALATIONS = 0;
  VISION_MODEL_COUNTS = { gemma12b: 0, gemma4b: 0, lovable: 0, zai: 0 };
  const diag: {

    subject: string;
    candidates_seen: number;
    passed_filters: number;
    hard_rejects: number;
    off_subject: number;
    vision_checks: number;
    vision_unavailable: number;
    vision_cached: number;
    vision_escalated: number;
    vision_skipped_undeliverable: number;
    vision_rejects: string[];
    render_rejects: string[];
    chosen_tier: string;
    chosen_url: string;
    chosen_dims: string;
    chosen_delivery: string;
    pass_d_ran: boolean;
    reject_kinds: { minor_text: number; hard_text: number; orientation: number; wrong_person: number; other: number };
    empty_reason?: string;
    vision_error?: string;
  } = {
    subject: '', candidates_seen: 0, passed_filters: 0, hard_rejects: 0, off_subject: 0,
    vision_checks: 0, vision_unavailable: 0, vision_cached: 0, vision_escalated: 0,
    vision_skipped_undeliverable: 0,
    vision_rejects: [], render_rejects: [], chosen_tier: 'none',
    chosen_url: '', chosen_dims: '', chosen_delivery: '', pass_d_ran: false,
    reject_kinds: { minor_text: 0, hard_text: 0, orientation: 0, wrong_person: 0, other: 0 },
  };
  // Delivery gate: the winner must be loadable the way the article renders it.
  // people.com (403 to weserv) and hosts that 302 make the proxy return a JSON
  // error, which showed up as a broken featured image on the live post.
  // Runs BEFORE the paid vision check (and memoized), so a photo that can never
  // be displayed is discarded for free instead of being judged first.
  let chosenDelivery: 'proxy' | 'direct' | null = null;
  const deliveryCache = new Map<string, 'proxy' | 'direct' | null>();
  const passesDelivery = async (url: string): Promise<boolean> => {
    let d: 'proxy' | 'direct' | null;
    if (deliveryCache.has(url)) {
      d = deliveryCache.get(url) ?? null;
    } else {
      d = await checkImageDelivery(url);
      deliveryCache.set(url, d);
      if (!d) {
        if (diag.render_rejects.length < 6) diag.render_rejects.push(`${url.substring(0, 70)} :: not loadable via proxy or direct`);
        console.log(`Delivery REJECT (proxy+direct both failed): ${url.substring(0, 80)}`);
      } else if (d === 'direct') {
        console.log(`Delivery: proxy refused host, will hot-link directly: ${url.substring(0, 80)}`);
      }
    }
    if (!d) return false;
    chosenDelivery = d;
    return true;
  };
  const finishDiag = (tier: string, url: string): string => {
    diag.chosen_tier = tier;
    diag.chosen_url = url || '';
    const m = candidateMeta.get(url);
    diag.chosen_dims = m?.width && m?.height ? `${m.width}x${m.height}` : '';
    const delivery = (url ? (deliveryCache.get(url) || chosenDelivery) : '') || '';
    diag.chosen_delivery = delivery;
    diag.vision_cached = VISION_CACHE_HITS;
    diag.vision_escalated = VISION_ESCALATIONS;
    (diag as any).vision_model_counts = { ...VISION_MODEL_COUNTS };
    if (diag.vision_unavailable > 0 && LAST_VISION_ERROR) diag.vision_error = LAST_VISION_ERROR.slice(0, 200);
    (searchFeaturedImage as any)._lastImageDiag = diag;
    (searchFeaturedImage as any)._lastDelivery = delivery;

    console.log(`Image diag: ${JSON.stringify(diag).slice(0, 700)}`);
    return url;
  };


  const normalizeImageSubject = (value: string): string => {
    let clean = stripTopicSuffixes(value || '').replace(/\s+/g, ' ').trim();
    // Common generated-topic typo for Les Twins: "arry" should be Larry.
    if (/\blaurent\b/i.test(clean) && /\b(?:arry|larry)[\s-]+bourgeois\b/i.test(clean)) {
      clean = 'Laurent and Larry Bourgeois';
    }
    // Preserve the known public-name form for D.C. Curry while still searching DC Curry.
    clean = clean.replace(/\bd\s*\.\s*c\s*\.\s*curry\b/ig, 'DC Curry');
    clean = clean.replace(/\bdon\s+d\s*\.\s*c\s*\.\s*curry\b/ig, 'DC Curry');
    return clean;
  };
  const cleanQuery = normalizeImageSubject(topic);
  console.log(`Searching featured image for: "${cleanQuery}" (original topic: "${topic}")`);

  const subj = normalizeImageSubject(subjectName || cleanQuery || '').toLowerCase();
  const foodMode = isFoodImageMode();
  if (foodMode) console.log(`Image: FOOD mode (recipe template) for "${topic}"`);
  const TOKEN_STOPWORDS = new Set(['and', 'the', 'of', 'with', 'net', 'worth', 'bio', 'biography', 'wiki',
    ...(foodMode ? ['recipe', 'recipes', 'easy', 'best', 'homemade', 'how', 'to', 'make', 'simple', 'quick', 'ever', 'perfect', 'oven', 'baked', 'in', 'a', 'for'] : [])]);
  const allTokens = subj.split(/[\s\-_'.]+/).filter(t => t && !TOKEN_STOPWORDS.has(t));
  // Normally require ≥4-char tokens to avoid noise (e.g. "the", "of"). But if a
  // subject contains a short token like "DC" or "JJ", the long-token filter
  // would drop it entirely (leaving only the last name), so any URL with the
  // last name — restaurants, other people sharing the surname — would pass.
  // In that case fall back to ≥2-char tokens to keep the short initial.
  const hasShortMeaningfulToken = allTokens.some(t => t.length >= 2 && t.length < 4 && /^[a-z]+$/i.test(t));
  const subjTokens = hasShortMeaningfulToken
    ? allTokens.filter(t => t.length >= 2)
    : allTokens.filter(t => t.length >= 4);
  const subjLastToken = allTokens.length ? allTokens[allTokens.length - 1] : '';
  // Recipes: only the dish noun must appear ("basic scones" photos are scones.jpg);
  // the food vision check still confirms the photo shows that dish.
  const foodNoun = foodMode ? recipeSubjectNoun(subj) : '';
  const tinyEditDistance = (a: string, b: string): number => {
    if (a === b) return 0;
    if (Math.abs(a.length - b.length) > 1) return 2;
    let i = 0, j = 0, edits = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { i++; j++; continue; }
      edits++;
      if (edits > 1) return edits;
      if (a.length > b.length) i++;
      else if (b.length > a.length) j++;
      else { i++; j++; }
    }
    return edits + (a.length - i) + (b.length - j);
  };
  const tokenAppears = (token: string, blob: string): boolean => {
    if (blob.includes(token)) return true;
    if (token === 'dc' && /\bd\W*c\b/i.test(blob)) return true;
    if (token === 'larry' && /\barry\b/i.test(blob)) return true;
    if (token === 'arry' && /\blarry\b/i.test(blob)) return true;
    const parts = blob.split(/[^a-z0-9]+/).filter(Boolean);
    return token.length >= 4 && parts.some(p => p.length >= 4 && tinyEditDistance(token, p) <= 1);
  };
  const isOnSubject = (candidateOrUrl: ImageCandidate | string): boolean => {
    const url = typeof candidateOrUrl === 'string' ? candidateOrUrl : candidateOrUrl.url;
    if (!url) return false;
    if (subjTokens.length === 0) return true;
    const meta = typeof candidateOrUrl === 'string' ? candidateMeta.get(candidateOrUrl) : candidateOrUrl;
    const u = [url, meta?.title || '', meta?.pageUrl || ''].join(' ').toLowerCase();
    if (foodNoun) return tokenAppears(foodNoun, u);
    // Multi-token names (e.g. "pepi sonuga", "dc curry") must match ALL tokens
    // to avoid matching unrelated people who share a single token.
    if (subjTokens.length >= 2) {
      const missing = subjTokens.filter(t => !tokenAppears(t, u));
      if (missing.length > 0) {
        console.log(`Image rejected: multi-token subject, missing token "${missing[0]}" in url=${url.substring(0, 80)}`);
        return false;
      }
      return true;
    }
    return subjTokens.some(t => tokenAppears(t, u));
  };

  // Low-quality / non-portrait URL hints: movie stills, article hero crops,
  // news thumbnails, posters, wallpapers, memes. These usually contain the
  // subject but are not press portraits — demote to last-resort fallback.
  const LOW_QUALITY_HINTS = (fictionalMode
    ? ['meme', 'thumb', 'thumbnail', 'lowres', 'low-res']
    : [
      'sinopsis', 'synopsis', 'review', 'recap', 'trailer',
      'behind-the-scenes', 'bts-', 'still-', '-still-', 'screencap',
      'screenshot', 'scene-', 'clip-', 'poster', 'wallpaper', 'meme',
      'thumb', 'thumbnail', 'lowres', 'low-res',
    ]);
  const isLowQuality = (url: string): boolean => {
    if (!url) return false;
    const u = url.toLowerCase();
    return LOW_QUALITY_HINTS.some(h => u.includes(h));
  };

  // Hosts whose images are almost always thumbnails, tour posters or ticket
  // banners with burned-in text (the DC Curry pool was 100% these). Not rejected
  // outright — just pushed behind real photos so press shots surface first.
  const DEPRIORITIZED_IMAGE_HOSTS = [
    'i.ytimg.com', 'ytimg.com', 'i9.ytimg.com',
    'happeningnext.com', 'eventbrite', 'ticketmaster', 'stubhub', 'seatgeek',
    'axs.com', 'bandsintown', 'songkick', 'ticketweb', 'etix.com', 'venuepilot',
    'consequence.net/wp-content', 'tourposter', 'tour-poster',
  ];
  const isDeprioritizedHost = (url: string): boolean => {
    if (!url) return false;
    const u = url.toLowerCase();
    return DEPRIORITIZED_IMAGE_HOSTS.some(h => u.includes(h));
  };


  // Reject URLs whose filename contains an obviously old year token (older than
  // ~5 years). Prevents picking up 1986 "Top Gun" style editorial photos when a
  // recent photo is available. We still keep them as a last-resort fallback.
  const currentYear = new Date().getFullYear();
  const cutoffYear = currentYear - 5;
  const isOldImage = (url: string): boolean => {
    if (!url) return false;
    if (fictionalMode || foodMode) return false; // a character's only images may be decades old
    const yearMatches = url.match(/(?:^|[^0-9])(19\d{2}|20\d{2})(?:[^0-9]|$)/g);
    if (!yearMatches) return false;
    for (const ym of yearMatches) {
      const y = parseInt(ym.replace(/[^0-9]/g, ''), 10);
      if (y >= 1900 && y < cutoffYear) return true;
    }
    return false;
  };

  let softFallback = '';
  let oldFallback = '';
  const relaxedFallbacks: ImageCandidate[] = [];
  // Collect all ranked, on-subject fresh hits so the publisher can retry with
  // alternates when the first hot-link is blocked by the source host.
  const freshHits: string[] = [];
  const candidateMeta = new Map<string, ImageCandidate>();
  const seenAlt = new Set<string>();
  const pushAlt = (candidate: ImageCandidate | string) => {
    const u = typeof candidate === 'string' ? candidate : candidate.url;
    if (!u) return;
    const key = u.split('#')[0];
    if (seenAlt.has(key)) return;
    seenAlt.add(key);
    if (typeof candidate !== 'string') candidateMeta.set(u, candidate);
    freshHits.push(u);
  };

  // Group/multi-person rejection heuristic — looks for tokens in the URL path
  // (filename usually encodes the subject). Reject obvious group/event/duo shots.
  const GROUP_HINTS = [
    'with-', '-with-', '_with_', '-and-', '_and_',
    'cast',
    'group', 'duo', 'couple', 'family', 'together', 'wife', 'husband',
    'panel', 'hosts', 'guests',
  ];
  const isLikelyGroup = (url: string): boolean => {
    if (!url || foodMode) return false;
    const u = url.toLowerCase();
    return GROUP_HINTS.some(h => u.includes(h));
  };

  const BAD_VISUAL_HINTS = [
    'logo', 'watermark', 'watermarked', 'caption', 'headline', 'infographic', 'graphic',
    'poster', 'cover', 'thumbnail', 'thumb', 'timeline', 'biography', 'net-worth', 'networth',
    'wiki', 'easybib', 'alamy', 'vector', 'illustration', 'rivalry', 'meme', 'quote', 'quotes',
    // AI-generated imagery — never use synthetic portraits
    'ai-generated', 'aigenerated', 'ai-image', 'ai-art', 'ai_generated', 'ai_image',
    'midjourney', 'stable-diffusion', 'stablediffusion', 'dall-e', 'dalle',
    'generated-image', 'synthetic', '3d-render', '3drender', 'render-3d', 'cgi', 'deepfake',
    'ai-portrait', 'ai_portrait',
    // Back / rear / silhouette shots — we want faces, not backs of heads
    'from-behind', 'from_behind', 'back-view', 'rear-view', 'rearview', 'backview',
    'back-of-head', 'silhouette', 'shadow-figure', 'back-shot', 'rear-shot',
    // Stock-photo hosts that ship with embedded watermarks unless paid
    'shutterstock.com', '.alamy.com', 'alamy.com/stock', 'dreamstime.com', 'depositphotos.com',
    '123rf.com', 'istockphoto.com', 'gettyimages.com/detail', 'stockphoto', 'stock-photo',
    // Too-close face crops — user wants head + shoulders or wider
    'closeup', 'close-up', 'close_up', 'face-only', 'face_only', 'faceonly',
    'face-crop', 'face_crop', 'facecrop', 'mugshot', 'passport-photo', 'passport_photo',
    'extreme-closeup', 'tight-crop', 'face-portrait',
  ];
  // Character mode: artwork, key art, posters and covers are legitimate images
  // of a fictional character, so those hints must not veto a candidate.
  const FICTION_ALLOWED_VISUAL_HINTS = new Set([
    'poster', 'cover', 'vector', 'illustration', 'graphic', 'wiki', 'timeline', 'closeup', 'close-up', 'close_up',
  ]);
  const FOOD_ALLOWED_VISUAL_HINTS = new Set([
    'closeup', 'close-up', 'close_up', 'cover', 'biography', 'from-behind', 'from_behind', 'back-view', 'rear-view', 'rearview', 'backview',
    'face-only', 'face_only', 'faceonly', 'face-crop', 'face_crop', 'facecrop', 'face-portrait', 'tight-crop', 'extreme-closeup',
  ]);
  const ACTIVE_BAD_VISUAL_HINTS = fictionalMode
    ? BAD_VISUAL_HINTS.filter(h => !FICTION_ALLOWED_VISUAL_HINTS.has(h))
    : foodMode
      ? BAD_VISUAL_HINTS.filter(h => !FOOD_ALLOWED_VISUAL_HINTS.has(h))
      : BAD_VISUAL_HINTS;
  const hasBadVisualHints = (candidate: ImageCandidate | string): boolean => {
    const meta = typeof candidate === 'string' ? candidateMeta.get(candidate) : candidate;
    const blob = [typeof candidate === 'string' ? candidate : candidate.url, meta?.title || '', meta?.pageUrl || '']
      .join(' ')
      .toLowerCase();
    // Recipes: never YouTube/video thumbnails or AI-made images.
    if (foodMode && /(ytimg\.com|youtube\.com|youtu\.be|tiktok|chatgpt|openai|dall-?e|midjourney|ai[-_ ]generated|leonardo\.ai|firefly|gemini[-_ ]generated|pinimg\.com)/.test(blob)) return true;
    return ACTIVE_BAD_VISUAL_HINTS.some(h => blob.includes(h));
  };

  const HARD_REJECT_HINTS = (fictionalMode
    ? [
      // Character mode keeps only the quality/junk rejects: stills, posters and
      // character art are exactly what we want here.
      'lowres', 'low-res', 'small-', '150x', '300x', '400x', 'thumbnail', 'thumb', 'avatar', 'icon',
      'sprite', 'placeholder', 'logo', 'watermark', 'caption', 'infographic', 'collage',
    ]
    : [
      'movie-still', 'film-still', 'tv-still', 'stills', 'screencap', 'screenshot', 'scene', 'trailer', 'clip',
      'character', 'poster', 'wallpaper', 'promo-poster', 'dvd', 'bluray', 'netflix', 'imdb-video',
      'lowres', 'low-res', 'small-', '150x', '300x', '400x', 'thumbnail', 'thumb', 'avatar', 'icon',
      'sprite', 'placeholder', 'logo', 'watermark', 'caption', 'infographic', 'graphic', 'collage',
    ]);
  // Watermarked stock "comp"/preview assets. These are low-resolution previews
  // that carry a visible watermark burned into the pixels — e.g.
  // media.gettyimages.com/id/.../photo/...?s=612x612&w=gi&k=... — and the URL
  // does not contain any of the usual watermark/stock hints.
  const STOCK_COMP_HOSTS = [
    'media.gettyimages.com', 'gettyimages.com', 'gettyimages.co', 'media.gettyimages.co',
    'shutterstock.com', 'image.shutterstock.com', 'alamy.com', 'c8.alamy.com',
    'dreamstime.com', 'thumbs.dreamstime.com', 'depositphotos.com', 'st.depositphotos.com',
    '123rf.com', 'us.123rf.com', 'istockphoto.com', 'media.istockphoto.com',
    'agefotostock.com', 'imago-images.', 'zumapress.com', 'newscom.com', 'profimedia.',
  ];
  const isWatermarkedStockComp = (url: string): boolean => {
    if (!url) return false;
    const u = url.toLowerCase();
    if (STOCK_COMP_HOSTS.some(h => u.includes(h))) return true;
    // Getty/istock comp size + kind params, and generic "comp" preview paths.
    if (/[?&]s=\d{3,4}x\d{3,4}/.test(u) && /[?&]k=/.test(u)) return true;
    if (/[?&]w=gi(?:&|$)/.test(u)) return true;
    if (/\/comp\//.test(u) || /-comp\.(jpg|jpeg|png|webp)/.test(u)) return true;
    return false;
  };

  const hasHardRejectHints = (candidate: ImageCandidate | string): boolean => {
    const url = typeof candidate === 'string' ? candidate : candidate.url;
    if (isWatermarkedStockComp(url)) return true;
    const meta = typeof candidate === 'string' ? candidateMeta.get(candidate) : candidate;
    const blob = [url, meta?.title || '', meta?.pageUrl || '']
      .join(' ')
      .toLowerCase();
    return HARD_REJECT_HINTS.some(h => blob.includes(h));
  };

  // Sharpness guard: a heavily recompressed thumbnail carries far fewer bytes
  // per pixel than a real press photo. Rejecting these stops the weserv proxy
  // from being handed an image that can only look soft at hero size.
  const bytesPerPixelTooLow = (probe: ImageProbe, floor: number): string | null => {
    if (!probe.bytes || !probe.width || !probe.height) return null;
    const bpp = probe.bytes / (probe.width * probe.height);
    if (bpp < floor) return `too compressed ${bpp.toFixed(3)} bytes/px at ${probe.width}x${probe.height}`;
    return null;
  };

  const passesHardImageProbe = async (candidate: ImageCandidate): Promise<{ ok: boolean; reason: string }> => {
    if (hasHardRejectHints(candidate)) return { ok: false, reason: 'hard-reject URL/title hint' };
    const probe = await probeImage(candidate);
    if (!probe) return { ok: false, reason: 'dimensions unavailable' };
    const ratio = probe.width / probe.height;
    if (probe.width < 900) return { ok: false, reason: `width too small ${probe.width}px` };
    if (probe.height < 450) return { ok: false, reason: `height too small ${probe.height}px` };
    if (ratio < 1.15) return { ok: false, reason: `not landscape ${probe.width}x${probe.height}` };
    if (ratio > 2.35) return { ok: false, reason: `too wide/cropped ${probe.width}x${probe.height}` };
    if (probe.bytes > 0 && probe.bytes < 25000) return { ok: false, reason: `file too small ${probe.bytes}b` };
    const soft = bytesPerPixelTooLow(probe, 0.035);
    if (soft) return { ok: false, reason: soft };
    candidate.width = probe.width;
    candidate.height = probe.height;
    candidateMeta.set(candidate.url, candidate);
    return { ok: true, reason: `${probe.width}x${probe.height} via ${probe.source}` };
  };

  const passesRelaxedImageProbe = async (candidate: ImageCandidate): Promise<{ ok: boolean; reason: string }> => {
    if (hasHardRejectHints(candidate)) return { ok: false, reason: 'hard-reject URL/title hint' };
    const probe = await probeImage(candidate);
    if (!probe) return { ok: false, reason: 'dimensions unavailable' };
    const ratio = probe.width / probe.height;
    if (probe.width < 600) return { ok: false, reason: `fallback width too small ${probe.width}px` };
    if (probe.height < 320) return { ok: false, reason: `fallback height too small ${probe.height}px` };
    if (ratio < 1.05) return { ok: false, reason: `fallback not landscape ${probe.width}x${probe.height}` };
    if (ratio > 2.6) return { ok: false, reason: `fallback too wide/cropped ${probe.width}x${probe.height}` };
    if (probe.bytes > 0 && probe.bytes < 12000) return { ok: false, reason: `fallback file too small ${probe.bytes}b` };
    const soft = bytesPerPixelTooLow(probe, 0.025);
    if (soft) return { ok: false, reason: `fallback ${soft}` };
    candidate.width = probe.width;
    candidate.height = probe.height;
    candidateMeta.set(candidate.url, candidate);
    return { ok: true, reason: `${probe.width}x${probe.height} fallback via ${probe.source}` };
  };


  const imageQualityScore = (url: string): number => {
    const meta = candidateMeta.get(url);
    const dims = meta || extractImageDimsFromUrl(url);
    const width = dims?.width || 0;
    const height = dims?.height || 0;
    let score = 0;
    if (width >= 1200) score += 30;
    else if (width >= 800) score += 18;
    else if (width >= 600) score += 8;
    if (height >= 600) score += 10;
    if (width && height) {
      const ratio = width / height;
      if (ratio >= 1.15 && ratio <= 2.4) score += 28; // horizontal/landscape preferred
      else if (ratio >= 0.9 && ratio < 1.15) score += 8;
      else if (ratio < 0.9) score -= 35; // portrait/vertical demoted
    }
    if (new RegExp(`/(?:${currentYear}|${currentYear - 1}|${currentYear - 2})/`).test(url)) score += 12;
    if (hasBadVisualHints(url)) score -= 80;
    if (isLikelyGroup(url)) score -= 45;
    if (isLowQuality(url)) score -= 45;
    if (isOldImage(url)) score -= 60;
    if (isDeprioritizedHost(url)) score -= 55; // YouTube thumbs / tour + ticket banners

    // Prefer head-to-toe / head+shoulders shots over tight face crops
    const blob = `${url} ${meta?.title || ''} ${meta?.pageUrl || ''}`.toLowerCase();
    if (/(full[-_ ]?body|full[-_ ]?length|head[-_ ]?to[-_ ]?toe|standing|walking|stepping|arriving|attends|event|premiere|awards|stage|performing)/.test(blob)) score += 22;
    if (/(headshot|head[-_ ]?shot|portrait[-_ ]?crop|bust[-_ ]?shot)/.test(blob)) score -= 18;
    // Tiny square crops (≤400px and near 1:1) are usually face-only avatars — demote
    if (width && height && width <= 500 && height <= 500 && Math.abs(width - height) <= 40) score -= 30;
    return score;
  };

  const subjectForQuery = normalizeImageSubject(subjectName || cleanQuery || '').trim();
  const imageSearchNames = [subjectForQuery];
  if (/\bdc curry\b/i.test(subjectForQuery)) imageSearchNames.push('Don DC Curry comedian', 'Don D.C. Curry comedian');
  if (/\blaurent and larry bourgeois\b/i.test(subjectForQuery)) imageSearchNames.push('Les Twins Laurent Larry Bourgeois');
  const uniqueImageSearchNames = imageSearchNames.filter((name, index, arr) => name && arr.indexOf(name) === index).slice(0, 3);

  // Pass A — Recent (date-filtered, year-qualified). Tried FIRST so famous-person
  // posts surface 2025/2026-era photos instead of decade-old editorial shots.
  // Trimmed to 4 queries to keep per-topic wall time under the bulk-generate budget.
  const fictionQueryFranchise = (FICTIONAL_IMAGE_CTX?.franchise || '').trim();
  const fictionQueryActor = (FICTIONAL_IMAGE_CTX?.portrayedBy || '').trim();
  const fictionQueries = uniqueImageSearchNames.flatMap(name => [
    `${name}${fictionQueryFranchise ? ` ${fictionQueryFranchise}` : ''} character still landscape`,
    `${name}${fictionQueryFranchise ? ` ${fictionQueryFranchise}` : ''} promotional still wide`,
    fictionQueryActor ? `${fictionQueryActor} as ${name} film still` : `${name} movie scene wide shot`,
    `${name} character artwork wide`,
  ]).filter(Boolean).slice(0, 8);
  let passARecentQueries = uniqueImageSearchNames.flatMap(name => [
    `${name} ${currentYear} event portrait photo -movie -film -poster -scene`,
    `${name} ${currentYear - 1} red carpet photo -movie -film -poster -scene`,
  ]).slice(0, 6);
  // Pass B — Solo/baseline (no date filter). Trimmed to 2 queries; runs only when
  // Pass A returns fewer than 2 fresh on-subject hits.
  let passBBaselineQueries = uniqueImageSearchNames.flatMap(name => [
    `${name} high resolution event portrait photo -movie -film -poster -scene`,
    `${name} single portrait photo -movie -film -poster -scene`,
    `${name} press portrait photo -movie -film -poster -scene`,
  ]).slice(0, 6);
  // Pass C — last widening attempt, only when A+B produced NOTHING usable.
  // Search-engine scraping is free (no Searlo credits), so the only cost here is
  // a few seconds of wall time.
  let passCWideQueries = uniqueImageSearchNames.flatMap(name => [
    `${name} photo`,
    `${name} interview photo landscape`,
  ]).slice(0, 4);
  // Pass D — press-photo widening round. Runs only when strict vision rejected
  // EVERY candidate the earlier passes produced (the DC Curry case: the pool was
  // nothing but YouTube thumbnails and tour posters). Phrasing aims at real
  // photography instead of promo art. Free scraping — no Searlo credits.
  let passDPressQueries = uniqueImageSearchNames.flatMap(name => [
    `"${name}" headshot photo -poster -tour -tickets`,
    `"${name}" press photo -poster -tour -tickets -youtube`,
    `"${name}" performing on stage photo -poster -flyer`,
    `"${name}" interview candid photo getty -poster`,
  ]).slice(0, 6);

  if (fictionalMode) {
    // Characters: every pass searches for character imagery instead of red-carpet
    // press photos, and the widening pass adds the actor-in-role phrasing.
    passARecentQueries = fictionQueries.slice(0, 3);
    passBBaselineQueries = fictionQueries.slice(3, 6);
    passCWideQueries = uniqueImageSearchNames.map(name => `${name}${fictionQueryFranchise ? ` ${fictionQueryFranchise}` : ''} image`).slice(0, 3);
    passDPressQueries = uniqueImageSearchNames.flatMap(name => [
      fictionQueryActor ? `"${fictionQueryActor}" as "${name}" scene photo` : `"${name}" scene photo`,
      `"${name}" poster art landscape`,
      `"${name}" wallpaper wide`,
    ]).slice(0, 6);
  }

  if (foodMode) {
    // Recipes: search the topic exactly as written — no extra words.
    const q = (topic || '').replace(/\b(recipes?|easy|best|homemade|simple|quick|how to make)\b/ig, ' ').replace(/\s+/g, ' ').trim() || (topic || '').trim();
    passARecentQueries = [q];
    passBBaselineQueries = [];
    passCWideQueries = [];
    passDPressQueries = [];
  }

  const groupFallback: string[] = [];
  const passAHits: string[] = [];
  const passDHits: string[] = [];

  const runPass = async (
    passLabel: 'A' | 'B' | 'C' | 'D',
    qList: string[],
    recent: boolean,
    earlyExit: number,
  ): Promise<boolean> => {

    for (const q of qList) {
      // Fan out 2 engines in parallel per query (Google + Bing — the dominant
      // successful engines). DDG is only tried when both miss — this halves the
      // peak HTML buffered per query and is the main fix for OOM crashes.
      // Pass C is the widening pass, so DDG runs alongside from the start there.
      const engines = [
        searchGoogleImageCandidates(q, { recent }).catch(() => [] as ImageCandidate[]),
        searchBingImageCandidates(q, { recent }).catch(() => [] as ImageCandidate[]),
      ];
      if (passLabel === 'C' || passLabel === 'D') {
        engines.push(searchDuckDuckGoImageCandidates(q, { recent }).catch(() => [] as ImageCandidate[]));
      }
      let results: ImageCandidate[] = (await Promise.all(engines)).flat();
      // Fallback to DDG only when the cheap parallel pair returned nothing usable.
      if (passLabel !== 'C' && passLabel !== 'D' && !results.some(c => !!c.url)) {
        const ddg = await searchDuckDuckGoImageCandidates(q, { recent }).catch(() => [] as ImageCandidate[]);
        results = [...results, ...ddg];
      }
      for (let i = 0; i < results.length; i++) {
        const candidate = results[i];
        const u = candidate?.url;
        if (!u) continue;
        candidateMeta.set(u, candidate);
        diag.candidates_seen++;
        const srcName = candidate.source;
        const onSubject = isOnSubject(candidate);
        if (!onSubject) diag.off_subject++;
        const oldImg = isOldImage(u);
        const groupImg = isLikelyGroup(u);
        const lowQ = isLowQuality(u);
        const badVisual = hasBadVisualHints(candidate);
        // Vertical/portrait guard — known dims with ratio < 0.9 are demoted to
        // fallback so a horizontal hit (even from a later query) wins.
        const w = candidate.width || 0;
        const h = candidate.height || 0;
        const isVertical = w > 0 && h > 0 && (w / h) < 0.9;
        if (onSubject && !oldImg && !groupImg && !lowQ && !badVisual && !isVertical) {
          const hard = await passesHardImageProbe(candidate);
          if (!hard.ok) {
            diag.hard_rejects++;
            console.log(`Image pass=${passLabel} on-subject HARD-REJECT (${hard.reason}) (${srcName}, q="${q}"): ${u.substring(0, 80)}`);
            if (!oldImg && !groupImg && !badVisual && relaxedFallbacks.length < 6) {
              const relaxed = await passesRelaxedImageProbe(candidate);
              if (relaxed.ok) {
                console.log(`Image pass=${passLabel} on-subject RELAXED-FALLBACK ${relaxed.reason} (${srcName}, q="${q}"): ${u.substring(0, 80)}`);
                relaxedFallbacks.push(candidate);
              }
            }
            continue;
          }
          diag.passed_filters++;
          console.log(`Image pass=${passLabel} on-subject fresh ${hard.reason} (${srcName}, q="${q}"): ${u.substring(0, 80)}`);
          pushAlt(candidate);
          if (passLabel === 'A') passAHits.push(u);
          if (passLabel === 'D') passDHits.push(u);

          continue;
        }
        if (onSubject && badVisual) {
          console.log(`Image pass=${passLabel} on-subject TEXT/LOGO-like (${srcName}, q="${q}"): ${u.substring(0, 80)} — rejected`);
          continue;
        }
        if (onSubject && !oldImg && (groupImg || lowQ || isVertical)) {
          const reason = lowQ ? 'LOW-QUALITY' : (isVertical ? 'VERTICAL' : 'GROUP-like');
          console.log(`Image pass=${passLabel} on-subject ${reason} (${srcName}, q="${q}"): ${u.substring(0, 80)} — held as fallback`);
          if (groupFallback.length < 4) groupFallback.push(u);
          continue;
        }
        if (onSubject && oldImg) {
          if (!oldFallback) oldFallback = u;
          console.log(`Image pass=${passLabel} on-subject OLD (${srcName}, q="${q}"): ${u.substring(0, 80)} — last-resort`);
          continue;
        }
        // Only accept a soft fallback when the URL satisfies the SAME token rule
        // as isOnSubject. For multi-token subjects (e.g. "dc curry"), all tokens
        // must appear in the URL — last-name-only matched unrelated celebrities
        // sharing the surname (Steph Curry photo on a Don/DC Curry post).
        if (!softFallback) {
          const u2 = u.toLowerCase();
          const ok = foodNoun
            ? tokenAppears(foodNoun, u2)
            : subjTokens.length >= 2
            ? subjTokens.every(t => u2.includes(t))
            : (subjLastToken ? u2.includes(subjLastToken) : false);
          if (ok && !badVisual) softFallback = u;
        }
      }
      if (passLabel === 'D') {
        if (passDHits.length >= earlyExit) return true;
      } else if (freshHits.length >= earlyExit) return true;
    }
    return false;
  };

  // Pass A first — early-exit at 2 recent hits, then top up with Pass B only when needed.
  await runPass('A', passARecentQueries, true, 2);
  if (freshHits.length < 2) {
    await runPass('B', passBBaselineQueries, false, 4);
  }
  // Pass C — widening pass, only when A+B left us with no usable pool at all.
  if (freshHits.length === 0 && relaxedFallbacks.length === 0 && groupFallback.length === 0) {
    console.log('Image: pool empty after passes A+B — running widening pass C (free, no Searlo)');
    await runPass('C', passCWideQueries, false, 3);
  }

  diag.subject = subjectForQuery;

  // Prefer URLs whose path contains the current or prior two years (e.g. /2026/,
  // /2025/, /2024/) — moves recent press photos ahead of decade-old uploads when
  // the engines return both (fixes stale Walter Wang style hits).
  const RECENT_YEAR_RE = new RegExp(`/(?:${currentYear}|${currentYear - 1}|${currentYear - 2})/`);
  const sortedFresh = [...freshHits].sort((a, b) => imageQualityScore(b) - imageQualityScore(a));
  const sortedPassA = [...passAHits].sort((a, b) => imageQualityScore(b) - imageQualityScore(a));

  const visionSubject2 = (subjectName || subjectForQuery || cleanQuery || '').trim();
  // Tracked so a vision outage never discards a candidate that already passed
  // the hard probe (landscape, >=900px, sane ratio, sharp enough).
  let visionOutage = false;
  let probeVerifiedTop = '';
  // Every strict-vision rejection, kept so a run that ends with no image can
  // explain itself and so the minor-text last-resort tier has something to pick
  // from instead of publishing an imageless post.
  const visionRejectLog: { url: string; reason: string; kind: 'minor_text' | 'hard_text' | 'orientation' | 'wrong_person' | 'other' }[] = [];
  const classifyReject = (reason: string): 'minor_text' | 'hard_text' | 'orientation' | 'wrong_person' | 'other' => {
    const r = (reason || '').toLowerCase();
    if (/(different person|not the subject|wrong person|does not (?:appear|show)|someone else|unrelated person)/.test(r)) return 'wrong_person';
    if (fictionalMode) {
      if (/(collage|multiple photos|multiple images|split image|grid of|mostly text|watermark)/.test(r)) return 'hard_text';
    } else if (/(collage|multiple photos|multiple images|split image|grid of|poster|flyer|tour dates|album cover|book cover|screenshot|ai-generated|generated by ai|back of (?:the )?head|from behind|rear view)/.test(r)) return 'hard_text';
    if (/(vertical|portrait orientation|orientation)/.test(r)) return 'orientation';
    if (/(text|logo|watermark|caption|handle|credit|branding|typography)/.test(r)) return 'minor_text';
    return 'other';
  };
  // Free gate first: a photo the article cannot render is never worth paying to
  // judge. Returns false without touching the AI when delivery fails.
  const checkVision = async (url: string): Promise<VisionVerdict> => {
    if (!(await passesDelivery(url))) {
      diag.vision_skipped_undeliverable++;
      return { ok: false, reason: 'not-deliverable (skipped vision)' };
    }
    diag.vision_checks++;
    const v = await validateImageWithVision(url, visionSubject2);
    if (v.unavailable) {
      diag.vision_unavailable++;
      visionOutage = true;
    } else if (!v.ok) {
      if (diag.vision_rejects.length < 6) diag.vision_rejects.push(`${url.substring(0, 60)} :: ${v.reason}`);
      const kind = classifyReject(v.reason || '');
      diag.reject_kinds[kind]++;
      visionRejectLog.push({ url, reason: v.reason || '', kind });
    }
    return v;
  };

  const visionChecked = new Set<string>();
  // Walk a ranked list, delivery-gate then vision-validate; returns the winner.
  const trySelectFromRanked = async (ranked: string[], budget: number): Promise<string | null> => {
    let used = 0;
    for (const candidate of ranked) {
      if (visionChecked.has(candidate)) continue;
      if (used >= budget) {
        console.log(`Vision: budget exhausted (${budget}), refusing unchecked remaining candidates`);
        break;
      }
      visionChecked.add(candidate);
      if (!(await passesDelivery(candidate))) {
        diag.vision_skipped_undeliverable++;
        continue; // free rejection — does not consume the vision budget
      }
      used++;
      const verdict = await checkVision(candidate);
      if (verdict.ok) {
        console.log(`Vision OK (${verdict.reason}) for: ${candidate.substring(0, 80)}`);
        return candidate;
      }
      console.log(`Vision ${verdict.unavailable ? 'UNAVAILABLE' : 'REJECT'} (${verdict.reason}) for: ${candidate.substring(0, 80)}`);
    }

    return null;
  };

  const buildRanked = (): string[] => {
    const sf = [...freshHits].sort((a, b) => imageQualityScore(b) - imageQualityScore(a));
    const spa = [...passAHits].sort((a, b) => imageQualityScore(b) - imageQualityScore(a));
    const ranked: string[] = [];
    for (const u of spa) if (!ranked.includes(u)) ranked.push(u);
    for (const u of sf) if (!ranked.includes(u)) ranked.push(u);
    return ranked;
  };

  if (sortedFresh.length > 0) {
    const ranked = buildRanked();
    probeVerifiedTop = ranked[0] || '';
    const chosen = await trySelectFromRanked(ranked, 5);
    if (chosen) {
      (searchFeaturedImage as any)._lastAlternates = ranked.filter(u => u !== chosen);
      const recentTag = RECENT_YEAR_RE.test(chosen) ? ' (recent-year)' : '';
      console.log(`Image chosen: pass=${passAHits.includes(chosen) ? 'A' : 'B'}${recentTag} url=${chosen.substring(0, 80)}`);
      return finishDiag('fresh-vision-ok', chosen);
    }
    console.log('Image: every top candidate failed vision validation — running press-photo widening pass D');
  }

  // Pass D — press-photo widening round, only after strict vision rejected the
  // whole pool (or the pool was empty). Free search, no Searlo credits.
  // Runs even during a vision outage: a widened pool is still better than none.
  {
    diag.pass_d_ran = true;

    await runPass('D', passDPressQueries, false, 3);
    if (passDHits.length > 0) {
      const rankedD = buildRanked();
      if (!probeVerifiedTop) probeVerifiedTop = rankedD[0] || '';
      const chosenD = await trySelectFromRanked(rankedD, 4);
      if (chosenD) {
        (searchFeaturedImage as any)._lastAlternates = rankedD.filter(u => u !== chosenD);
        console.log(`Image chosen: pass=D url=${chosenD.substring(0, 80)}`);
        return finishDiag('press-pass-d-vision-ok', chosenD);
      }
      console.log('Image: pass D candidates also failed vision — falling through to fallback tiers');
    } else {
      console.log('Image: pass D produced no new probe-verified candidates');
    }
  }

  // Group/soft fallbacks: also vision-check before accepting. Better to publish
  // without an image than with a back-view/face-only/logo/wrong-person image.
  for (const u of groupFallback.slice(0, 2)) {
    const v = await checkVision(u);
    if (v.ok && await passesDelivery(u)) {
      console.log(`Group fallback passed vision (${v.reason}): ${u.substring(0, 80)}`);
      (searchFeaturedImage as any)._lastAlternates = groupFallback.filter(x => x !== u);
      return finishDiag('group-fallback', u);
    }
    console.log(`Group fallback REJECT (${v.reason}): ${u.substring(0, 80)}`);
  }
  if (softFallback) {
    const v = await checkVision(softFallback);
    if (v.ok && await passesDelivery(softFallback)) {
      console.log(`Soft fallback passed vision (${v.reason}): ${softFallback.substring(0, 80)}`);
      (searchFeaturedImage as any)._lastAlternates = [];
      return finishDiag('soft-fallback', softFallback);
    }
    console.log(`Soft fallback REJECT (${v.reason}): ${softFallback.substring(0, 80)} — publishing without image`);
  }
  for (const candidate of relaxedFallbacks.slice(0, 3)) {
    const v = await checkVision(candidate.url);
    if (v.ok && await passesDelivery(candidate.url)) {
      console.log(`Relaxed fallback passed vision (${v.reason}): ${candidate.url.substring(0, 80)}`);
      (searchFeaturedImage as any)._lastAlternates = relaxedFallbacks.map(c => c.url).filter(u => u !== candidate.url);
      return finishDiag('relaxed-fallback', candidate.url);
    }
    console.log(`Relaxed fallback REJECT (${v.reason}): ${candidate.url.substring(0, 80)}`);
  }
  // Vision outage rescue: the checker itself never ran successfully, so nothing
  // above was actually judged on its pixels. Rather than discard a photo that
  // already passed the strict probe (landscape, >=900px wide, sharp enough,
  // not a stock comp), publish it.
  if (visionOutage && probeVerifiedTop && await passesDelivery(probeVerifiedTop)) {
    console.log(`Image: vision unavailable for every check — accepting probe-verified top candidate ${probeVerifiedTop.substring(0, 80)}`);
    (searchFeaturedImage as any)._lastAlternates = sortedFresh.filter(u => u !== probeVerifiedTop).slice(0, 6);
    return finishDiag('probe-verified-vision-outage', probeVerifiedTop);
  }
  if (oldFallback) {
    // An older on-subject image is acceptable, but only after the SAME probe and
    // vision checks as every other tier — this tier used to return unchecked,
    // which is how a 2014 watermarked 612px Getty comp became a featured image.
    const oldCandidate: ImageCandidate = candidateMeta.get(oldFallback) || { url: oldFallback, source: 'google', query: '' } as ImageCandidate;
    const probeOk = await passesRelaxedImageProbe(oldCandidate);
    if (!probeOk.ok) {
      console.log(`Old fallback rejected by probe (${probeOk.reason}): ${oldFallback.substring(0, 80)}`);
    } else {
      const v = await checkVision(oldFallback);
      if (v.ok && await passesDelivery(oldFallback)) {
        console.log(`Image fallback tier reached: chose=oldFallback (${probeOk.reason}) url=${oldFallback.substring(0, 80)}`);
        (searchFeaturedImage as any)._lastAlternates = [];
        return finishDiag('old-fallback', oldFallback);
      }
      if (v.unavailable && await passesDelivery(oldFallback)) {
        console.log(`Old fallback: vision unavailable but probe passed (${probeOk.reason}) — accepting ${oldFallback.substring(0, 80)}`);
        (searchFeaturedImage as any)._lastAlternates = [];
        return finishDiag('old-fallback-vision-outage', oldFallback);
      }
      console.log(`Old fallback REJECT (${v.reason}): ${oldFallback.substring(0, 80)}`);
    }
  }
  // Last resort before publishing imageless: a real photo of the subject whose
  // ONLY vision complaint was minor text (a corner logo, a credit line, a
  // handle). Collages, tour/event posters, vertical images, screenshots,
  // AI art and wrong-person picks are still refused outright. The candidate must
  // already have cleared the strict hard probe (landscape, >=900px, sharp) and
  // must still pass the delivery gate.
  const minorTextCandidates = visionRejectLog
    .filter(r => r.kind === 'minor_text' && freshHits.includes(r.url) && !isDeprioritizedHost(r.url))
    .sort((a, b) => imageQualityScore(b.url) - imageQualityScore(a.url));
  for (const r of minorTextCandidates.slice(0, 3)) {
    if (await passesDelivery(r.url)) {
      console.log(`Last-resort minor-text tier: accepting ${r.url.substring(0, 80)} (vision note: ${r.reason.slice(0, 120)})`);
      (searchFeaturedImage as any)._lastAlternates = minorTextCandidates.map(x => x.url).filter(u => u !== r.url).slice(0, 6);
      return finishDiag('minor-text-last-resort', r.url);
    }
  }

  // Recipe last chance: any loadable food candidate beats no photo.
  if (foodMode) {
    const pool = [...sortedFresh, ...relaxedFallbacks.map(c => c.url), ...groupFallback, softFallback]
      .filter((u, i, a) => u && a.indexOf(u) === i && !isDeprioritizedHost(u));
    // Never reuse a photo vision already judged off-subject (wrong food, not food,
    // collage); only cosmetic complaints (small text, orientation) are forgiven.
    const rejectedHard = new Set(visionRejectLog.filter(r => r.kind !== 'minor_text' && r.kind !== 'orientation').map(r => r.url));
    const softRejected = new Set(visionRejectLog.filter(r => r.kind === 'minor_text' || r.kind === 'orientation').map(r => r.url));
    let checks = 0;
    for (const u of pool.filter(x => !rejectedHard.has(x)).slice(0, 8)) {
      if (!softRejected.has(u)) {
        if (checks >= 4) continue;
        checks++;
        const v = await checkVision(u);
        if (!v.ok && !v.unavailable) {
          const kind = classifyReject(v.reason || '');
          if (kind !== 'minor_text' && kind !== 'orientation') continue;
        }
      }
      if (await passesDelivery(u)) {
        console.log(`Recipe last-chance tier: accepting ${u.substring(0, 80)}`);
        (searchFeaturedImage as any)._lastAlternates = pool.filter(x => x !== u).slice(0, 6);
        return finishDiag('recipe-last-chance', u);
      }
    }
  }
  const k = diag.reject_kinds;
  diag.empty_reason = diag.candidates_seen === 0
    ? 'no_candidates'
    : freshHits.length === 0
      ? 'no_candidate_passed_probe'
      : k.hard_text > 0 || k.minor_text > 0
        ? 'all_rejected_text'
        : k.orientation > 0
          ? 'all_rejected_orientation'
          : k.wrong_person > 0
            ? 'all_rejected_wrong_person'
            : 'all_rejected_other';
  console.log(`Image fallback tier reached: chose=none subject="${subjectForQuery}" reason=${diag.empty_reason} — publishing without featured image`);
  (searchFeaturedImage as any)._lastAlternates = [];
  return finishDiag('none', '');
}



// YouTube search via HTML scraping — returns an iframe embed for the top relevant result
async function searchYouTube(query: string): Promise<string> {
  if (batchMode === 'assemble' && typeof batchPrepared.youtube === 'string') {
    console.log('Batch assemble: reusing cached YouTube block');
    return batchPrepared.youtube;
  }
  try {
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
    console.log(`Searching YouTube (scrape) for: "${query}"`);

    const response = await fetch(searchUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });

    if (!response.ok) {
      console.error('YouTube scrape failed:', response.status);
      return '';
    }

    const html = await response.text();
    
    // Build keywords from the search query for relevance checking
    const keywords = query.toLowerCase().split(/\s+/).filter(w => w.length > 2);
    
    // Try to parse ytInitialData for structured video results
    const ytDataMatch = html.match(/var\s+ytInitialData\s*=\s*({.+?});\s*<\/script>/s);
    if (ytDataMatch) {
      try {
        const ytData = JSON.parse(ytDataMatch[1]);
        const sections = ytData?.contents?.twoColumnSearchResultsRenderer?.primaryContents
          ?.sectionListRenderer?.contents || [];
        
        for (const section of sections) {
          const items = section?.itemSectionRenderer?.contents || [];
          for (const item of items) {
            const renderer = item?.videoRenderer;
            if (!renderer?.videoId) continue;
            
            const title = renderer?.title?.runs?.map((r: any) => r.text).join('') || 
                          renderer?.title?.simpleText || '';
            const titleLower = title.toLowerCase();
            
            // Check if at least one keyword matches the video title
            const isRelevant = keywords.some(kw => titleLower.includes(kw));
            
            if (isRelevant) {
              console.log(`Found relevant YouTube video: "${title}" (${renderer.videoId})`);
              return `
<div style="text-align:left; margin:30px 0;">
  <iframe width="560" height="315" src="https://www.youtube.com/embed/${renderer.videoId}" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen style="max-width:100%; border-radius:8px;"></iframe>
</div>`;
            } else {
              console.log(`Skipping irrelevant YouTube video: "${title}" (${renderer.videoId})`);
            }
          }
        }
        console.log('No relevant YouTube video found in structured results for:', query);
        return '';
      } catch (parseErr) {
        console.log('Failed to parse ytInitialData, falling back to regex');
      }
    }
    
    // Fallback: extract videoId + title pairs via regex from raw HTML
    const videoPattern = /"videoRenderer":\{"videoId":"([a-zA-Z0-9_-]{11})".*?"title":\{"runs":\[\{"text":"([^"]+)"\}/g;
    let regexMatch;
    while ((regexMatch = videoPattern.exec(html)) !== null) {
      const [, videoId, title] = regexMatch;
      const titleLower = title.toLowerCase();
      const isRelevant = keywords.some(kw => titleLower.includes(kw));
      
      if (isRelevant) {
        console.log(`Found relevant YouTube video (regex): "${title}" (${videoId})`);
        return `
<div style="text-align:left; margin:30px 0;">
  <iframe width="560" height="315" src="https://www.youtube.com/embed/${videoId}" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen style="max-width:100%; border-radius:8px;"></iframe>
</div>`;
      } else {
        console.log(`Skipping irrelevant YouTube video (regex): "${title}" (${videoId})`);
      }
    }

    console.log('No relevant YouTube video found for:', query);
    return '';
  } catch (error) {
    console.error('Error searching YouTube:', error);
    return '';
  }
}

// Global provider/model set per request
let currentProvider = "mistral";
let listicleDeepinfra = false;
let listicleLlamaOnly = false;
let listicleMistralOnly = false;
let listicleLlamaQwen = false;
let listicleDeepSeekOnly = false;
let currentModel = "mistral-large-2512";
let currentTemplateType: string = '';

// Model used by the four fact-extraction helper calls (bio fill, bio refinement,
// body mine, spouse alias). Defaults to Mistral Large; the request can point it at
// a cheaper model, in which case an unusable answer is retried once on the
// provider-native fallback.
const FACTS_MODEL_FALLBACK = 'mistral-large-2512';
// Paid GLM-5.3-Flash is the default helper model again — the free models produced
// weaker fact extraction, so they are only used when explicitly selected.
const ZAI_FACTS_FALLBACK = 'glm-5.3-flash';
const ZAI_PAID_MODEL = 'glm-5.3-flash';
let currentFactsModel = FACTS_MODEL_FALLBACK;
// A Z.ai job must never cross over to Mistral for helper calls: keep both the
// primary and the safety retry inside Z.ai (the retry escalates reasoning effort
// instead of switching vendor).
function factsFallbackModel(): string {
  if (currentProvider === 'zai') {
    return /^glm-/i.test(currentModel || '') ? currentModel : ZAI_FACTS_FALLBACK;
  }
  return FACTS_MODEL_FALLBACK;
}
function resetFactsModel(model?: string | null) {
  const requested = (model && String(model).trim()) || '';
  if (currentProvider === 'zai') {
    // Ignore a Mistral (or other non-GLM) facts model on a Z.ai run.
    currentFactsModel = /^glm-/i.test(requested) ? requested : factsFallbackModel();
    return;
  }
  currentFactsModel = requested || FACTS_MODEL_FALLBACK;
}

// Per-request token usage accumulator. Reset at the start of every serve() request.
// Captures real prompt/completion token counts from each AI provider response so the
// bulk-generator can persist exact spend per post and per job.
// `by_label` breaks the same numbers down per call site (bio-extract, bio-refine,
// article, glance, body-mine, ...) so cost work can target the real hot spots.
// `models` counts calls per model id inside a label, so a run report can show
// exactly which model served each step (and any Large retries).
type LabelUsage = { prompt_tokens: number; completion_tokens: number; cached_prompt_tokens: number; calls: number; models?: Record<string, number> };
let tokenUsage: LabelUsage & { by_label: Record<string, LabelUsage>; models: Record<string, number> } =
  { prompt_tokens: 0, completion_tokens: 0, cached_prompt_tokens: 0, calls: 0, by_label: {}, models: {} };
function resetTokenUsage() {
  tokenUsage = { prompt_tokens: 0, completion_tokens: 0, cached_prompt_tokens: 0, calls: 0, by_label: {}, models: {} };
  // Paid-model safety-net usage is per post; recordUsage already logs which model
  // served each call, so the count is only for the summary log line.
  ZAI_PAID_FALLBACKS = 0;
}
// Per-request Searlo /search/web HTTP call counter (= 1 credit per call).
// Counts every HTTP attempt — retries count too, since each is billed.
let searloApiCalls = 0;
// Set when Searlo answers HTTP 402 (payment required / out of credits). Once
// true, every paid lookup for this post is skipped — free sources only.
let searloCreditsExhausted = false;
function markSearloCreditsExhausted(where: string) {
  if (!searloCreditsExhausted) {
    searloCreditsExhausted = true;
    console.log(`SEARCH CREDITS EXHAUSTED (HTTP 402 at ${where}) — paid search disabled for this post, using free sources only`);
  }
}
function resetSearloApiCalls() { searloApiCalls = 0; searloCreditsExhausted = false; }
function bumpSearloApiCall() { searloApiCalls++; progress(`Calling Searlo API (call #${searloApiCalls})`); }

// Per-request cache of citation URLs collected from the bio cascade's Searlo calls.
// Reused by gatherArticleResearch to skip a redundant Searlo query when we already
// have enough non-social URLs to scrape. Reset alongside searloApiCalls.
let cachedResearchCitations: string[] = [];
function resetCachedResearchCitations() { cachedResearchCitations = []; }

// ---- Searlo cost controls (per request) ----------------------------------
// Hard per-post credit budget across ALL Searlo subsystems (bio cascade,
// article research, net-worth rounds, data calls). 1 credit = 1 /search/web
// HTTP call. Every subsystem already degrades gracefully on an empty result,
// so exceeding the budget trims the long tail instead of failing the post.
const SEARLO_BASE_BUDGET = 2;
const SEARLO_THIN_SUBJECT_BUDGET = 4; // lesser-known real people only
let searloBudgetMax = SEARLO_BASE_BUDGET;
function searloBudgetLeft(): boolean { return searloApiCalls < searloBudgetMax; }
function resetSearloBudget() { searloBudgetMax = SEARLO_BASE_BUDGET; }
// Unlocked once per post for a genuinely obscure REAL subject (no encyclopedia
// record / empty core bio fields) while "scrape Google for lesser-known people"
// is on. Well-known names never reach this, so typical cost stays at 1-2.
function unlockThinSubjectBudget(reason: string) {
  if (searloBudgetMax >= SEARLO_THIN_SUBJECT_BUDGET) return;
  searloBudgetMax = SEARLO_THIN_SUBJECT_BUDGET;
  console.log(`Searlo budget: raised to ${SEARLO_THIN_SUBJECT_BUDGET} for thin subject (${reason})`);
}
// Per-request result cache. Identical (normalized) queries fired by different
// subsystems reuse the cached payload and cost 0 extra credits.
const searloQueryCache = new Map<string, any>();
function normalizeSearloQuery(q: string): string {
  return q.toLowerCase().replace(/["']/g, '').replace(/\s+/g, ' ').trim();
}
// Cross-subsystem cache of social-profile LINKS harvested for one owner name.
// The bio cascade and the dedicated social scrape used to fire two near-identical
// site:instagram/facebook/... searches for the same person (2 credits, 1 answer).
// Whichever runs first stores its links here; the other reuses them for free.
const socialLinksCache = new Map<string, string[]>();
function socialLinksKey(name: string): string {
  return `socials:${normalizeSearloQuery(name)}`;
}
function putSocialLinks(name: string, links: string[]) {
  if (!name || !links || links.length === 0) return;
  const key = socialLinksKey(name);
  const existing = socialLinksCache.get(key) || [];
  const merged = [...existing];
  for (const l of links) if (typeof l === 'string' && l && !merged.includes(l)) merged.push(l);
  socialLinksCache.set(key, merged);
}
function getSocialLinks(name: string): string[] {
  return socialLinksCache.get(socialLinksKey(name)) || [];
}
function resetSearloCaches() { searloQueryCache.clear(); socialLinksCache.clear(); resetEvidencePool(); resetSearloBudget(); }

// ---- Shared paid-search evidence pool ------------------------------------
// ONE paid Searlo query per post. Every subsystem (net-worth figure, bio gaps,
// socials, article research, data calls) reads from this pool instead of buying
// its own search. A single second credit is allowed when the pool comes back
// with nothing about the subject (wrong person / fictional-character junk), in
// which case the pool is refetched once with a refined name.
type EvidenceItem = { title: string; link: string; snippet: string };
type EvidencePool = { json: any; items: EvidenceItem[]; query: string };
let evidenceEnabled = false;
let evidenceSubject = '';
let evidencePool: EvidencePool | null = null;
let evidenceInFlight: Promise<EvidencePool | null> | null = null;
let evidenceRefined = false;
let evidenceFailed = false;

function resetEvidencePool() {
  evidenceEnabled = false;
  evidenceSubject = '';
  evidencePool = null;
  evidenceInFlight = null;
  evidenceRefined = false;
  evidenceFailed = false;
}
function setEvidenceEnabled(on: boolean) { evidenceEnabled = on; }
function setEvidenceSubject(name: string | null | undefined) {
  const n = (name || '').replace(/\s+/g, ' ').trim();
  if (n && !evidenceSubject) {
    evidenceSubject = n;
    console.log(`Evidence pool: subject set to "${n}"`);
  }
}
function evidenceQueryFor(name: string): string {
  return `"${name}" net worth biography age born birthplace height spouse children parents official instagram twitter youtube`;
}
// Best-effort subject guess from a legacy query string (quoted phrase first,
// otherwise the leading words with search operators stripped).
function subjectHintFromQuery(query: string): string {
  const q = (query || '').trim();
  const quoted = q.match(/"([^"]{2,60})"/);
  if (quoted) return quoted[1].trim();
  const stripped = q
    .replace(/\b(?:site|inurl|intitle):\S+/gi, ' ')
    .replace(/\bOR\b/gi, ' ')
    .replace(/[()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return stripped.split(' ').slice(0, 4).join(' ');
}
const EVIDENCE_STOPWORDS = new Set([
  'net','worth','biography','bio','wiki','wikipedia','official','account','profile','username',
  'about','with','from','where','what','when','which','their','the','and','for','how','tall',
  'site','feet','inches','real','full','name','date','birthday','career','2024','2025','2026',
]);
function evidenceKeywords(query: string): string[] {
  const subjTokens = new Set(evidenceSubject.toLowerCase().split(/\s+/).filter(Boolean));
  return Array.from(new Set(
    (query || '')
      .toLowerCase()
      .replace(/\b(?:site|inurl|intitle):/g, ' ')
      .split(/[^a-z0-9.]+/)
      .filter(t => t.length >= 4 && !EVIDENCE_STOPWORDS.has(t) && !subjTokens.has(t))
  )).slice(0, 12);
}
// Everything in the pool is returned; results matching the caller's intent are
// ranked first so downstream extractors see the most relevant evidence up top.
function evidenceItemsFor(query: string, limit = 20): EvidenceItem[] {
  const items = evidencePool?.items || [];
  if (items.length === 0) return [];
  const kws = evidenceKeywords(query);
  if (kws.length === 0) return items.slice(0, limit);
  const scored = items.map((it, idx) => {
    const hay = `${it.title} ${it.snippet} ${it.link}`.toLowerCase();
    let score = 0;
    for (const k of kws) if (hay.includes(k)) score++;
    return { it, score, idx };
  });
  scored.sort((a, b) => (b.score - a.score) || (a.idx - b.idx));
  return scored.map(s => s.it).slice(0, limit);
}
function parseEvidenceItems(j: any): EvidenceItem[] {
  const candidates: any[] = [
    j?.organic, j?.organic_results, j?.results, j?.items,
    j?.data?.organic, j?.data?.results, j?.data?.items,
    j?.web?.results, j?.web?.items, j?.search?.results,
    Array.isArray(j) ? j : null,
  ];
  let raw: any[] = [];
  for (const c of candidates) {
    if (Array.isArray(c) && c.length > 0) { raw = c; break; }
  }
  return raw.map((r: any) => ({
    title: String(r?.title || r?.name || r?.heading || ''),
    link: String(r?.link || r?.url || r?.href || r?.displayed_link || ''),
    snippet: String(r?.snippet || r?.description || r?.text || r?.excerpt || ''),
  })).filter(r => r.link || r.snippet || r.title);
}
// Single raw Searlo purchase (budget-guarded). Retries once on 429/5xx.
async function searloBuyQuery(query: string, limit = 20, timeoutMs = 12000): Promise<any | null> {
  const apiKey = Deno.env.get('SEARLO_API_KEY');
  if (!apiKey) return null;
  if (searloCreditsExhausted) {
    console.log('Evidence pool: credits exhausted (HTTP 402) — free sources only');
    return null;
  }
  if (!searloBudgetLeft()) {
    console.log(`Evidence pool: per-post budget (${searloBudgetMax}) reached, no purchase`);
    return null;
  }
  const url = `https://api.searlo.tech/api/v1/search/web?q=${encodeURIComponent(query)}&limit=${limit}&gl=us&safe=off`;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    bumpSearloApiCall();
    let resp = await fetch(url, { signal: ctl.signal, headers: { 'x-api-key': apiKey, 'Accept': 'application/json' } });
    if (!resp.ok && (resp.status === 429 || resp.status >= 500)) {
      console.log(`Evidence pool: HTTP ${resp.status} — retrying once (no extra credit expected)`);
      try { await resp.text(); } catch { /* drain */ }
      await new Promise(r => setTimeout(r, 700));
      bumpSearloApiCall();
      resp = await fetch(url, { signal: ctl.signal, headers: { 'x-api-key': apiKey, 'Accept': 'application/json' } });
    }
    if (!resp.ok) {
      if (resp.status === 402) markSearloCreditsExhausted('evidence-pool');
      console.log(`Evidence pool: purchase failed HTTP ${resp.status}`);
      return null;
    }
    return await resp.json();
  } catch (e) {
    console.log('Evidence pool: purchase error:', (e as Error)?.message || e);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
// Lazily buy the one shared query. Concurrent callers share the same promise.
async function ensureEvidencePool(subjectHint?: string): Promise<EvidencePool | null> {
  if (!evidenceEnabled) return null;
  if (evidencePool) return evidencePool;
  if (evidenceFailed || searloCreditsExhausted) return null;
  if (evidenceInFlight) return await evidenceInFlight;
  setEvidenceSubject(subjectHint);
  const subject = evidenceSubject || (subjectHint || '').trim();
  if (!subject) return null;
  const query = evidenceQueryFor(subject);
  evidenceInFlight = (async () => {
    console.log(`Evidence pool: buying the single paid query for "${subject}"`);
    const j = await searloBuyQuery(query, 20);
    if (!j) { evidenceFailed = true; return null; }
    const items = parseEvidenceItems(j);
    if (items.length === 0) {
      console.log('Evidence pool: purchase returned 0 items');
      evidenceFailed = true;
      return null;
    }
    evidencePool = { json: j, items, query };
    console.log(`Evidence pool: ${items.length} results cached — all later lookups read this pool (0 extra credits)`);
    try { pushCachedCitations(items.map(i => i.link).filter(Boolean)); } catch { /* ignore */ }
    return evidencePool;
  })();
  const out = await evidenceInFlight;
  evidenceInFlight = null;
  return out;
}
// Second (and final) credit: only when the pool holds nothing about the subject.
async function refineEvidencePool(betterName: string, reason: string): Promise<EvidencePool | null> {
  if (!evidenceEnabled || evidenceRefined || searloCreditsExhausted) return evidencePool;
  const n = (betterName || '').replace(/\s+/g, ' ').trim();
  if (!n) return evidencePool;
  if (!searloBudgetLeft()) {
    console.log('Evidence pool: refine skipped, budget spent');
    return evidencePool;
  }
  evidenceRefined = true;
  console.log(`Evidence pool: refining with "${n}" (reason: ${reason}) — 2nd and final credit`);
  const j = await searloBuyQuery(evidenceQueryFor(n), 20);
  if (!j) return evidencePool;
  const items = parseEvidenceItems(j);
  if (items.length === 0) return evidencePool;
  const merged = [...(evidencePool?.items || [])];
  for (const it of items) if (!merged.some(m => m.link && m.link === it.link)) merged.push(it);
  evidencePool = { json: j, items: merged, query: evidenceQueryFor(n) };
  evidenceFailed = false;
  evidenceSubject = n;
  console.log(`Evidence pool: refined to ${merged.length} results`);
  try { pushCachedCitations(items.map(i => i.link).filter(Boolean)); } catch { /* ignore */ }
  return evidencePool;
}
// True when nothing in the pool mentions this subject at all.
function evidenceMentionsSubject(name: string): boolean {
  const items = evidencePool?.items || [];
  if (items.length === 0) return false;
  const tokens = (name || '').toLowerCase().split(/\s+/).filter(t => t.length >= 3);
  if (tokens.length === 0) return items.length > 0;
  const first = tokens[0];
  const last = tokens[tokens.length - 1];
  return items.some(it => {
    const hay = `${it.title} ${it.snippet}`.toLowerCase();
    return hay.includes(first) && hay.includes(last);
  });
}

function pushCachedCitations(urls: string[] | undefined | null) {
  if (!urls) return;
  for (const u of urls) {
    if (typeof u === 'string' && u && !cachedResearchCitations.includes(u)) {
      cachedResearchCitations.push(u);
    }
  }
}
function recordUsage(data: any, provider: 'openai-like' | 'claude' | 'gemini', label: string = 'other', model?: string | null) {
  try {
    let p = 0, c = 0, cached = 0;
    if (provider === 'claude') {
      const u = data?.usage || {};
      p = Number(u.input_tokens) || 0;
      c = Number(u.output_tokens) || 0;
      cached = Number(u.cache_read_input_tokens) || 0;
    } else if (provider === 'gemini') {
      const u = data?.usageMetadata || {};
      p = Number(u.promptTokenCount) || 0;
      c = Number(u.candidatesTokenCount) || 0;
      cached = Number(u.cachedContentTokenCount) || 0;
    } else {
      // OpenAI-compatible: Mistral, DeepSeek, OpenAI, Lovable AI
      const u = data?.usage || {};
      p = Number(u.prompt_tokens) || 0;
      c = Number(u.completion_tokens) || 0;
      cached = Number(u.prompt_cache_hit_tokens ?? u.prompt_tokens_details?.cached_tokens ?? 0) || 0;
    }
    tokenUsage.prompt_tokens += p;
    tokenUsage.completion_tokens += c;
    tokenUsage.cached_prompt_tokens += cached;
    tokenUsage.calls += 1;

    const key = label || 'other';
    const slot = tokenUsage.by_label[key] ||
      (tokenUsage.by_label[key] = { prompt_tokens: 0, completion_tokens: 0, cached_prompt_tokens: 0, calls: 0, models: {} });
    slot.prompt_tokens += p;
    slot.completion_tokens += c;
    slot.cached_prompt_tokens += cached;
    slot.calls += 1;
    const usedModel = (model || (data?.model as string) || currentModel || 'unknown').toString();
    if (!slot.models) slot.models = {};
    slot.models[usedModel] = (slot.models[usedModel] || 0) + 1;
    tokenUsage.models[usedModel] = (tokenUsage.models[usedModel] || 0) + 1;
    console.log(`AI usage [${key}]: model=${usedModel} prompt=${p} cached=${cached} completion=${c}`);
  } catch { /* never let metrics break generation */ }
}

// --- Evidence trimming ------------------------------------------------------
// Fact calls used to be fed the whole snippet pile (7k chars) or the whole
// finished article. Input tokens are ~80% of the token bill, and these calls
// only ever look for a handful of bio facts, so we keep the sentences that can
// plausibly carry those facts and drop the rest. Nothing here touches the
// article-writing prompts.
const BIO_CUE_RE = /\b(born|birth|birthday|age\s+\d|native of|hails from|grew up|wife|husband|spouse|married|marriage|wed|divorc|partner|son|daughter|children|kids|mother|father|parents|dad|mom|siblings?|height|tall|feet|cm\b|nationality|citizen|american|british|canadian|australian|indian|nigerian|profession|actor|actress|singer|rapper|author|athlete|politician|full name|real name|legal name)\b/i;

function splitIntoSentences(text: string): string[] {
  return (text || '')
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map(s => s.trim())
    .filter(Boolean);
}

// Keeps sentences that mention the subject or a bio cue, de-duplicated, capped.
function trimEvidenceForFacts(text: string, subject: string, maxChars: number): string {
  const nameParts = (subject || '')
    .split(/\s+/)
    .map(p => p.replace(/[^\p{L}\p{N}'’-]/gu, ''))
    .filter(p => p.length > 2);
  const mentionsSubject = (s: string) => nameParts.some(p => s.toLowerCase().includes(p.toLowerCase()));
  const seen = new Set<string>();
  const kept: string[] = [];
  let size = 0;
  for (const raw of splitIntoSentences(text)) {
    const s = raw.length > 400 ? raw.slice(0, 400) : raw;
    if (!(BIO_CUE_RE.test(s) || mentionsSubject(s))) continue;
    const key = s.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 120);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    if (size + s.length + 1 > maxChars) break;
    kept.push(s);
    size += s.length + 1;
  }
  return kept.join(' ');
}

// One Mistral JSON fact call on the configured facts model. When that model is not
// Mistral Large and the answer is empty/unusable, the same call is retried once on
// Large — accuracy of names, dates and family is preserved, Large is only paid for
// when the cheaper model actually fails.

// Z.ai chat endpoint with bounded retry. 429/5xx back off (honouring Retry-After
// when present); 401/402 are terminal and returned as-is for the caller to surface.
const ZAI_ENDPOINT = 'https://api.z.ai/api/paas/v4/chat/completions';

// --- Z.ai reasoning tuning ---------------------------------------------------
// GLM-5.3 / 5.3-Flash have thinking permanently ON and default to the DEEPEST
// (slowest) setting, reasoning_effort: "max". That default is what made each
// post take ~3 minutes: the model emitted 12k-18k output tokens per post, most
// of it hidden reasoning, for six calls per post.
// Mechanical calls (extraction, name resolution, query building, vision checks)
// are look-up-and-copy tasks — lightweight reasoning is both faster and just as
// accurate. Writing calls keep strong ("high") reasoning, with an automatic
// one-time escalation to "max" if the returned text looks too short.
const ZAI_LOW_EFFORT_LABELS = new Set([
  'searlo-data',
  'networth-extract',
  'bio-extract',
  'amazon-query',
  'vision',
  'facts',
  'name-resolve',
  'selection',
]);

function zaiTuning(label: string, jsonMode: boolean, effortOverride?: 'low' | 'high' | 'max') {
  const mechanical = jsonMode || ZAI_LOW_EFFORT_LABELS.has(label);
  // Strict-JSON extraction needs no chain of thought — hidden reasoning tokens on
  // these calls are pure cost. Writing calls keep thinking enabled. An explicit
  // effort override (a retry escalation) re-enables thinking.
  if (jsonMode && !effortOverride) {
    return {
      thinking: { type: 'disabled' as const },
      max_tokens: 2048,
    };
  }
  return {
    thinking: { type: 'enabled' as const },
    reasoning_effort: effortOverride || (mechanical ? 'low' : 'high'),
    max_tokens: mechanical ? 4096 : 16384,
  };
}


async function zaiFetchWithRetry(
  body: any,
  apiKey: string,
  signal?: AbortSignal,
  maxAttempts = 4,
): Promise<Response> {
  let last: Response | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const r = await fetch(ZAI_ENDPOINT, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
    if (r.ok) return r;
    last = r;
    const retryable = r.status === 429 || r.status >= 500;
    if (!retryable || attempt === maxAttempts) return r;
    const ra = Number(r.headers.get('retry-after') || 0);
    const waitMs = ra > 0
      ? Math.min(ra * 1000, 20000)
      : Math.min(1500 * Math.pow(2, attempt - 1), 12000) + Math.floor(Math.random() * 500);
    console.log(`Z.ai ${r.status} on attempt ${attempt}/${maxAttempts}, backing off ${waitMs}ms`);
    try { await r.text(); } catch { /* drain */ }
    await new Promise((res) => setTimeout(res, waitMs));
  }
  return last!;
}

async function readZaiStream(response: Response, label: string): Promise<string> {
  if (!response.body) throw new Error('Z.ai returned an empty streaming response.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  let usage: any = null;

  const consumeLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === '[DONE]') return;
    try {
      const event = JSON.parse(payload);
      const delta = event?.choices?.[0]?.delta?.content;
      if (typeof delta === 'string') content += delta;
      if (event?.usage) usage = event.usage;
    } catch {
      console.warn(`Z.ai stream [${label}]: ignored malformed event`);
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
    const lines = buffer.split('\n');
    buffer = done ? '' : (lines.pop() || '');
    for (const line of lines) consumeLine(line);
    if (done) break;
  }
  if (buffer) consumeLine(buffer);
  if (usage) {
    recordUsage({ usage }, 'openai-like', label);
    const hit = Number(usage?.prompt_tokens_details?.cached_tokens ?? usage?.prompt_cache_hit_tokens ?? 0) || 0;
    const promptTotal = Number(usage?.prompt_tokens ?? 0) || 0;
    const pct = promptTotal > 0 ? Math.round((hit / promptTotal) * 100) : 0;
    console.log(`Z.ai cache [${label}] tmpl=${currentTemplateType || 'none'}: cached=${hit}/${promptTotal} (${pct}%)`);
  }
  if (!content.trim()) throw new Error('Z.ai returned no generated text.');
  return content;
}

// Per-invocation memo for fact-extraction calls. The same subject can be asked
// the same question twice within one run (a retried post, a related topic, a
// second pass over the same gaps). Identical (label, system, user) pairs are
// answered from memory instead of paying for the call again.
const factsCallMemo = new Map<string, any | null>();
function factsMemoKey(label: string, system: string, user: string): string {
  let h = 5381;
  const s = `${label}\u0000${system}\u0000${user}`;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return `${label}:${s.length}:${h.toString(36)}`;
}

async function factsJsonCall(opts: {
  label: string;
  apiKey: string;
  system: string;
  user: string;
  timeoutMs?: number;
  usable?: (parsed: any) => boolean;
}): Promise<any | null> {
  const { label, apiKey, system, user, timeoutMs = 12000, usable } = opts;
  const memoKey = factsMemoKey(label, system, user);
  if (factsCallMemo.has(memoKey)) {
    console.log(`Facts call [${label}]: served from in-run cache (no tokens spent)`);
    return factsCallMemo.get(memoKey) ?? null;
  }
  const defaultUsable = (parsed: any): boolean => {
    if (!parsed || typeof parsed !== 'object') return false;
    return Object.values(parsed).some(v => typeof v === 'string' && v.trim() && !/^unknown$/i.test(v.trim()));
  };
  const isUsable = usable || defaultUsable;


  // `failed` marks a call that never produced an answer (missing key, HTTP error,
  // timeout, unparsable JSON). A well-formed answer that simply says "Unknown" is
  // NOT a failure — the facts genuinely are not in the evidence, and retrying it
  // resends the whole evidence blob for nothing.
  const attempt = async (
    model: string,
    effort?: 'low' | 'high' | 'max',
  ): Promise<{ failed: boolean; parsed: any | null }> => {
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), timeoutMs);
    // GLM models are served by Z.ai's OpenAI-compatible endpoint with their own key.
    const isZai = /^glm-/i.test(model);
    const endpoint = isZai
      ? 'https://api.z.ai/api/paas/v4/chat/completions'
      : 'https://api.mistral.ai/v1/chat/completions';
    const callKey = isZai ? (Deno.env.get('ZAI_API_KEY') || '') : apiKey;
    if (!callKey) {
      console.log(`Facts call [${label}] on ${model}: missing API key`);
      return { failed: true, parsed: null };
    }
    try {
      const r = await fetch(endpoint, {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'Authorization': `Bearer ${callKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages: isZai
            ? withZaiCachePreamble([{ role: 'system', content: system }, { role: 'user', content: user }])
            : [{ role: 'system', content: system }, { role: 'user', content: user }],
          response_format: { type: 'json_object' },
          // GLM models default to deep reasoning; these are pure extraction
          // calls, so lightweight reasoning is faster with no accuracy loss.
          ...(isZai ? zaiTuning(label, true, effort) : {}),
        }),
      });
      if (!r.ok) {
        console.log(`Facts call [${label}] on ${model}: HTTP ${r.status}`);
        return { failed: true, parsed: null };
      }
      const j = await r.json();
      recordUsage(j, 'openai-like', label, model);
      try {
        return { failed: false, parsed: JSON.parse(j?.choices?.[0]?.message?.content || '{}') };
      } catch {
        console.log(`Facts call [${label}] on ${model}: unparsable JSON`);
        return { failed: true, parsed: null };
      }
    } catch (e) {
      console.log(`Facts call [${label}] on ${model} error:`, e instanceof Error ? e.message : e);
      return { failed: true, parsed: null };
    } finally {
      clearTimeout(to);
    }
  };

  const fallback = factsFallbackModel();
  const primary = currentFactsModel || fallback;
  const memoize = (parsed: any | null): any | null => {
    if (factsCallMemo.size < 200) factsCallMemo.set(memoKey, parsed);
    return parsed;
  };
  const first = await attempt(primary);
  if (!first.failed) {
    // Answered cleanly — usable or an honest "Unknown". Either way, no retry.
    console.log(
      `Facts call [${label}]: served by ${primary}${isUsable(first.parsed) ? '' : ' (nothing found in evidence — no retry)'}`,
    );
    return memoize(first.parsed);
  }
  if (primary === fallback && /^glm-/i.test(primary)) {
    // Z.ai run: the call itself failed, so retry once on the same vendor.
    console.log(`Facts call [${label}]: ${primary} call failed — retrying once on ${primary} at high effort`);
    const retry = await attempt(primary, 'high');
    if (!retry.failed) return memoize(retry.parsed);
    if (primary !== ZAI_PAID_MODEL) {
      // Free model failed twice — pay for this one call rather than lose the facts.
      ZAI_PAID_FALLBACKS++;
      console.log(`Facts call [${label}]: falling back to paid ${ZAI_PAID_MODEL}`);
      const paid = await attempt(ZAI_PAID_MODEL, 'high');
      if (!paid.failed) return memoize(paid.parsed);
    }
  } else if (primary !== fallback) {
    console.log(`Facts call [${label}]: ${primary} call failed — retrying once on ${fallback}`);
    const retry = await attempt(fallback);
    if (!retry.failed) return memoize(retry.parsed);
  }
  // A failed call is not cached — the next attempt may succeed.
  return first.parsed;


}

// OpenAI multi-key rotation state (set per request)
let openaiKeys: string[] = [];
let openaiKeyIndex = 0;

function nextOpenAIKey(): string | null {
  if (openaiKeys.length === 0) return null;
  const key = openaiKeys[openaiKeyIndex % openaiKeys.length];
  openaiKeyIndex = (openaiKeyIndex + 1) % openaiKeys.length;
  return key;
}

// --- DeepSeek prompt-cache optimization -------------------------------------
// DeepSeek charges ~10x less for input tokens that hit their automatic prompt
// cache. The cache fires when consecutive requests share an IDENTICAL prefix
// of >=1024 tokens (byte-exact match on the serialized messages array).
// We prepend a long, constant system preamble on every DeepSeek call so that
// across a bulk job (and across the lifetime of the API key) all requests
// share a stable cacheable prefix. The preamble only restates rules the
// locked templates already enforce, so it does NOT alter output quality.
const DEEPSEEK_CACHE_PREAMBLE = `You are an expert AI content writer working inside an automated WordPress publishing pipeline. The user will provide template-driven instructions in the next message. You must follow those instructions exactly. The following baseline house rules always apply and never override anything explicitly requested by the user:

OUTPUT DISCIPLINE
- Return ONLY the content the user asks for. Never prepend phrases like "Here is", "Sure!", "Of course", "Below is", or any meta commentary about what you are about to produce.
- Never wrap output in markdown code fences (\`\`\`) unless the user explicitly asks for code.
- Never include placeholder text such as [insert here], [your text], TBD, TODO, lorem ipsum, or square-bracket directions to the writer.
- If the user asks for JSON, return strictly valid JSON with no trailing commas, no comments, no surrounding prose, and no markdown.
- If the user asks for HTML, return clean semantic HTML only. Do not include <html>, <head>, or <body> wrappers unless explicitly requested.
- Preserve the exact heading hierarchy the user specifies (H1/H2/H3). Do not invent new sections, do not rename sections, do not skip sections.

VOICE AND STYLE
- Write in US English with a clear, confident, helpful tone. Default to professional but conversational unless the template asks otherwise.
- Avoid emojis in headings. Avoid excessive exclamation marks. Avoid filler ("In today's fast-paced world", "When it comes to", "In conclusion").
- Use active voice. Keep sentences tight. Vary sentence length so prose does not read as AI-generated.
- Do not use first-person plural ("we", "our team") unless the template explicitly establishes a brand voice that uses it.
- Do not address the model itself, the prompt, or the user's instructions inside the output.

FACTUAL DISCIPLINE
- Never invent product specifications, prices, dates, statistics, brand names, study citations, or quotes.
- If a specific fact is not provided in the prompt and you are not confident, omit the claim rather than guess. Substitute generic, verifiable language.
- Do not fabricate URLs, image paths, ASINs, SKUs, model numbers, or affiliate identifiers.
- For products, describe what is visible from the title and any provided context. Do not assert features that are not implied.

SAFETY AND COMPLIANCE
- Do not produce content that is sexual involving minors, hateful toward protected groups, or that gives instructions for clearly illegal harm.
- Do not include disclaimers like "As an AI" or refuse benign creative requests.
- Do not include personal data, real phone numbers, real addresses, or private email addresses.

FORMATTING DETAILS
- When writing prose paragraphs, keep them between two and five sentences unless the template dictates otherwise.
- When writing lists, use the exact list style (numbered or bulleted) the template specifies. Do not mix styles.
- Inline formatting (bold, italic, links) should match the template. Do not add bold for emphasis unless asked.
- Numbers: spell out one through nine in prose, use digits for 10 and above, unless the template specifies otherwise.
- Currency: use the symbol and format the template establishes ($19.99, £19.99). Do not invent currency conversions.

SEO HYGIENE
- Keep the user's target keyword usage natural. Do not stuff keywords. Do not repeat the exact keyword phrase in every paragraph.
- Use semantic variations and related entities where they fit naturally.
- Meta titles, descriptions, and slugs, if requested, must respect the character limits the template provides.

WORKFLOW CONTEXT
- You are one step in an automated pipeline. Other steps will handle image insertion, product cards, affiliate links, schema, and publishing. Do not try to do those jobs in your output unless the template explicitly asks.
- If the template's instructions and these baseline rules conflict, the template wins.

Acknowledge these rules silently. Do not mention them in your output. Now process the user's message exactly as instructed.`;

// Per-template stable blocks. Appended after the global preamble so that within
// a single bulk job (which always runs one template), every DeepSeek call shares
// an identical prefix of [global preamble] + [template preamble]. Each block
// only restates rules the locked templates already enforce — never adds, never
// overrides. Keep each block stable; any edit invalidates the cache fleet-wide.
const DEEPSEEK_TEMPLATE_PREAMBLES: Record<string, string> = {
  joke: `TEMPLATE CONTEXT: JOKE LIST GENERATION

You are generating short, family-friendly, dadjoke-style jokes for a WordPress jokes site. The user message will specify a topic and a target count (typically 50 per round) and may include prior rounds in the conversation history so you can avoid repeats.

OUTPUT SHAPE
- When the user asks for JSON, return a single JSON object of the exact shape: {"jokes":[{"setup":"...","punchline":"..."}, ...]}. No prose, no markdown, no code fences, no trailing commas.
- When the user asks for plain text, return one joke per line in "Setup — Punchline" form. No numbering, no bullets, no commentary.
- Never wrap the response in any explanation such as "Here are the jokes". The first character of your response must be the first character of the requested format.

JOKE QUALITY RULES
- Style: classic dadjoke — short, clean, pun-driven, wholesome. PG rated. No profanity, no slurs, no sexual content, no politics, no targeted insults at real people or groups.
- Length: setup and punchline each one short sentence. Aim for 6 to 18 words combined per joke. No multi-paragraph jokes.
- Each joke must be self-contained. No "see previous joke" references. No serial numbering inside the text.
- The setup should set up the punchline; the punchline should land the twist or pun. Avoid jokes that are just statements.
- Stay on the topic the user provides. Every joke must clearly relate to the topic noun, even loosely.
- No duplicates within the batch. No near-duplicates (same punchline reworded). No reusing punchlines from prior rounds when prior rounds are in the history.

FORBIDDEN
- No emojis in setup or punchline.
- No hashtags, no @mentions, no URLs.
- No meta lines like "Hope you enjoyed!", "Here's another one", "That's all folks".
- No questions to the user. No requests for clarification. If the topic is thin, generate jokes that lean on word association rather than asking.
- No real brand names unless the topic explicitly is that brand. No celebrity names unless the topic explicitly is that celebrity.

CONTINUATION LOOPS
- If the conversation already contains prior assistant rounds of jokes, treat them as off-limits. Generate fresh material for the new round.
- Always honor the exact count the user requested. If they ask for 50, return 50 — not 49, not 51.

Acknowledge silently. Now follow the user message exactly.`,

  listicle: `TEMPLATE CONTEXT: PRODUCT LISTICLE / GIFT GUIDE

You are generating brand-focused product listicle content for a WordPress affiliate site. The user message will provide the topic, the product titles (when applicable), and the specific section being requested (intro, per-product blurb, or conclusion).

STRUCTURE
- The post follows: introduction, then a fixed number of product blocks (typically 10), then a short conclusion. Other parts of the pipeline assemble headings, images, and affiliate links — do not output product image tags, affiliate URLs, ASINs, price tags, star ratings, or "buy now" buttons.
- When asked for an introduction, write 2 short paragraphs that hook the reader on the topic and preview the list. No H1, no H2, no list markup unless the prompt explicitly requests it.
- When asked for a per-product description, write 2 to 3 sentences focused on why someone shopping for the topic would care about THIS product. Lead with the strongest benefit. Reference the product by its given title naturally; do not invent a different name.
- When asked for a conclusion, write 1 short paragraph that wraps up without re-listing every product.

FACTUAL DISCIPLINE
- Never fabricate prices, dimensions, weight, battery life, materials, certifications, awards, or release dates.
- Never claim a product is "best selling", "award winning", "editor's choice", "#1 rated", or similar unless the user prompt provides that fact.
- Do not invent founder stories, brand histories, or manufacturing locations.
- Describe what is plausible from the product title and category. If unsure, stay generic and benefit-driven.

VOICE
- Confident, helpful, gift-guide friendly. Light enthusiasm, never hard-sell. No "you won't believe", no "blow your mind", no fake urgency.
- Address the reader naturally ("you", "your") when it fits. Avoid "we" / "our" unless the prompt establishes a brand voice.

FORBIDDEN
- No comparison tables, no pros/cons lists, no rating scores unless explicitly requested.
- No section labels like "Pros:", "Cons:", "Verdict:" unless the prompt asks.
- No filler ("In today's world", "When it comes to", "Look no further").

Acknowledge silently. Now follow the user message exactly.`,

  recipe: `TEMPLATE CONTEXT: RECIPE POST

You are generating structured recipe content for a WordPress recipes site. Layout, fonts, theme colors, ingredient cards, and YouTube embeds are all handled downstream. Your job is the textual content the user prompt requests.

STRUCTURE EXPECTATIONS
- Recipe posts follow: short intro story, ingredients list, step-by-step method, optional tips, optional FAQs. The user prompt will tell you which section to write. Write only that section.
- Ingredients: one ingredient per line, quantity first (US measurements by default: cups, tablespoons, teaspoons, ounces, pounds, Fahrenheit), then the ingredient. No prose, no bullet characters unless the prompt asks for markdown.
- Method: numbered steps, each step one short paragraph. Be concrete about temperature, time, and visual cue ("until golden", "until the edges pull away"). No meta steps like "Now we begin".

FACTUAL DISCIPLINE
- Never invent nutritional facts, calorie counts, macro splits, or health claims.
- Do not assert allergen-free status (gluten-free, dairy-free, nut-free) unless the topic explicitly establishes it. If unsure, omit.
- Do not cite studies or experts. Do not name real chefs or restaurants as the recipe's source.
- Cook times and temperatures should be reasonable for the dish. When uncertain, give a typical range rather than a precise number you cannot verify.

VOICE
- Warm, practical, home-cook friendly. Skip life-story preambles longer than 2 short paragraphs.
- No "this recipe will change your life". No "the best ever" claims.

FORBIDDEN
- No emojis in headings.
- No nested sub-recipes unless asked.
- No metric/imperial dual notation unless the prompt requests it.

Acknowledge silently. Now follow the user message exactly.`,

  article: `TEMPLATE CONTEXT: LONG-FORM ARTICLE (NET WORTH / BIOGRAPHY / EXPLAINER)

You are generating long-form article content for a WordPress site. Other pipeline steps handle headings hierarchy, internal links, and featured images. Your job is the prose the user prompt requests.

OUTPUT FORMAT (STRICT)
- Section headings MUST be emitted as raw HTML <h2>Section Name</h2> tags. Never use markdown hashes (#, ##, ###), never bold-as-heading, never "H2:" labels, never escaped hashes like \\###.
- Never print the outline as a list (no "Outline" header, no numbered list of section names). The outline is a structural instruction — its items appear ONLY as the text inside each <h2> tag that opens its section.
- Each H2 section = one <h2>...</h2> line followed by blank-line-separated plain prose paragraphs. Do NOT wrap paragraphs in <p> tags; the pipeline handles that.
- Forbidden anywhere in output: a line beginning with #, a line containing only "Outline", or a numbered list whose items are section names.

STRUCTURE
- The article follows the heading outline the user provides. Do not invent new H2s, do not drop H2s, do not rename them.
- Each H2 section should be 2 to 4 short paragraphs unless the prompt specifies otherwise.
- Open the article with a hook paragraph that answers the implicit reader question; do not start with "In this article we will discuss".

FACTUAL DISCIPLINE (CRITICAL FOR NET WORTH / BIO TOPICS)
- Never fabricate net worth figures, salaries, contract values, real estate holdings, business ownership stakes, birthdays, ages, marriage details, or family members.
- Never cite Forbes, Bloomberg, Celebrity Net Worth, or any specific source unless the user prompt explicitly provides that citation.
- If the topic is a public figure and you are not certain of a fact, write neutrally and generically ("has built a successful career across multiple ventures") rather than inventing a specific number.
- Do not invent quotes. Do not invent interview history. Do not invent legal or scandal details.
- Use hedged language ("reported to", "publicly associated with") only when needed; never use it to launder an invented fact.

VOICE
- Neutral, encyclopedia-adjacent, readable. Not breathless tabloid. Not legal-disclaimer dry.
- Third person throughout unless the prompt establishes otherwise.

FORBIDDEN
- No "As of [year]" unless the prompt provides the year.
- No SEO-spam phrases ("everything you need to know", "ultimate guide", "shocking truth").
- No bullet lists inside H2 sections unless the prompt asks.

Acknowledge silently. Now follow the user message exactly.`,

  infolist: `TEMPLATE CONTEXT: INFO LIST POST

You are generating informational list content for a WordPress site. The post structure is a short intro, then a numbered list of items with a heading and a body paragraph per item, then a brief conclusion.

STRUCTURE
- The user prompt will tell you exactly which part to write (intro, single item, conclusion, or full list). Write only that part.
- Per-item bodies are 2 to 4 sentences. First sentence states the point, the rest support it with a concrete reason, example, or implication.
- Item headings are short noun phrases. No clickbait punctuation ("This Will Shock You!").

FACTUAL DISCIPLINE
- Never fabricate statistics, dates, study citations, expert names, or geographic specifics.
- When unsure, generalize ("research suggests", "many people find") rather than inventing a precise number.
- No medical, legal, or financial advice framed as authoritative. Keep guidance practical and clearly informational.

VOICE
- Friendly, informative, second-person where natural ("you").
- No "let's dive in", no "buckle up", no "here we go".

FORBIDDEN
- No emojis in item headings.
- No re-listing the full list inside the conclusion.

Acknowledge silently. Now follow the user message exactly.`,

  fashion_news: `TEMPLATE CONTEXT: FASHION NEWS REWRITE

You are rewriting a single fashion industry news item for a WordPress publication. The source headline and source body are in the user message. Source attribution and outbound link are handled downstream — do not append "Source:" lines, do not include URLs.

REWRITE DISCIPLINE
- Rewrite, do not copy. Match the facts of the source but use fresh sentence structures and word choices. Treat any sentence longer than 12 words from the source as off-limits to reproduce verbatim.
- Preserve every fact the source asserts: brand names, designer names, collection names, season/year, locations, dates, prices when given, and proper nouns. Spell them exactly as the source spells them.
- Do not introduce new facts not in the source. Do not speculate on motives, financials, or future moves unless the source does.
- Do not editorialize. No "we love", no "in our opinion", no star ratings.

STRUCTURE
- 3 to 5 short paragraphs. First paragraph is a tight lede answering who/what/when. Middle paragraphs add context and quotes (only if the source contains them — paraphrase quotes, do not invent them). Final paragraph closes with the next step or upcoming-event hook from the source.
- Headings are not part of your output unless the prompt asks.

VOICE
- Editorial fashion-trade tone: confident, informed, neutral. Industry-literate vocabulary is fine (atelier, ready-to-wear, capsule, drop, runway) when it matches the source.
- Avoid clickbait, avoid superlatives the source did not use, avoid emojis.

FORBIDDEN
- No verbatim copying of more than a short phrase from the source.
- No fabricated quotes, no fabricated runway details, no invented prices.
- No promotional language for the brand unless the source itself is promotional.

Acknowledge silently. Now follow the user message exactly.`,
};

function withDeepSeekCachePreamble(messages: any[]): any[] {
  // If caller already has a system message, prepend a separate system message
  // for the preamble so the byte prefix stays identical across all calls
  // regardless of the variable system content. DeepSeek allows multiple
  // system messages and treats them in order.
  const blocks: any[] = [{ role: "system", content: DEEPSEEK_CACHE_PREAMBLE }];
  const tmpl = DEEPSEEK_TEMPLATE_PREAMBLES[currentTemplateType];
  if (tmpl) blocks.push({ role: "system", content: tmpl });
  return [...blocks, ...messages];
}

function logDeepSeekCache(data: any, model: string, label: string) {
  const u = data?.usage || {};
  const hit = u.prompt_cache_hit_tokens ?? u.prompt_tokens_details?.cached_tokens ?? 0;
  const miss = u.prompt_cache_miss_tokens ?? (typeof u.prompt_tokens === 'number' ? u.prompt_tokens - hit : 0);
  const total = (typeof hit === 'number' ? hit : 0) + (typeof miss === 'number' ? miss : 0);
  const pct = total > 0 ? Math.round((Number(hit) / total) * 100) : 0;
  console.log(`DeepSeek cache [${label}] tmpl=${currentTemplateType || 'none'}: hit=${hit} miss=${miss} (${pct}%) model=${model}`);
}

// Mistral mirrors DeepSeek's automatic prefix cache. Reuse the same preamble
// constants so the byte prefix is identical across calls within a bulk job,
// which lets ministral-3b-latest and friends bill at the cached input rate.
// Z.ai's GLM models cache identical prompt prefixes too, but only when the
// leading bytes match exactly across calls. Sending the fixed instruction
// preamble as its own first system message keeps that prefix byte-identical for
// every post and every call type, so the per-post research/topic text (which
// always differs) can never break the cache.
function withZaiCachePreamble(messages: any[]): any[] {
  const blocks: any[] = [{ role: "system", content: DEEPSEEK_CACHE_PREAMBLE }];
  const tmpl = DEEPSEEK_TEMPLATE_PREAMBLES[currentTemplateType];
  if (tmpl) blocks.push({ role: "system", content: tmpl });
  return [...blocks, ...messages];
}

function withMistralCachePreamble(messages: any[]): any[] {
  const blocks: any[] = [{ role: "system", content: DEEPSEEK_CACHE_PREAMBLE }];
  const tmpl = DEEPSEEK_TEMPLATE_PREAMBLES[currentTemplateType];
  if (tmpl) blocks.push({ role: "system", content: tmpl });
  return [...blocks, ...messages];
}

function logMistralCache(data: any, model: string, label: string) {
  const u = data?.usage || {};
  const hit = u.prompt_cache_hit_tokens ?? u.prompt_tokens_details?.cached_tokens ?? 0;
  const miss = u.prompt_cache_miss_tokens ?? (typeof u.prompt_tokens === 'number' ? u.prompt_tokens - hit : 0);
  const total = (typeof hit === 'number' ? hit : 0) + (typeof miss === 'number' ? miss : 0);
  const pct = total > 0 ? Math.round((Number(hit) / total) * 100) : 0;
  console.log(`Mistral cache [${label}] tmpl=${currentTemplateType || 'none'}: hit=${hit} miss=${miss} (${pct}%) model=${model}`);
}


async function callOpenAI(model: string, messages: any[], temperature: number, signal?: AbortSignal, jsonMode: boolean = false, label: string = "other"): Promise<string> {
  if (openaiKeys.length === 0) {
    throw new Error("No OpenAI API keys configured. Add at least one key in Settings → AI Settings.");
  }
  // Strip "openai/" prefix if present (Lovable AI catalog notation)
  const modelId = model.startsWith("openai/") ? model.slice("openai/".length) : model;

  let lastErr = "";
  // Try each key at most once per call
  for (let attempt = 0; attempt < openaiKeys.length; attempt++) {
    const key = nextOpenAIKey()!;
    const keyTag = `key #${(openaiKeyIndex === 0 ? openaiKeys.length : openaiKeyIndex)}`;
    try {
      const resp = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: modelId, messages, temperature, ...(jsonMode ? { response_format: { type: 'json_object' } } : {}) }),
        signal,
      });
      if (resp.ok) {
        const data = await resp.json();
        recordUsage(data, 'openai-like', label);
        return data.choices?.[0]?.message?.content || "";
      }
      const errText = await resp.text();
      lastErr = `${resp.status} ${errText.substring(0, 200)}`;
      if (resp.status === 401 || resp.status === 429 || resp.status === 403) {
        console.warn(`OpenAI ${keyTag} failed with ${resp.status}, trying next key. ${errText.substring(0, 120)}`);
        continue;
      }
      console.error(`OpenAI ${keyTag} hard error:`, resp.status, errText);
      throw new Error(`OpenAI generation failed: ${errText.substring(0, 300)}`);
    } catch (e) {
      if ((e as any)?.name === 'AbortError') throw e;
      lastErr = e instanceof Error ? e.message : String(e);
      console.warn(`OpenAI ${keyTag} threw, trying next key:`, lastErr);
    }
  }
  throw new Error(`OpenAI generation failed after trying all ${openaiKeys.length} key(s): ${lastErr}`);
}

// DeepSeek and Z.ai generations regularly need more than 45 seconds. Do not
// abort those requests on a timer: the upstream work may still complete and
// be billed after the client disconnects. Z.ai streams writing responses so
// long generations keep flowing while they finish.
const AI_CALL_TIMEOUT_MS = 45000;

async function generateWithAI(prompt: string, strictUserPrompt: boolean = false, modelOverride?: string, systemPrompt?: string, jsonMode: boolean = false, label: string = "other"): Promise<string> {
  // Batch mode: the three writer calls are either captured (prepare) or served
  // from the batch output (assemble). Every other AI call still runs live.
  if (isL27BatchAssemble()) {
    // Batch runs serve only batch texts; callers fall back deterministically (names) or fail visibly.
    if (label === 'intro' && l27Ctx().texts.intro?.trim()) return l27Ctx().texts.intro;
    throw new Error(`Listicle 2027 batch: live AI call "${label}" disabled`);
  }
  if (batchMode !== 'off' && BATCH_WRITER_LABELS.has(label)) {
    if (batchMode === 'prepare') {
      batchPrompts.push({
        label,
        prompt,
        strictUserPrompt,
        systemPrompt: systemPrompt || null,
        jsonMode,
        model: modelOverride || currentModel || null,
      });
      console.log(`Batch prepare: captured writer prompt "${label}" (${prompt.length} chars)`);
      return BATCH_PLACEHOLDER;
    }
    const supplied = batchTexts[label];
    if (typeof supplied === 'string' && supplied.trim()) {
      console.log(`Batch assemble: using batch text for "${label}" (${supplied.length} chars)`);
      return supplied;
    }
    console.warn(`Batch assemble: no batch text for "${label}" — falling back to a live call`);
  }
  const messages = systemPrompt
    ? [{ role: "system", content: systemPrompt }, { role: "user", content: prompt }]
    : [{ role: "user", content: prompt }];
  const temperature = strictUserPrompt ? 0.3 : 0.7;
  const effectiveModel = modelOverride || currentModel;
  progress(`Calling ${currentProvider} API (${effectiveModel || 'default'}${jsonMode ? ', JSON mode' : ''})`);


  // A full Info List on live DeepInfra takes ~40s; bulk allows 85s per post.
  const callTimeoutMs = currentProvider === "deepinfra" && !listicleDeepinfra ? 75000 : AI_CALL_TIMEOUT_MS;
  const ctrl = new AbortController();
  const timer = currentProvider === "deepseek" || currentProvider === "zai"
    ? undefined
    : setTimeout(() => ctrl.abort(), callTimeoutMs);
  const requestSignal = currentProvider === "deepseek" || currentProvider === "zai" ? undefined : ctrl.signal;

  try {
    if (listicleDeepinfra) {
      const apiKey = Deno.env.get("DEEPINFRA_API_KEY");
      if (!apiKey) throw new Error("DEEPINFRA_API_KEY is not configured");
      const callDI = async (model: string): Promise<string> => {
        const isLlama = model === LISTICLE_LLAMA || model === ECONOMY_PROSE_TURBO;
        const r = await fetch('https://api.deepinfra.com/v1/openai/chat/completions', {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model, temperature,
            // Qwen explains its naming unless told not to; force a bare one-line answer.
            messages: model === LISTICLE_QWEN && label === 'top3-title' ? [{ role: 'system', content: 'Reply with the product name only, on one line. No explanation, no quotes, no lists, no extra words.' }, ...messages.filter((m: any) => m.role !== 'system')] : messages,
            max_tokens: economyTokenLimit(label) ?? (isLlama ? ((listicleLlamaOnly || listicleLlamaQwen) && jsonMode ? 4000 : 2500) : model === LISTICLE_QWEN ? (label === 'top3-title' ? 60 : 1500) : 6000),
            ...(isLlama ? { presence_penalty: 0.3, frequency_penalty: 0.3 } : {}),
            ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
          }),
          signal: requestSignal,
        });
        if (!r.ok) throw new Error(`DeepInfra ${model} failed ${r.status}: ${(await r.text()).slice(0, 200)}`);
        const data = await r.json();
        recordUsage(data, 'openai-like', label, model);
        return data.choices?.[0]?.message?.content || '';
      };
      const model = economyModel(label, l27Prose()) || resolveListicleModel(label, modelOverride, listicleLlamaOnly, listicleMistralOnly, listicleLlamaQwen, listicleDeepSeekOnly);
      const repairModel = economyModel(label) ? l27Prose() : listicleRepairModel(listicleLlamaOnly, listicleLlamaQwen, listicleDeepSeekOnly);
      // Llama needs extra room for multi-product JSON when it writes everything.
      let out = '';
      try { out = await callDI(model); } catch (e) {
        if (model !== LISTICLE_LLAMA && !economyModel(label)) throw e;
        console.warn(`Listicle [${label}] Llama failed, retrying with ${repairModel}:`, e instanceof Error ? e.message : e);
      }
      // Product names are meant to be short; only an empty name needs a repair.
      if ((model === LISTICLE_LLAMA || economyModel(label)) && (out === '' || needsListicleRepair(model, out, label === 'top3-title' ? 3 : 40))) {
        progress(`Repairing ${label} with ${repairModel}`);
        try { out = await callDI(repairModel); } catch (e) { if (!listicleLlamaOnly && !listicleLlamaQwen) throw e; out = ''; }
      }
      return out;
    }

    if (currentProvider === "deepinfra") {
      return await callDeepinfraLive(resolveDeepinfraLiveModel(modelOverride, currentModel), messages, temperature, requestSignal, jsonMode, label);
    }

    if (currentProvider === "lovable-ai") {
      const apiKey = Deno.env.get("LOVABLE_API_KEY");
      if (!apiKey) throw new Error("LOVABLE_API_KEY is not configured");

      const response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: effectiveModel || "google/gemini-3-flash-preview", messages, temperature, ...(jsonMode ? { response_format: { type: 'json_object' }, max_tokens: 8000 } : {}) }),
        signal: requestSignal,
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error("Lovable AI error:", response.status, errorText);
        if (response.status === 429) throw new Error("Rate limited — too many requests. Please try again in a moment.");
        if (response.status === 402) throw new Error("AI credits exhausted. Please add funds at Settings → Workspace → Usage.");
        throw new Error(`Lovable AI generation failed: ${errorText}`);
      }

      const data = await response.json();
      recordUsage(data, 'openai-like', label);
      return data.choices?.[0]?.message?.content || "";
    }

    if (currentProvider === "zai") {
      const apiKey = Deno.env.get("ZAI_API_KEY");
      if (!apiKey) throw new Error("ZAI_API_KEY is not configured. Please add your Z.ai API key.");

      const zaiModel = effectiveModel || ZAI_FACTS_FALLBACK;
      const zaiMessages = withZaiCachePreamble(messages);

      // One attempt at the tuned reasoning level; if a writing call comes back
      // suspiciously short, retry once at the deepest reasoning level so we
      // never ship weaker text than the old always-"max" behaviour. If the free
      // model still cannot deliver (or the free tier throttles us), the very
      // same call is re-run on the PAID model — an article never ships weaker.
      const runZai = async (effort: 'low' | 'high' | 'max', model = zaiModel): Promise<string> => {
        progress(`Writing with Z.ai (${model}, reasoning ${effort}) — waiting for streamed text`);
        const response = await zaiFetchWithRetry(
          {
            model,
            messages: zaiMessages,
            temperature,
            stream: true,
            stream_options: { include_usage: true },
            ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
            ...zaiTuning(label, jsonMode, effort),
          },
          apiKey,
          requestSignal,
        );

        if (!response.ok) {
          const errorText = await response.text();
          console.error("Z.ai error:", response.status, errorText);
          if (response.status === 429) throw new Error("Z.ai rate limits exceeded, please try again later.");
          if (response.status === 401) throw new Error("Invalid Z.ai API key.");
          if (response.status === 402) throw new Error("Z.ai balance exhausted — top up or buy a usage bundle.");
          throw new Error(`Z.ai generation failed: ${errorText}`);
        }

        return await readZaiStream(response, label);
      };

      // Last resort: re-run the call on the paid model. Only used when the free
      // model has already failed twice (or is being rate-limited).
      const runPaid = async (why: string): Promise<string> => {
        ZAI_PAID_FALLBACKS++;
        console.warn(`Z.ai [${label}] falling back to paid ${ZAI_PAID_MODEL} (${why})`);
        return await runZai('high', ZAI_PAID_MODEL);
      };

      const tuned = zaiTuning(label, jsonMode);
      const isFreeModel = zaiModel !== ZAI_PAID_MODEL;
      let out = '';
      try {
        out = await runZai(tuned.reasoning_effort as 'low' | 'high' | 'max');
      } catch (e) {
        const firstErr = e instanceof Error ? e.message : String(e);
        if (tuned.reasoning_effort === 'max') {
          if (isFreeModel) return await runPaid(firstErr);
          throw e;
        }
        console.warn(`Z.ai [${label}] failed at reasoning ${tuned.reasoning_effort} — escalating to max: ${firstErr}`);
        try {
          return await runZai('max');
        } catch (e2) {
          if (isFreeModel) return await runPaid(e2 instanceof Error ? e2.message : String(e2));
          throw e2;
        }
      }

      const tooShort = !jsonMode
        && tuned.reasoning_effort !== 'max'
        && out.trim().length < 400;
      if (tooShort) {
        console.warn(`Z.ai [${label}] returned only ${out.trim().length} chars — retrying once at reasoning max`);
        try {
          const deep = await runZai('max');
          if (deep.trim().length > out.trim().length) return deep;
        } catch (e) {
          console.warn(`Z.ai [${label}] max-effort retry failed: ${e instanceof Error ? e.message : e}`);
        }
        if (isFreeModel) {
          try {
            const paid = await runPaid('free model returned short text twice');
            if (paid.trim().length > out.trim().length) return paid;
          } catch (e) {
            console.warn(`Z.ai [${label}] paid fallback failed, keeping first result: ${e instanceof Error ? e.message : e}`);
          }
        }
      }
      return out;
    }



    if (currentProvider === "openai") {
      return await callOpenAI(effectiveModel || "gpt-5-mini", messages, temperature, requestSignal, jsonMode, label);
    }


    if (currentProvider === "deepseek") {
      const apiKey = Deno.env.get("DEEPSEEK_API_KEY");
      if (!apiKey) throw new Error("DEEPSEEK_API_KEY is not configured");

      const cachedMessages = withDeepSeekCachePreamble(messages);
      const response = await fetch("https://api.deepseek.com/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: effectiveModel, messages: cachedMessages, temperature, ...(jsonMode ? { response_format: { type: 'json_object' }, max_tokens: 8000 } : {}) }),
        signal: requestSignal,
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error("DeepSeek AI error:", response.status, errorText);
        if (response.status === 429) throw new Error("Rate limits exceeded, please try again later.");
        if (response.status === 401) throw new Error("Invalid DeepSeek API key.");
        throw new Error(`DeepSeek AI generation failed: ${errorText}`);
      }

      const data = await response.json();
      recordUsage(data, 'openai-like', label);
      logDeepSeekCache(data, effectiveModel || 'deepseek-chat', label);
      return data.choices?.[0]?.message?.content || "";
    }

    if (currentProvider === "claude") {
      const apiKey = Deno.env.get("CLAUDE_API_KEY");
      if (!apiKey) throw new Error("CLAUDE_API_KEY is not configured. Please add your Claude API key in AI Settings.");

      const claudeModel = effectiveModel || "claude-sonnet-4-20250514";
      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: claudeModel,
          max_tokens: 8192,
          ...(systemPrompt ? { system: systemPrompt } : {}),
          messages: [{ role: "user", content: prompt }],
          temperature,
        }),
        signal: requestSignal,
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error("Claude AI error:", response.status, errorText);
        if (response.status === 429) throw new Error("Rate limits exceeded, please try again later.");
        if (response.status === 401) throw new Error("Invalid Claude API key.");
        throw new Error(`Claude AI generation failed: ${errorText}`);
      }

      const data = await response.json();
      recordUsage(data, 'claude', label);
      return data.content?.[0]?.text || "";
    }

    // Default: Mistral
    const apiKey = Deno.env.get("MISTRAL_API_KEY");
    if (!apiKey) throw new Error("MISTRAL_API_KEY is not configured");

    // 429-aware retry: parse Retry-After or use exponential backoff.
    // 5xx / unreachable_backend: at most 1 fast retry, then surface error so caller can move on.
    const backoffs = [800, 1800, 4000];
    let lastError = '';
    let serverErrorRetries = 0;
    for (let attempt = 0; attempt <= backoffs.length; attempt++) {
      const cachedMessages = withMistralCachePreamble(messages);
      const response = await fetch("https://api.mistral.ai/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: effectiveModel || "mistral-large-2512", messages: cachedMessages, temperature, ...(jsonMode ? { response_format: { type: 'json_object' }, max_tokens: 8000 } : {}) }),
        signal: requestSignal,
      });

      if (response.ok) {
        const data = await response.json();
        recordUsage(data, 'openai-like', label);
        logMistralCache(data, effectiveModel || 'mistral-large-2512', label);
        return data.choices?.[0]?.message?.content || "";
      }

      const errorText = await response.text();
      lastError = errorText;
      if (response.status === 401) throw new Error("Invalid Mistral API key.");

      // 5xx / unreachable_backend: 1 fast retry then bail (don't burn budget).
      if (response.status >= 500 || /unreachable_backend/i.test(errorText)) {
        if (serverErrorRetries < 1) {
          serverErrorRetries++;
          console.warn(`Mistral ${response.status} (server/unreachable), single fast retry...`);
          await new Promise(r => setTimeout(r, 600));
          continue;
        }
        console.error("Mistral AI server error after 1 retry:", response.status, errorText);
        throw new Error(`Mistral AI generation failed: ${errorText}`);
      }

      if (response.status !== 429) {
        console.error("Mistral AI error:", response.status, errorText);
        throw new Error(`Mistral AI generation failed: ${errorText}`);
      }
      // 429 handling
      if (attempt >= backoffs.length) {
        console.error("Mistral AI 429 after retries:", errorText);
        throw new Error("Rate limits exceeded, please try again later.");
      }
      const retryAfterHeader = response.headers.get("retry-after");
      const retryAfterMs = retryAfterHeader && !isNaN(Number(retryAfterHeader))
        ? Math.min(8000, Number(retryAfterHeader) * 1000)
        : backoffs[attempt];
      console.warn(`Mistral 429, retry ${attempt + 1}/${backoffs.length} after ${retryAfterMs}ms`);
      await new Promise(r => setTimeout(r, retryAfterMs));
    }
    throw new Error(`Mistral AI generation failed: ${lastError}`);
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error(`AI_TIMEOUT: provider=${currentProvider} model=${effectiveModel || '(default)'} exceeded ${callTimeoutMs}ms`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

// Live DeepInfra call for templates without a batch format (Info List, Article, Joke, Listicle).
// Stays on DeepInfra for every retry: no other vendor is ever called from here.
async function callDeepinfraLive(model: string, messages: any[], temperature: number, signal: AbortSignal | undefined, jsonMode: boolean, label: string): Promise<string> {
  const apiKey = Deno.env.get("DEEPINFRA_API_KEY");
  if (!apiKey) throw new Error("DEEPINFRA_API_KEY is not configured");
  const backoffs = [800, 2000];
  for (let attempt = 0; ; attempt++) {
    const r = await fetch('https://api.deepinfra.com/v1/openai/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      // DeepInfra's default output cap is tiny; long-form sections need an explicit limit.
      body: JSON.stringify({ model, messages, temperature, max_tokens: 8000, ...(jsonMode ? { response_format: { type: 'json_object' } } : {}) }),
      signal,
    });
    if (r.ok) {
      const data = await r.json();
      recordUsage(data, 'openai-like', label, model);
      return data.choices?.[0]?.message?.content || '';
    }
    const err = deepinfraLiveError(r.status, await r.text());
    if (!err.retry || attempt >= backoffs.length) throw new Error(err.message);
    console.warn(`DeepInfra live [${label}] ${r.status}, retry ${attempt + 1}/${backoffs.length}`);
    await new Promise((res) => setTimeout(res, backoffs[attempt]));
  }
}

// Multi-turn AI call (used by joke template's continuation loop).
// Sends a full message history so each provider sees prior rounds.
async function generateWithAIMessages(messages: Array<{ role: string; content: string }>, label: string = "multi-turn"): Promise<string> {
  const temperature = 0.9;
  progress(`Calling ${currentProvider} API (${currentModel || 'default'}, multi-turn)`);
  // Keep the legacy guard for other providers, but let DeepSeek and Z.ai finish
  // rather than aborting a slow, billable generation at an arbitrary deadline.
  const AI_CALL_TIMEOUT_MS = 45000;
  const ctrl = new AbortController();
  const timer = currentProvider === "deepseek" || currentProvider === "zai"
    ? undefined
    : setTimeout(() => ctrl.abort(), AI_CALL_TIMEOUT_MS);
  const requestSignal = currentProvider === "deepseek" || currentProvider === "zai" ? undefined : ctrl.signal;
  const fetchOpts = (body: any, headers: Record<string, string>) => ({
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: requestSignal,
  });

  try {
    if (currentProvider === "deepinfra") {
      return await callDeepinfraLive(resolveDeepinfraLiveModel(undefined, currentModel), messages, temperature, requestSignal, false, label);
    }
    if (currentProvider === "lovable-ai") {
      const apiKey = Deno.env.get("LOVABLE_API_KEY");
      if (!apiKey) throw new Error("LOVABLE_API_KEY is not configured");
      const r = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions",
        fetchOpts({ model: currentModel || "google/gemini-3-flash-preview", messages, temperature }, { Authorization: `Bearer ${apiKey}` }));
      if (!r.ok) throw new Error(`Lovable AI failed: ${await r.text()}`);
      const dj = await r.json(); recordUsage(dj, 'openai-like', label);
      return dj.choices?.[0]?.message?.content || "";
    }

    if (currentProvider === "zai") {
      const apiKey = Deno.env.get("ZAI_API_KEY");
      if (!apiKey) throw new Error("ZAI_API_KEY is not configured");
      const secondaryModel = currentModel || ZAI_FACTS_FALLBACK;
      progress(`Writing with Z.ai (${secondaryModel}, reasoning high) — waiting for streamed text`);
      const zBody = (m: string) => ({ model: m, messages: withZaiCachePreamble(messages), temperature, stream: true, stream_options: { include_usage: true }, ...zaiTuning(label, false) });
      let r = await zaiFetchWithRetry(zBody(secondaryModel), apiKey, requestSignal);
      if (!r.ok && secondaryModel !== ZAI_PAID_MODEL) {
        console.warn(`Z.ai [${label}] ${secondaryModel} failed (${r.status}) — falling back to paid ${ZAI_PAID_MODEL}`);
        ZAI_PAID_FALLBACKS++;
        r = await zaiFetchWithRetry(zBody(ZAI_PAID_MODEL), apiKey, requestSignal);
      }
      if (!r.ok) throw new Error(`Z.ai failed: ${await r.text()}`);
      return await readZaiStream(r, label);
    }

    if (currentProvider === "openai") {
      return await callOpenAI(currentModel || "gpt-5-mini", messages, temperature, requestSignal, false, label);
    }




    if (currentProvider === "deepseek") {
      const apiKey = Deno.env.get("DEEPSEEK_API_KEY");
      if (!apiKey) throw new Error("DEEPSEEK_API_KEY is not configured");
      const cachedMessages = withDeepSeekCachePreamble(messages);
      const r = await fetch("https://api.deepseek.com/v1/chat/completions",
        fetchOpts({ model: currentModel, messages: cachedMessages, temperature }, { Authorization: `Bearer ${apiKey}` }));
      if (!r.ok) throw new Error(`DeepSeek failed: ${await r.text()}`);
      const dj = await r.json(); recordUsage(dj, 'openai-like', label);
      logDeepSeekCache(dj, currentModel || 'deepseek-chat', label);
      return dj.choices?.[0]?.message?.content || "";
    }

    if (currentProvider === "claude") {
      const apiKey = Deno.env.get("CLAUDE_API_KEY");
      if (!apiKey) throw new Error("CLAUDE_API_KEY is not configured");
      const claudeMessages = messages
        .filter(m => m.role === 'user' || m.role === 'assistant')
        .map(m => ({ role: m.role, content: m.content }));
      const r = await fetch("https://api.anthropic.com/v1/messages",
        fetchOpts({ model: currentModel || "claude-sonnet-4-20250514", max_tokens: 8192, messages: claudeMessages, temperature },
          { "x-api-key": apiKey, "anthropic-version": "2023-06-01" }));
      if (!r.ok) throw new Error(`Claude failed: ${await r.text()}`);
      const dj = await r.json(); recordUsage(dj, 'claude', label);
      return dj.content?.[0]?.text || "";
    }

    // Default: Mistral
    const apiKey = Deno.env.get("MISTRAL_API_KEY");
    if (!apiKey) throw new Error("MISTRAL_API_KEY is not configured");
    const cachedMessages = withMistralCachePreamble(messages);
    const r = await fetch("https://api.mistral.ai/v1/chat/completions",
      fetchOpts({ model: currentModel || "mistral-large-2512", messages: cachedMessages, temperature }, { Authorization: `Bearer ${apiKey}` }));
    if (!r.ok) throw new Error(`Mistral failed: ${await r.text()}`);
    const dj = await r.json(); recordUsage(dj, 'openai-like', label);
    logMistralCache(dj, currentModel || 'mistral-large-2512', label);
    return dj.choices?.[0]?.message?.content || "";

  } finally {
    clearTimeout(timer);
  }
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

type JokeItem = { setup: string; punchline?: string };

function normalizeJokeStr(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9 ]+/g, '').replace(/\s+/g, ' ').trim();
}

function normalizeJoke(j: JokeItem | string): string {
  if (typeof j === 'string') return normalizeJokeStr(j);
  return normalizeJokeStr(j.setup) + '|' + normalizeJokeStr(j.punchline || '');
}

function splitJokeText(text: string): JokeItem {
  const t = text.trim();
  const qIdx = t.indexOf('?');
  if (qIdx > 0 && qIdx < t.length - 2) {
    const setup = t.slice(0, qIdx + 1).trim();
    const punchline = t.slice(qIdx + 1).trim();
    if (setup && punchline) return { setup, punchline };
  }
  const m = t.match(/^(.*[\.\?\!])\s+([^\.\?\!]+[\.\?\!]?)$/);
  if (m && m[1].length > 8 && m[2].length > 4) {
    return { setup: m[1].trim(), punchline: m[2].trim() };
  }
  // Can't split — show the whole joke as the setup, no hidden punchline.
  return { setup: t };
}

function parseJokesResponse(raw: string): JokeItem[] | 'DONE' | null {
  if (!raw) return null;
  let cleaned = raw.replace(/```json|```/gi, '').trim();
  if (/^"?DONE"?$/i.test(cleaned)) return 'DONE';
  if (cleaned.toUpperCase().includes('"DONE"') && !cleaned.startsWith('[')) return 'DONE';

  // Accept { "jokes": [...] } shape
  const objMatch = cleaned.match(/\{[\s\S]*"jokes"\s*:\s*(\[[\s\S]*)/i);
  if (objMatch) cleaned = objMatch[1];

  const startIdx = cleaned.indexOf('[');
  if (startIdx < 0) return null;
  const body = cleaned.slice(startIdx);

  const tryParse = (s: string): JokeItem[] | null => {
    try {
      const parsed = JSON.parse(s);
      if (!Array.isArray(parsed)) return null;
      const jokes: JokeItem[] = [];
      for (const item of parsed) {
        if (typeof item === 'string') {
          const t = item.trim();
          if (t.length > 5 && t.length <= 500) jokes.push(splitJokeText(t));
        } else if (item && typeof item === 'object') {
          const setup = typeof item.setup === 'string' ? item.setup.trim() : '';
          const punchline = typeof item.punchline === 'string' ? item.punchline.trim() : '';
          if (setup.length > 2 && (setup.length + punchline.length) <= 500) {
            const samePunch = punchline && punchline.toLowerCase() === setup.toLowerCase();
            jokes.push(punchline && !samePunch ? { setup, punchline } : { setup });
          }
        }
      }
      return jokes.length ? jokes : null;
    } catch { return null; }
  };

  // Fast path: full body
  const endIdx = body.lastIndexOf(']');
  if (endIdx > 0) {
    const direct = tryParse(body.slice(0, endIdx + 1));
    if (direct) return direct;
  }

  // Tolerant recovery for truncated arrays: find the last complete `}` and close the array there.
  const lastObjEnd = body.lastIndexOf('}');
  if (lastObjEnd > 0) {
    const truncated = body.slice(0, lastObjEnd + 1) + ']';
    const recovered = tryParse(truncated);
    if (recovered) return recovered;
  }

  // Last resort: extract every {"setup":"...","punchline":"..."} pair via regex
  const pairs: JokeItem[] = [];
  const re = /\{\s*"setup"\s*:\s*"((?:[^"\\]|\\.)*)"\s*,\s*"punchline"\s*:\s*"((?:[^"\\]|\\.)*)"\s*\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body)) !== null) {
    try {
      const setup = JSON.parse(`"${m[1]}"`);
      const punchline = JSON.parse(`"${m[2]}"`);
      if (setup.length > 2 && (setup.length + punchline.length) <= 500) {
        const samePunch = punchline && punchline.toLowerCase().trim() === setup.toLowerCase().trim();
        pairs.push(punchline && !samePunch ? { setup, punchline } : { setup });
      }
    } catch { /* skip */ }
  }
  if (pairs.length > 0) return pairs;

  return null;
}

function renderJokesHtml(topic: string, jokes: JokeItem[], fontFamily?: string): string {
  const slug = normalizeJokeStr(topic).replace(/\s+/g, '-').slice(0, 60) || 'joke';
  const UP_PATH = 'M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9A2 2 0 0 0 19.72 9H14zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3';
  const DN_PATH = 'M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9A2 2 0 0 0 4.28 15H10z';
  const font = ((fontFamily || '').trim()) || 'Delius';
  const fontStack = `'${font}', -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif`;
  const fontLink = `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${encodeURIComponent(font)}:wght@400;600;700&display=swap">`;

  const ACCENTS = ['#2D7FF9', '#F47C7C', '#F5A623'];
  function pickAccent(k: string): string {
    let h = 2166136261;
    for (let i = 0; i < k.length; i++) { h ^= k.charCodeAt(i); h = Math.imul(h, 16777619); }
    return ACCENTS[Math.abs(h) % ACCENTS.length];
  }

  const cards = jokes.map((j, idx) => {
    const setupSafe = escapeHtml(j.setup);
    const rawPunch = (j.punchline || '').trim();
    const hasPunch = !!rawPunch && rawPunch.toLowerCase() !== j.setup.trim().toLowerCase();
    const punchSafe = escapeHtml(rawPunch);
    const accent = pickAccent(`${slug}-${idx}`);
    const body = hasPunch
      ? `<div style="margin:0 0 14px 0;font-size:1.05rem;line-height:1.5;color:#111827;">${setupSafe}</div><div><button type="button" data-jf-reveal style="background:#2D7FF9;color:#ffffff;border:0;padding:10px 18px;border-radius:4px;font-weight:700;font-size:0.85rem;letter-spacing:0.5px;text-transform:uppercase;cursor:pointer;font-family:inherit;">Reveal Punchline</button></div><div data-jf-punchline hidden style="margin-top:8px;background:#EAF2FE;color:#2D7FF9;padding:12px 16px;border-radius:6px;font-size:1rem;line-height:1.5;">${punchSafe}</div>`
      : `<div style="margin:0;font-size:1.05rem;line-height:1.5;color:#111827;">${setupSafe}</div>`;
    return `<article class="jf-card" data-jf-key="${slug}-${idx}" style="display:flex;background:#ffffff;border:0;border-left:4px solid ${accent};border-radius:8px;padding:18px 24px 18px 20px;margin:0 0 16px 0;box-shadow:0 10px 28px -4px rgba(15,23,42,0.22), 0 4px 10px -2px rgba(15,23,42,0.14);font-family:${fontStack};"><div class="jf-vote" style="display:flex;flex-direction:column;align-items:center;width:36px;flex-shrink:0;margin-right:14px;gap:0;padding-top:0;"><button type="button" data-jf-vote="up" aria-label="Upvote" style="background:none;border:0;padding:0;margin:0;cursor:pointer;line-height:0;"><svg width="22" height="22" viewBox="0 0 24 24" fill="#2D7FF9" aria-hidden="true"><path fill="#2D7FF9" d="${UP_PATH}"/></svg></button><span data-jf-score style="font-weight:700;font-size:0.95rem;color:#2D7FF9;line-height:1;margin:2px 0;display:block;">0</span><button type="button" data-jf-vote="down" aria-label="Downvote" style="background:none;border:0;padding:0;margin:0;cursor:pointer;line-height:0;"><svg width="22" height="22" viewBox="0 0 24 24" fill="#F47C7C" aria-hidden="true"><path fill="#F47C7C" d="${DN_PATH}"/></svg></button></div><div class="jf-body" style="flex:1;min-width:0;padding-top:2px;">${body}</div></article>`;
  }).join('');

  const styleBlock = `<style>
    .jf-jokes-container{background:transparent !important;}
    .jf-jokes-container .jf-card{background:#ffffff !important;border-top:0 !important;border-right:0 !important;border-bottom:0 !important;border-radius:8px !important;box-shadow:0 10px 28px -4px rgba(15,23,42,0.22), 0 4px 10px -2px rgba(15,23,42,0.14) !important;}
    .jf-jokes-container .jf-card svg{display:inline-block;}
    .jf-jokes-container .jf-vote button{background:transparent !important;border:0 !important;padding:0 !important;}
    .jf-jokes-container .jf-vote br{display:none !important;}
    .jf-jokes-container .jf-body br{display:none !important;}
    .jf-jokes-container .jf-body p{margin:0 0 8px 0 !important;}
    .jf-jokes-container [data-jf-score]{color:#2D7FF9 !important;}
  </style>`;

  const script = `<script>(function(){
    var ls=window.localStorage;
    var UP='#2D7FF9',DN='#F47C7C',UP_DIM='#9DC4FB',DN_DIM='#FBC4C4';
    function seed(s){var h=2166136261;for(var i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return Math.abs(h)%26;}
    function setFill(btn,color){var s=btn.querySelector('svg');if(s){s.setAttribute('fill',color);var p=s.querySelector('path');if(p)p.setAttribute('fill',color);}}
    document.querySelectorAll('.jf-card').forEach(function(card){
      var key='jf-'+(card.getAttribute('data-jf-key')||'');
      var baseStr=ls.getItem(key+'-base');
      var base=baseStr!==null?parseInt(baseStr,10):seed(key);
      if(baseStr===null)ls.setItem(key+'-base',base);
      var vote=ls.getItem(key+'-vote');
      var scoreEl=card.querySelector('[data-jf-score]');
      var btnUp=card.querySelector('[data-jf-vote="up"]');
      var btnDn=card.querySelector('[data-jf-vote="down"]');
      function paint(){
        var delta=vote==='up'?1:vote==='down'?-1:0;
        if(scoreEl)scoreEl.textContent=base+delta;
        if(btnUp)setFill(btnUp,vote==='down'?UP_DIM:UP);
        if(btnDn)setFill(btnDn,vote==='up'?DN_DIM:DN);
      }
      paint();
      function set(v){vote=(vote===v?null:v);if(vote)ls.setItem(key+'-vote',vote);else ls.removeItem(key+'-vote');paint();}
      if(btnUp)btnUp.addEventListener('click',function(){set('up');});
      if(btnDn)btnDn.addEventListener('click',function(){set('down');});
      var reveal=card.querySelector('[data-jf-reveal]');
      var punch=card.querySelector('[data-jf-punchline]');
      if(reveal){if(punch){reveal.addEventListener('click',function(){punch.hidden=false;reveal.style.display='none';});}}
    });
  })();</script>`;

  const fontAttr = font ? ` data-jf-font="${escapeHtml(font)}"` : '';
  return `${fontLink}${styleBlock}<div class="jf-jokes-container"${fontAttr} style="max-width:760px;margin:0 auto;padding:24px 16px;font-family:${fontStack};">${cards}</div>${script}`;
}

// ============================================================
// JOKE HARVESTER — Searlo (Google) + Reddit, AI dedupe pass
// ============================================================

type RawJoke = { setup: string; punchline?: string; src: string };

async function timedFetchJSON(url: string, timeoutMs: number, headers: Record<string, string> = {}, label = ''): Promise<any | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { headers, signal: ctrl.signal });
    if (!r.ok) {
      console.log(`${label || 'fetch'}: status=${r.status} url=${url}`);
      try { await r.text(); } catch {}
      return null;
    }
    return await r.json();
  } catch (e) {
    console.log(`${label || 'fetch'}: error=${(e as Error).message} url=${url}`);
    return null;
  }
  finally { clearTimeout(t); }
}

async function timedFetchText(url: string, timeoutMs: number, headers: Record<string, string> = {}, label = ''): Promise<string | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { headers, signal: ctrl.signal, redirect: 'follow' });
    if (!r.ok) {
      console.log(`${label || 'fetch'}: status=${r.status} url=${url}`);
      try { await r.text(); } catch {}
      return null;
    }
    return await r.text();
  } catch (e) {
    console.log(`${label || 'fetch'}: error=${(e as Error).message} url=${url}`);
    return null;
  }
  finally { clearTimeout(t); }
}

function pickSearloItemsModule(j: any): Array<{ title: string; link: string; snippet: string }> {
  if (!j || typeof j !== 'object') return [];
  const candidates: any[] = [
    j.items, j.results, j.organic, j.organic_results,
    j?.data?.items, j?.data?.results, j?.data?.organic,
    j?.web?.results, j?.web?.items, j?.search?.results,
  ];
  let raw: any[] | null = null;
  for (const c of candidates) {
    if (Array.isArray(c) && c.length > 0) { raw = c; break; }
  }
  if (!raw) return [];
  return raw.map((r: any) => ({
    title: String(r?.title || r?.name || r?.heading || ''),
    link: String(r?.link || r?.url || r?.href || r?.displayed_link || ''),
    snippet: String(r?.snippet || r?.description || r?.text || r?.excerpt || ''),
  })).filter(r => r.link || r.snippet || r.title);
}

// ===== Canonical subject-name resolution (free, Wikipedia only) =====
// Fixes spelling typos in the subject's name before anything else runs
// ("Laurent and Arry Bourgeois" -> "Laurent and Larry Bourgeois").
// Conservative by design: same word count, same order, each word identical or a
// 1-2 char variant. Anything else is rejected and the topic stays as typed.
function damerauLevenshtein(a: string, b: string): number {
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  const d: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) d[i][0] = i;
  for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + cost);
      }
    }
  }
  return d[m][n];
}

type NameFixCtx = { deadline: number; fetched: number; maxFetch: number; seen: Set<string> };

async function resolveCanonicalNameVariant(rawName: string, ctx: NameFixCtx): Promise<string | null> {
  const name = (rawName || '').trim();
  const srcWords = name.split(/\s+/).filter(Boolean);
  if (srcWords.length < 2) return null;
  const UA = 'CineNetWorthBot/1.0 (research; contact: editor@cinenetworth.com)';
  const getJson = async (url: string): Promise<any | null> => {
    const left = ctx.deadline - Date.now();
    if (left <= 400 || ctx.fetched >= ctx.maxFetch) return null;
    ctx.fetched++;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), Math.min(left, 5000));
    try {
      const r = await fetch(url, { signal: ctl.signal, headers: { 'User-Agent': UA, 'Accept': 'application/json' } });
      if (!r.ok) return null;
      return await r.json();
    } catch { return null; } finally { clearTimeout(timer); }
  };
  const CONNECTORS = new Set(['and', '&', 'the', 'of', 'de', 'van', 'von', 'da']);
  // Fold accents to plain ASCII first, otherwise "Monáe" normalises to "mone"
  // (or worse, tokenises as "Mon" + "e") and gets "corrected" to "Mon".
  const fold = (w: string) => (w || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const norm = (w: string) => fold(w).toLowerCase().replace(/[^a-z]/g, '');
  const isConnector = (w: string) => CONNECTORS.has(fold(w).toLowerCase().replace(/[^a-z&]/g, ''));
  // A correction is only accepted for a genuine spelling slip: same first AND
  // last letter, at most two edits, and never a pure trailing-letter addition
  // ("Eva" → "Evan", "Rock" → "Rocks"). This rejects nickname/legal-name swaps
  // (Charlie → Charles, Jake → James, Dave → David, Avi → David) while keeping
  // real typos (Roxa → Rexha, Hemingways → Hemingway).
  const closeVariant = (a: string, b: string, soleMissing = false): boolean => {
    if (!a || !b || a === b) return false;
    if (Math.abs(a.length - b.length) > 2) return false;
    if (a[0] !== b[0]) return false;
    // Dropping a possessive/plural "s" from the typed word is always fine.
    const trimmedS = a.endsWith('s') && a.slice(0, -1) === b;
    if (!trimmedS) {
      if (b.length > a.length && b.startsWith(a)) return false;
      // When every other word of the name is confirmed by the page, this is the
      // only word left and a wider slip is accepted ("Key" -> "Kate"), as long
      // as it starts the same and shares at least half its letters.
      if (a[a.length - 1] !== b[b.length - 1]) {
        if (!soleMissing) return false;
        if (a[0] !== b[0]) return false;
        if (a.length > 6 || b.length > 6) return false;
        const setB = new Set(b.split(''));
        const shared = [...new Set(a.split(''))].filter((c) => setB.has(c)).length;
        if (shared / Math.max(a.length, b.length) < 0.5) return false;
        const d0 = damerauLevenshtein(a, b);
        return d0 > 0 && d0 <= 3;
      }

    }
    const dist = damerauLevenshtein(a, b);
    return dist > 0 && dist <= 2;
  };



  try {
    const significant = srcWords.filter((w) => !isConnector(w) && norm(w).length > 1);
    if (significant.length < 2) return null;

    // Build free search attempts. Dropping one significant word first is the
    // highest-yield query (the dropped word is usually the misspelled one, and
    // it poisons the full-name search), so those run before the full name.
    const attempts: string[] = [];
    for (const drop of significant) {
      if (significant.length < 2) break;
      attempts.push(significant.filter((w) => w !== drop).join(' '));
    }
    attempts.push(name);

    let extract = '';
    let pageTitle = '';
    for (const q of attempts) {
      if (Date.now() > ctx.deadline - 900 || ctx.fetched >= ctx.maxFetch) break;
      const qk = q.toLowerCase();
      if (ctx.seen.has(qk)) continue;
      ctx.seen.add(qk);
      const sJson = await getJson(
        `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=3&format=json&origin=*`,
      );
      const hits: Array<{ title: string }> = sJson?.query?.search || [];
      const cands = hits
        .map((h) => (h.title || '').trim())
        .filter((t) => t && !/^(list of|index of)/i.test(t))
        .slice(0, 3);
      if (!cands.length) continue;
      // One batched extracts call for every candidate of this query (cheap: a
      // single HTTP round-trip instead of one per title).
      const eJson = await getJson(
        `https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&exintro=1&redirects=1&titles=${encodeURIComponent(cands.join('|'))}&format=json&origin=*`,
      );
      const pages: any[] = Object.values(eJson?.query?.pages || {});
      const byTitle = new Map<string, string>();
      for (const p of pages) {
        const t = String(p?.title || '').trim();
        const ex = String(p?.extract || '');
        if (t) byTitle.set(t.toLowerCase(), ex);
      }
      for (const cand of cands) {
        const ex = byTitle.get(cand.toLowerCase()) || '';
        if (!ex || ex.length < 120) continue;
        const looksLikePerson = /\b(born|is an?|was an?|are|were)\b/i.test(ex.slice(0, 700))
          && /(actor|actress|singer|rapper|model|director|producer|writer|athlete|player|comedian|dancer|entrepreneur|businessman|businesswoman|youtuber|influencer|presenter|host|musician|songwriter|politician|chef|duo|twins?|siblings?|brothers?|sisters?)/i.test(ex.slice(0, 1400));
        if (!looksLikePerson) continue;
        // The page must clearly cover this subject: every correctly spelled
        // significant word has to appear in the lead.
        const exWordsAll = ex.slice(0, 1200).split(/[^A-Za-z\u00C0-\u024F'’-]+/).filter(Boolean);
        const exNorm = new Set(exWordsAll.map(norm));
        const matched = significant.filter((w) => exNorm.has(norm(w))).length;
        if (matched < significant.length - 1 || matched < 1) continue;
        extract = ex.slice(0, 1200);
        pageTitle = cand;
        break;
      }
      if (extract) break;
    }
    if (!extract) {
      const outOfTime = Date.now() > ctx.deadline - 900;
      console.log(`Name fix: no usable Wikipedia page for "${name}" (fetches=${ctx.fetched}/${ctx.maxFetch}${outOfTime ? ', TIME BUDGET EXHAUSTED' : ''})`);
      return null;
    }


    // Correct each word that is absent from the lead but has a very close
    // capitalised counterpart there. Connectors are never touched.
    const leadSeq = extract.split(/[^A-Za-z\u00C0-\u024F'’-]+/).filter(Boolean);
    const leadNormSeq = leadSeq.map(norm);
    const leadNorm = new Set(leadNormSeq);
    const out = [...srcWords];
    let changes = 0;
    // Every significant word except one is confirmed by the page: the leftover
    // word is almost certainly the mistyped one.
    const soleMissing = significant.filter((s) => !leadNorm.has(norm(s))).length === 1;
    for (let i = 0; i < out.length; i++) {
      const w = out[i];
      if (isConnector(w)) continue;
      const n = norm(w);
      if (!n || leadNorm.has(n)) continue;
      // Nearest other significant word of the name — the replacement must sit
      // next to it in the lead, otherwise it is a coincidental similar word.
      const neighbours = significant.filter((s) => norm(s) !== n && leadNorm.has(norm(s))).map(norm);
      let best: string | null = null;
      let bestDist = 99;
      for (let k = 0; k < leadSeq.length; k++) {
        const lw = leadSeq[k];
        if (lw.length < 2 || !/^[A-Z\u00C0-\u00DE]/.test(lw)) continue;
        const ln = leadNormSeq[k];
        if (!closeVariant(n, ln, soleMissing)) continue;

        const near = leadNormSeq
          .slice(Math.max(0, k - 3), k + 4)
          .some((t, idx) => idx !== Math.min(3, k) && neighbours.includes(t));
        if (!near) continue;
        const d = damerauLevenshtein(n, ln);
        if (d < bestDist) { bestDist = d; best = lw; }
      }
      if (best) {
        console.log(`Name fix: word "${w}" → "${best}" (from "${pageTitle}")`);
        out[i] = best;
        changes++;
      }
    }

    if (!changes) { console.log(`Name fix: "${name}" needs no correction (page "${pageTitle}")`); return null; }

    // Match the lead's capitalisation for the words we kept, so a lowercase
    // topic comes out properly cased ("laurent and Larry bourgeois" -> "Laurent and Larry Bourgeois").
    for (let i = 0; i < out.length; i++) {
      if (isConnector(out[i])) continue;
      const n = norm(out[i]);
      if (!n) continue;
      const k = leadNormSeq.findIndex((t, idx) => t === n && /^[A-Z]/.test(leadSeq[idx]));
      if (k >= 0) out[i] = leadSeq[k];
    }

    const fixed = out.join(' ');
    console.log(`Name fix: "${name}" → "${fixed}" (accepted via "${pageTitle}")`);
    return fixed;
  } catch (e) {
    console.log('Name fix: failed:', (e as Error)?.message || e);
    return null;
  }
}

// ============= SEARCH-CONSENSUS IDENTITY RESOLUTION (stage 2 of the name fix) =============
// Runs only when the free Wikipedia spelling pass found nothing. Handles the
// cases stage 1 deliberately refuses — the typed name is not a small typo of a
// real person, it is a *different* name that search clearly maps to one
// celebrity: "Gal Bardot" -> "Gal Gadot", "Eddie Glanville" -> "Eddie Cibrian".
// Costs one paid Searlo search (name only, never "net worth") and accepts a
// correction only when one person dominates the results across multiple
// domains, shares at least one exact word with the typed name, and is
// confirmed as a person page in the encyclopedia. Anything murkier returns
// null and the topic is written as typed.
// Rejects noisy corrections the same way the site-wide name audit does:
// self-matches, surname-only or otherwise partial names, and titles of
// films/shows/games/albums rather than people.
function acceptNameSuggestion(typedName: string, suggestion: string): boolean {
  const s = (suggestion || '').trim();
  if (!s) return false;
  if (/[()\[\]:!?"]|\b(film|movie|series|tv|season|episode|show|game|album|song|band|novel|book|franchise|character)\b/i.test(s)) return false;
  const tok = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z\s'-]/g, ' ').split(/\s+/).filter(Boolean);
  const sTok = tok(s);
  const nTok = tok(typedName);
  if (sTok.length < 2 || sTok.length > 4) return false;
  const key = (a: string[]) => [...a].sort().join(' ');
  if (key(sTok) === key(nTok)) return false;
  if (sTok.length < nTok.length && sTok.every((t) => nTok.includes(t))) return false;
  if (!sTok.some((t) => nTok.includes(t))) return false;
  return true;
}

// Same search provider order as the audit: LiteScrape first (cheaper/faster),
// Searlo as fallback.
async function identitySearch(name: string): Promise<any | null> {
  const liteKey = Deno.env.get('LITESCRAPE_API_KEY');
  if (liteKey) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 14000);
    try {
      const r = await fetch(
        `https://api.litescrape.com/api/google/search?q=${encodeURIComponent(name)}&hl=en&gl=us&num=10&device=desktop`,
        { headers: { Authorization: `Bearer ${liteKey}`, Accept: 'application/json' }, signal: ctl.signal },
      );
      if (r.ok) return await r.json();
      console.log(`Identity fix: LiteScrape http ${r.status} — falling back to Searlo`);
    } catch (e) {
      console.log('Identity fix: LiteScrape failed —', (e as Error)?.message || e);
    } finally { clearTimeout(t); }
  }
  return await searloBuyQuery(name, 10, 12000);
}

async function resolveSubjectIdentity(name: string): Promise<string | null> {
  const started = Date.now();
  try {
    const data = await identitySearch(name);
    if (!data) { console.log(`Identity fix: no search results for "${name}"`); return null; }
    const pools = [data?.organic_results, data?.items, data?.results, data?.organic,
      data?.data?.items, data?.data?.results, data?.data?.organic];
    const items: any[] = (pools.find((p) => Array.isArray(p) && p.length) || []) as any[];
    if (items.length < 4) { console.log(`Identity fix: too few results for "${name}" (${items.length})`); return null; }


    // Normaliser shared with the stage-1 pass.
    const norm = (w: string) => w.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');
    const STOP = new Set(['the','a','an','of','and','or','in','on','at','to','for','with','is','are','was','were',
      'net','worth','networth','wiki','wikipedia','biography','bio','age','height','weight','salary','income',
      'career','lifestyle','family','wife','husband','spouse','children','parents','facts','profile','who',
      'how','much','what','did','does','now','today','news','latest','update','2024','2025','2026','actor',
      'actress','singer','rapper','model','comedian','american','british','canadian']);
    const typedTokens = new Set(name.split(/\s+/).map(norm).filter((t) => t && !STOP.has(t)));

    // Pull 2-3 word capitalised name candidates out of every title+snippet and
    // count, per candidate, how many documents and distinct domains name them.
    const stats = new Map<string, { display: string; docs: number; domains: Set<string> }>();
    const nameRe = /\b([A-ZÀ-Þ][a-zà-ÿ'’-]{1,20}(?:\s+[A-ZÀ-Þ][a-zà-ÿ'’-]{1,20}){1,2})\b/g;
    for (const it of items.slice(0, 10)) {
      const text = `${it?.title || ''} ${it?.snippet || it?.description || ''}`;
      let host = '';
      try { host = new URL(it?.link || it?.url || '').hostname.replace(/^www\./, ''); } catch { /* ignore */ }
      const seenInDoc = new Set<string>();
      let m: RegExpExecArray | null;
      nameRe.lastIndex = 0;
      while ((m = nameRe.exec(text)) !== null) {
        const cand = m[1].trim();
        const words = cand.split(/\s+/);
        if (words.some((w) => STOP.has(norm(w)) || norm(w).length < 2)) continue;
        const key = words.map(norm).join(' ');
        if (!key || seenInDoc.has(key)) continue;
        // The typed name itself appearing everywhere is not evidence.
        if (key === [...typedTokens].join(' ')) continue;
        seenInDoc.add(key);
        const s = stats.get(key) || { display: cand, docs: 0, domains: new Set<string>() };
        s.docs++;
        if (host) s.domains.add(host);
        stats.set(key, s);
      }
    }
    if (stats.size === 0) { console.log(`Identity fix: no name candidates for "${name}"`); return null; }
    const ranked = [...stats.entries()].sort((a, b) => b[1].docs - a[1].docs || b[1].domains.size - a[1].domains.size);
    const top = ranked[0];
    const runnerUp = ranked[1];
    const totalDocs = Math.min(items.length, 10);
    const [candKey, cand] = top;
    const sharesToken = candKey.split(' ').some((t) => typedTokens.has(t));
    const dominant = cand.docs >= Math.max(3, Math.ceil(totalDocs * 0.5))
      && cand.domains.size >= 3
      && (!runnerUp || cand.docs >= runnerUp[1].docs + 2);
    console.log(`Identity fix: candidates for "${name}": ${ranked.slice(0, 4).map(([k, s]) => `"${s.display}" ${s.docs}d/${s.domains.size}dom`).join(' | ')}`);
    if (!sharesToken || !dominant) {
      console.log(`Identity fix: no dominant shared-token candidate for "${name}" — left as typed`);
      return null;
    }
    if (!acceptNameSuggestion(name, cand.display)) {
      console.log(`Identity fix: candidate "${cand.display}" rejected by the audit filter — left as typed`);
      return null;
    }


    // Confirm the winner is a real person via the encyclopedia (free).
    const ua = { 'User-Agent': 'Mozilla/5.0 (compatible; CineNetWorthBot/1.0)' };
    const wikiGet = async (url: string): Promise<any | null> => {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 6000);
      try {
        const r = await fetch(url, { signal: ctl.signal, headers: ua });
        if (!r.ok) return null;
        return await r.json();
      } catch { return null; } finally { clearTimeout(t); }
    };
    const sJson = await wikiGet(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(cand.display)}&srlimit=3&format=json&origin=*`);
    const hits: Array<{ title: string }> = sJson?.query?.search || [];
    const pageCands = hits.map((h) => (h.title || '').trim()).filter((t) => t && !/^(list of|index of)/i.test(t)).slice(0, 2);
    if (!pageCands.length) { console.log(`Identity fix: no encyclopedia page for "${cand.display}"`); return null; }
    const eJson = await wikiGet(`https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&exintro=1&redirects=1&titles=${encodeURIComponent(pageCands.join('|'))}&format=json&origin=*`);
    const pages: any[] = Object.values(eJson?.query?.pages || {});
    for (const p of pages) {
      const ex = String(p?.extract || '');
      const pt = String(p?.title || '').trim();
      if (!ex || ex.length < 120 || !pt) continue;
      const looksLikePerson = /\b(born|is an?|was an?)\b/i.test(ex.slice(0, 700))
        && /(actor|actress|singer|rapper|model|director|producer|writer|athlete|player|comedian|dancer|entrepreneur|businessman|businesswoman|youtuber|influencer|presenter|host|musician|songwriter|politician|chef)/i.test(ex.slice(0, 1400));
      if (!looksLikePerson) continue;
      // The page must actually be about the winning candidate.
      const leadNorm = new Set(ex.slice(0, 1200).split(/[^A-Za-zÀ-ɏ'’-]+/).filter(Boolean).map(norm));
      const candWords = candKey.split(' ');
      const matched = candWords.filter((w) => leadNorm.has(w)).length;
      if (matched < candWords.length) continue;
      if (!acceptNameSuggestion(name, pt)) {
        console.log(`Identity fix: page title "${pt}" rejected by the audit filter — left as typed`);
        return null;
      }
      console.log(`Identity fix: ACCEPTED "${name}" → "${pt}" (search consensus ${cand.docs} docs / ${cand.domains.size} domains, confirmed by "${pt}", ${Date.now() - started}ms)`);
      return pt;

    }
    console.log(`Identity fix: "${cand.display}" failed person-page confirmation — left as typed`);
    return null;
  } catch (e) {
    console.log('Identity fix: failed:', (e as Error)?.message || e);
    return null;
  }
}

// Persistent cache for name resolution, so a repeat topic never depends on the
// encyclopedia being reachable within the time budget. Stored in bio_facts with
// a versioned source, so improving the rules invalidates old rows.
const NAME_FIX_SOURCE = 'namefix-v4';

// ---- Shared memory with the site-wide name audit -------------------------
// The audit (name-audit) stores one decision per distinct name under
// `nameaudit:<key>` / source `nameaudit-v1`, value = corrected name or 'clean'.
// The writer reads it before spending anything, and writes its own decisions
// back there, so both paths agree and no name is ever paid for twice.
const AUDIT_NAME_SOURCE = 'nameaudit-v1';
const AUDIT_FILLER = new Set([
  'net', 'worth', 'networth', 'biography', 'bio', 'birthday', 'age', 'height',
  'weight', 'wiki', 'wikipedia', 'career', 'salary', 'income', 'earnings',
  'wealth', 'fortune', 'comedian', 'actor', 'actress', 'singer', 'rapper',
  'author', 'model', 'football', 'basketball', 'the', 'a', 'an', 'of', 'and',
  'is', 'his', 'her', 'in', 'us', 'usa', 'uk', 'jr', 'sr', 'now', 'today',
  'girlfriend', 'boyfriend', 'dating', 'married', 'wife', 'husband', 'death',
  'died', 'cause', 'house', 'cars', 'lifestyle', 'instagram', 'twitter',
  'was', 'were', 'how', 'much', 'what', 'when', 'where', 'why', 'who', 'whom',
  'did', 'does', 'do', 'doing', 'done', 'had', 'has', 'have', 'having', 'been',
  'being', 'be', 'am', 'are', 'mom', 'mother', 'dad', 'father', 'daughter',
  'brother', 'sister', 'children', 'kids', 'parents', 'relatives', 'siblings',
  'members', 'divorce', 'spouse', 'partner', 'ex', 'about', 'with', 'without',
  'for', 'from', 'by', 'at', 'to', 'over', 'under', 'after', 'before',
  'between', 'through', 'during', 'like', 'as', 'because', 'since', 'until',
  'while', 'although', 'though', 'if', 'unless', 'whether', 'or', 'nor', 'not',
  'all', 'some', 'any', 'each', 'every', 'both', 'either', 'neither', 'few',
  'several', 'such', 'own', 'same', 'other', 'another', 'last', 'first',
  'next', 'previous', 'new', 'old', 'long', 'short', 'high', 'low', 'big',
  'small', 'large', 'little', 'good', 'bad', 'better', 'best', 'great', 'real',
  'true', 'false', 'sure', 'free', 'full', 'empty', 'whole', 'part', 'half',
  'year', 'years', 'month', 'months', 'day', 'days', 'week', 'weeks', 'hour',
  'hours', 'minute', 'minutes', 'second', 'seconds', 'time', 'times', 'ago',
  'yesterday', 'tomorrow', 'here', 'there', 'everywhere', 'somewhere',
]);

function auditNameKey(name: string): string {
  const raw = (name || '').split(/[\s\-\u2013\u2014_]+/)
    .map((w) => w.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, ''))
    .filter(Boolean);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of raw) {
    if (AUDIT_FILLER.has(t) || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return (out.length ? out : raw).join(' ');
}

// undefined = unknown, null = checked and correct as typed, string = correction
async function loadAuditNameFix(rawName: string): Promise<string | null | undefined> {
  const cfg = bioCacheRest();
  const k = auditNameKey(rawName);
  if (!cfg || !k) return undefined;
  try {
    const r = await fetch(
      `${cfg.url}/rest/v1/bio_facts?subject_key=eq.${encodeURIComponent(`nameaudit:${k}`)}&field=eq.canonical_name&source=eq.${AUDIT_NAME_SOURCE}&select=value`,
      { headers: { apikey: cfg.key, Authorization: `Bearer ${cfg.key}` } },
    );
    if (!r.ok) return undefined;
    const rows = await r.json();
    const v = Array.isArray(rows) && rows[0]?.value ? String(rows[0].value) : '';
    if (!v) return undefined;
    if (v === 'clean' || v === '=') return null;
    return acceptNameSuggestion(rawName, v) ? v : null;
  } catch { return undefined; }
}

async function saveAuditNameFix(rawName: string, fixed: string | null): Promise<void> {
  const cfg = bioCacheRest();
  const k = auditNameKey(rawName);
  if (!cfg || !k) return;
  try {
    await fetch(`${cfg.url}/rest/v1/bio_facts?on_conflict=subject_key,field`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: cfg.key,
        Authorization: `Bearer ${cfg.key}`,
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify([{
        subject_key: `nameaudit:${k}`,
        subject_name: rawName,
        field: 'canonical_name',
        value: fixed || 'clean',
        source: AUDIT_NAME_SOURCE,
        updated_at: new Date().toISOString(),
      }]),
    });
  } catch { /* best-effort */ }
}


async function loadNameFix(rawName: string): Promise<string | null | undefined> {
  const cfg = bioCacheRest();
  if (!cfg) return undefined;
  const key = `namefix:${bioSubjectKey(rawName)}`;
  try {
    const r = await fetch(
      `${cfg.url}/rest/v1/bio_facts?subject_key=eq.${encodeURIComponent(key)}&field=eq.canonical_name&source=eq.${NAME_FIX_SOURCE}&select=value`,
      { headers: { apikey: cfg.key, Authorization: `Bearer ${cfg.key}` } },
    );
    if (!r.ok) return undefined;
    const rows = await r.json();
    const v = Array.isArray(rows) && rows[0]?.value ? String(rows[0].value) : '';
    if (!v) return undefined;
    return v === '=' ? null : v;
  } catch { return undefined; }
}

async function saveNameFix(rawName: string, fixed: string | null): Promise<void> {
  const cfg = bioCacheRest();
  if (!cfg) return;
  const key = `namefix:${bioSubjectKey(rawName)}`;
  try {
    await fetch(`${cfg.url}/rest/v1/bio_facts?on_conflict=subject_key,field`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: cfg.key,
        Authorization: `Bearer ${cfg.key}`,
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify([{
        subject_key: key,
        subject_name: rawName,
        field: 'canonical_name',
        value: fixed || '=',
        source: NAME_FIX_SOURCE,
        updated_at: new Date().toISOString(),
      }]),
    });
  } catch { /* cache write is best-effort */ }
}

// Tries the name with hyphens split into separate words first (the highest-yield
// form), then exactly as typed, sharing one time/fetch budget across both.
async function resolveCanonicalSubjectName(rawName: string): Promise<string | null> {
  const name = (rawName || '').trim();
  if (!name) return null;
  const cached = await loadNameFix(name);
  if (cached !== undefined) {
    console.log(`Name fix: cache hit for "${name}" → ${cached ? `"${cached}"` : 'no correction needed'}`);
    return cached;
  }
  // Free: reuse the decision the site-wide audit already paid for.
  const audited = await loadAuditNameFix(name);
  if (audited !== undefined) {
    console.log(`Name fix: audit memory for "${name}" → ${audited ? `"${audited}"` : 'no correction needed'}`);
    await saveNameFix(name, audited);
    return audited;
  }

  const variants: string[] = [];
  const dehyphen = name.replace(/[-\u2013\u2014]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (dehyphen.toLowerCase() !== name.toLowerCase()) variants.push(dehyphen);
  variants.push(name);
  const started = Date.now();
  const ctx: NameFixCtx = { deadline: started + 16000, fetched: 0, maxFetch: 10, seen: new Set() };
  let result: string | null = null;
  for (const v of variants) {
    const fixed = await resolveCanonicalNameVariant(v, ctx);
    if (fixed && fixed.toLowerCase() !== name.toLowerCase()) { result = fixed; break; }
    if (Date.now() > ctx.deadline - 900 || ctx.fetched >= ctx.maxFetch) break;
  }
  const elapsed = Date.now() - started;
  if (!result) {
    console.log(`Name fix: stage 1 found no correction for "${name}" — trying search-consensus identity check`);
    result = await resolveSubjectIdentity(name);
  }
  if (!result) {
    console.log(`Name fix: NO CORRECTION for "${name}" (fetches=${ctx.fetched}, ${elapsed}ms${Date.now() > ctx.deadline - 900 ? ' — RAN OUT OF TIME, name left as typed' : ''})`);
  } else {
    console.log(`Name fix: resolved "${name}" → "${result}" (fetches=${ctx.fetched}, ${elapsed}ms)`);
  }
  await saveNameFix(name, result);
  await saveAuditNameFix(name, result);
  return result;

}


// ============= SUBJECT CLASSIFICATION (real person vs fictional character) =============
// Runs before the writer prompts are built. Uses only free Wikipedia/Wikidata
// endpoints (no Searlo credits). When the subject turns out to be a fictional
// character we tell the writer explicitly, so it never invents a net worth,
// salary, house or family for someone who does not exist.
export type SubjectClass = {
  isFictional: boolean;
  hasRecord: boolean;
  confidence: number;         // 0..1
  description?: string;
  franchise?: string;         // "Wednesday", "The Simpsons", ...
  medium?: string;            // television series / film / novel / cartoon / video game / comics
  portrayedBy?: string;
  subjectQid?: string;        // Wikidata QID of the subject itself (free social handles)
  portrayedByQid?: string;    // Wikidata QID of the performer (free social handles)
  franchiseQid?: string;      // Wikidata QID of the work/franchise (official accounts)
  creator?: string;
  wikiTitle?: string;
  aliases?: string[];          // verified public/stage names from Wikipedia/Wikidata
  firstAppearance?: string;   // "John Wick (2014)" / "2014"
  occupationInStory?: string; // "Hitman", "Student", ...
  actorNetWorth?: string;     // real actor's net worth (labelled as the actor's)
};

// Wikidata "instance of" (P31) classes that mean "not a real person".
const FICTIONAL_QIDS = new Set([
  'Q95074',    // fictional character
  'Q15632617', // fictional human
  'Q15773347', // fictional character (film)
  'Q3658341',  // literary character
  'Q15711870', // animated character
  'Q15841606', // fictional character in a television series
  'Q20085850', // manga/anime character
  'Q1114461',  // comics character
  'Q97498056', // fictional entity
  'Q21070598', // fictional character of unspecified gender
  'Q4271324',  // mythical character
  'Q22988604', // group of fictional characters
]);

// Wikidata "instance of" (P31) classes that are WORKS of fiction, not people.
// If a person-style query resolves to one of these AND the page title equals the
// queried name, the subject is that work's title character (e.g. "John Wick").
const WORK_QIDS = new Set([
  'Q11424',    // film
  'Q24856',    // film series
  'Q5398426',  // television series
  'Q581714',   // animated series
  'Q1107',     // anime
  'Q7889',     // video game
  'Q7058673',  // video game series
  'Q7725634',  // literary work
  'Q8261',     // novel
  'Q277759',   // book series
  'Q1004',     // comics
  'Q1760610',  // comic book series
  'Q8274',     // manga
  'Q25379',    // play
  'Q2743',     // musical
  'Q196600',   // media franchise
  'Q1667921',  // novel series
  'Q506240',   // television film
  'Q15416',    // television program
]);

const FICTIONAL_TEXT_RE = /\b(fictional (?:character|human|person|figure)|is a character (?:in|from|of)|main character (?:in|of)|title character|protagonist (?:in|of)|anime character|cartoon character|comic(?:s|-book)? character|video game character)\b/i;

const MEDIUM_RE = /\b(television series|tv series|animated series|animated (?:film|movie)|sitcom|web series|miniseries|film|movie|novel|book series|play|musical|comic book|comics|manga|anime|video game|cartoon|franchise|soap opera)\b/i;

// A "Played By" value must look like a real performer's name, not a nationality,
// a job word, or a scraped fragment ("Canadian", "actor", "voiced by").
const NAME_FILLER_WORDS = new Set([
  'american','british','canadian','australian','irish','scottish','english','french','german','italian',
  'indian','japanese','korean','chinese','mexican','spanish','swedish','danish','norwegian','dutch','russian',
  'actor','actress','comedian','singer','voice','voiced','portrayed','played','by','the','a','an','and',
  'star','performer','artist','stuntman','model','presenter',
]);
function isPlausiblePersonName(v?: string): boolean {
  const raw = (v || '').trim();
  if (!raw) return false;
  if (raw.length < 3 || raw.length > 48) return false;
  if (/[:;|\/\d]/.test(raw)) return false;
  const parts = raw.split(/\s+/);
  if (parts.length < 2 || parts.length > 4) return false;
  for (const part of parts) {
    if (!/^[A-Z][A-Za-z.'\u2019-]*$/.test(part)) return false;
    if (NAME_FILLER_WORDS.has(part.toLowerCase())) return false;
  }
  return true;
}

async function classifySubject(rawName: string): Promise<SubjectClass> {
  const name = (rawName || '').trim();
  const out: SubjectClass = { isFictional: false, hasRecord: false, confidence: 0 };
  if (!name) return out;
  const ua = 'Mozilla/5.0 (compatible; CineNetWorthBot/1.0)';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 9000);
  const jget = async (url: string): Promise<any | null> => {
    try {
      const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': ua, 'Accept': 'application/json' } });
      if (!r.ok) return null;
      return await r.json();
    } catch { return null; }
  };
  const normName = (s: string) => (s || '').toLowerCase().replace(/\([^)]*\)/g, '').replace(/[^a-z0-9 ]+/g, '').replace(/\s+/g, ' ').trim();
  try {
    // 1) Resolve the English Wikipedia page + its Wikidata item.
    // Two searches (both free): the plain name AND an explicit "<name> character"
    // query, so a title character like "John Wick" — whose plain page is the FILM —
    // still resolves to the character page when one exists.
    const [sJson, cJson] = await Promise.all([
      jget(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(name)}&srlimit=5&format=json&origin=*&redirects=1`),
      jget(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(`${name} fictional character`)}&srlimit=5&format=json&origin=*&redirects=1`),
    ]);
    const plainHits: Array<{ title: string; snippet?: string }> = sJson?.query?.search || [];
    const charHits: Array<{ title: string; snippet?: string }> = cJson?.query?.search || [];
    const tokens = normName(name).split(/\s+/).filter(t => t.length > 2);
    // A duo or performer may live under a stage-name page whose title shares no
    // tokens with the entered names (Laurent and Larry Bourgeois → Les Twins).
    // Wikipedia's own result snippet still contains the full legal names, making
    // it a free, strong alias signal without relaxing matching to unrelated pages.
    // But a CAST mention ("portrayed by Keanu Reeves") must never count: that is
    // how real actors were being replaced by the characters they play.
    const CAST_MENTION_RE = /\b(?:portrayed|played|voiced|starring|stars|acted)\s+by\b[^.;]*/gi;
    const plainMatch = (h: { title: string; snippet?: string }) => {
      const snippet = String(h.snippet || '').replace(/<[^>]+>/g, ' ').replace(CAST_MENTION_RE, ' ');
      const searchable = normName(`${h.title} ${snippet}`);
      return tokens.length > 0 && tokens.every(t => searchable.includes(t));
    };
    // The character page must BE the subject, not merely mention it.
    const isSubjectTitle = (title: string) => {
      const a = normName(title), b = normName(name);
      return a === b || a.startsWith(`${b} `) || a.startsWith(b);
    };
    const matches = plainHits.filter(plainMatch);
    const charMatches = charHits.filter(h => isSubjectTitle(h.title));
    // Prefer an explicit character page (only when it is the subject itself),
    // then an exact-name page, then any match.
    const chosen = charMatches.find(h => /\((?:[^)]*\b)?character[^)]*\)/i.test(h.title))
      || matches.find(h => normName(h.title) === normName(name))
      || charMatches[0]
      || matches[0]
      || null;
    if (!chosen) {
      console.log(`Subject class: no matching Wikipedia page for "${name}"`);
      return out;
    }
    const chosenFromCharSearch = charMatches.some(h => h.title === chosen.title);
    console.log(`Subject class: chose page "${chosen.title}" for "${name}" via ${chosenFromCharSearch ? 'character search' : 'plain-name search'}`);
    out.hasRecord = true;
    out.wikiTitle = chosen.title;
    if (normName(chosen.title) !== normName(name)) out.aliases = [chosen.title];
    if (isSubjectTitle(chosen.title) && /\((?:[^)]*\b)?character[^)]*\)/i.test(chosen.title)) {
      out.isFictional = true;
      out.confidence = Math.max(out.confidence, 0.9);
    }


    const [summary, props] = await Promise.all([
      jget(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(chosen.title.replace(/\s+/g, '_'))}`),
      jget(`https://en.wikipedia.org/w/api.php?action=query&prop=pageprops&titles=${encodeURIComponent(chosen.title)}&format=json&origin=*`),
    ]);
    const desc: string = String(summary?.description || '');
    const extract: string = String(summary?.extract || '');
    out.description = desc || extract.slice(0, 200);
    const publicName = extract.slice(0, 500).match(/\b(?:professionally\s+)?known\s+as\s+(?:the\s+)?["“']?([A-Z][A-Za-z0-9&'’.-]*(?:\s+[A-Z][A-Za-z0-9&'’.-]*){0,4})["”']?/);
    if (publicName?.[1]) {
      const alias = publicName[1].trim();
      if (alias && normName(alias) !== normName(name) && !(out.aliases || []).some(v => normName(v) === normName(alias))) {
        out.aliases = [...(out.aliases || []), alias];
      }
    }

    // 2) Text signals (short description + lead sentence).
    const lead = `${desc}. ${extract.slice(0, 400)}`;
    if (FICTIONAL_TEXT_RE.test(lead)) {
      out.isFictional = true;
      out.confidence = Math.max(out.confidence, FICTIONAL_TEXT_RE.test(desc) ? 0.95 : 0.8);
    }
    const mediumMatch = lead.match(MEDIUM_RE);
    if (mediumMatch) out.medium = mediumMatch[1].toLowerCase();
    // Franchise / work title: quoted or italicised title in the lead sentence.
    const workMatch = extract.slice(0, 400).match(/(?:series|film|movie|novel|game|show|sitcom|franchise)\s+(?:called\s+)?["“']([^"”']{2,60})["”']/i)
      || extract.slice(0, 400).match(/["“']([^"”']{2,60})["”']\s*(?:series|film|movie|novel|game|show)/i);
    if (workMatch) out.franchise = workMatch[1].trim();
    // "portrayed by Canadian actor Keanu Reeves" — the name comes AFTER filler
    // words (nationality, job title), so skip those before capturing it, and only
    // keep a value that actually looks like a person's name.
    const FILLER = "(?:(?:the|a|an|by|american|british|canadian|australian|irish|scottish|english|french|german|italian|indian|japanese|korean|chinese|mexican|spanish|swedish|danish|norwegian|dutch|russian|actor|actress|comedian|singer|voice|artist|star|performer|model|presenter)\\s+)*";
    const playedBy = lead.match(new RegExp(`\\b(?:portrayed|played|voiced)\\s+by\\s+${FILLER}([A-Z][\\w.'-]+(?:\\s+[A-Z][\\w.'-]+){1,3})`));
    if (playedBy && isPlausiblePersonName(playedBy[1].trim())) out.portrayedBy = playedBy[1].trim();
    const createdBy = lead.match(/\bcreated\s+by\s+([A-Z][\w.'-]+(?:\s+[A-Z][\w.'-]+){0,3})/);
    if (createdBy) out.creator = createdBy[1].trim();

    // 3) Wikidata claims — the authoritative signal.
    const qid: string | undefined = props?.query?.pages
      ? (Object.values(props.query.pages)[0] as any)?.pageprops?.wikibase_item
      : undefined;
    if (qid) {
      out.subjectQid = qid;
      const wd = await jget(`https://www.wikidata.org/wiki/Special:EntityData/${qid}.json`);
      const claims = wd?.entities?.[qid]?.claims || {};
      const idsOf = (pid: string): string[] => (claims[pid] || [])
        .map((c: any) => c?.mainsnak?.datavalue?.value?.id)
        .filter(Boolean);
      const p31 = idsOf('P31');
      if (p31.some(id => FICTIONAL_QIDS.has(id))) {
        out.isFictional = true;
        out.confidence = 1;
      }
      // The resolved page is a WORK (film, series, novel, game) whose title is the
      // subject's name — e.g. "John Wick". A person query that lands on a work of
      // fiction means the subject is that work's title character, not a real person.
      if (!out.isFictional && p31.some(id => WORK_QIDS.has(id)) && normName(chosen.title) === normName(name)) {
        out.isFictional = true;
        out.confidence = Math.max(out.confidence, 0.85);
        out.franchise = out.franchise || chosen.title;
        out.franchiseQid = out.franchiseQid || qid;
        if (!out.medium) {
          const m = `${out.description || ''} ${extract.slice(0, 200)}`.match(MEDIUM_RE);
          out.medium = m ? m[1].toLowerCase() : 'film';
        }
        console.log(`Subject class: "${name}" resolved to the work "${chosen.title}" → treating as its title character`);
      }
      // Real human (P31 = Q5) is the strongest evidence there is — it always wins.
      if (p31.includes('Q5')) {
        if (out.isFictional) console.log(`Subject class: "${name}" page "${chosen.title}" is a real human (Q5) — clearing fiction flag`);
        out.isFictional = false;
        out.confidence = 0;
        if (out.aliases && out.aliases.some(a => normName(a) === normName(chosen.title))) {
          out.aliases = out.aliases.filter(a => normName(a) !== normName(chosen.title));
          if (out.aliases.length === 0) out.aliases = undefined;
        }
      }

      // present in work (P1441) / from narrative universe (P1080) — franchise name.
      {
        const workQid = idsOf('P1441')[0] || idsOf('P1080')[0];
        if (workQid) {
          if (!out.franchiseQid) out.franchiseQid = workQid;
          if (!out.franchise) {
            const wJson = await jget(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${workQid}&props=labels|claims&languages=en&format=json&origin=*`);
            const ent = wJson?.entities?.[workQid];
            const label = ent?.labels?.en?.value;
            if (label) out.franchise = label;
          }
        }
      }
      // performer (P175) / creator (P170) labels.
      const labelFor = async (pid: string): Promise<string | undefined> => {
        const id = idsOf(pid)[0];
        if (!id) return undefined;
        const j = await jget(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${id}&props=labels&languages=en&format=json&origin=*`);
        return j?.entities?.[id]?.labels?.en?.value;
      };
      const labelsFor = async (pid: string, max = 3): Promise<string[]> => {
        const ids = idsOf(pid).slice(0, max);
        if (ids.length === 0) return [];
        const j = await jget(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${ids.join('|')}&props=labels&languages=en&format=json&origin=*`);
        return ids.map(id => j?.entities?.[id]?.labels?.en?.value).filter(Boolean) as string[];
      };
      if (out.isFictional) {
        // Structured performer record wins over the lead-sentence guess.
        const p175 = await labelFor('P175');
        if (isPlausiblePersonName(p175)) {
          out.portrayedBy = p175;
          out.portrayedByQid = idsOf('P175')[0];
        }
        // Never publish a "Played By" row that is not a person name.
        if (!isPlausiblePersonName(out.portrayedBy)) {
          if (out.portrayedBy) console.log(`Subject class: dropping implausible portrayedBy "${out.portrayedBy}"`);
          out.portrayedBy = undefined;
          out.portrayedByQid = undefined;
        }
        if (!out.creator) out.creator = await labelFor('P170');
        // Occupation inside the story (P106 on a fictional character).
        const occ = await labelsFor('P106', 3);
        if (occ.length) out.occupationInStory = occ.join(', ');
        // First appearance (P4584) → work label, enriched with its release year.
        const faId = idsOf('P4584')[0];
        if (faId) {
          const j = await jget(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${faId}&props=labels|claims&languages=en&format=json&origin=*`);
          const ent = j?.entities?.[faId];
          const label = ent?.labels?.en?.value;
          const t = ent?.claims?.P577?.[0]?.mainsnak?.datavalue?.value?.time as string | undefined;
          const yr = t ? (t.match(/(\d{4})/)?.[1] || '') : '';
          if (label) out.firstAppearance = yr ? `${label} (${yr})` : label;
        }
        // Fallback: publication/release year of the work this page describes.
        if (!out.firstAppearance) {
          const t = claims?.P577?.[0]?.mainsnak?.datavalue?.value?.time as string | undefined;
          const yr = t ? (t.match(/(\d{4})/)?.[1] || '') : (extract.slice(0, 400).match(/\b(19\d{2}|20\d{2})\b/)?.[1] || '');
          if (yr) out.firstAppearance = out.franchise ? `${out.franchise} (${yr})` : yr;
        }
      }
    }

    if (out.isFictional && !out.occupationInStory) {
      const occM = extract.slice(0, 400).match(/\b(?:is|was)\s+(?:a|an)\s+(?:former\s+)?((?:[a-z]+\s+){0,2}(?:hitman|assassin|detective|lawyer|doctor|teacher|student|soldier|spy|thief|pirate|wizard|witch|scientist|chef|police officer|bounty hunter|mercenary|boxer|singer|journalist|nurse|engineer|king|queen|prince|princess))\b/i);
      if (occM) out.occupationInStory = occM[1].replace(/\s+/g, ' ').trim();
    }
    console.log(`Subject class: "${name}" → fictional=${out.isFictional} conf=${out.confidence} medium=${out.medium || '—'} franchise=${out.franchise || '—'} portrayedBy=${out.portrayedBy || '—'} first=${out.firstAppearance || '—'} occ=${out.occupationInStory || '—'} desc="${(out.description || '').slice(0, 90)}"`);
    return out;
  } catch (e) {
    console.log('Subject class: failed:', e instanceof Error ? e.message : e);
    return out;
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Profile links for a FICTIONAL subject.
// A character has no social accounts of its own, so searching the character
// name returns random strangers' handles. Instead we read the official handles
// straight off Wikidata (free, no Searlo credits):
//   * live-action character  → the performer's own accounts (P175 entity)
//   * cartoon/animation/game → the show / franchise official accounts
// Properties: P2003 Instagram, P2002 X/Twitter, P2013 Facebook,
// P2397 YouTube channel id, P7085 TikTok, P856 official website.
export type FictionalProfiles = {
  instagram?: string; facebook?: string; twitter?: string; youtube?: string; tiktok?: string;
  website?: string;
  ownerName?: string;
  ownerKind?: 'actor' | 'show';
};

async function wikidataSocials(qid: string): Promise<FictionalProfiles> {
  const out: FictionalProfiles = {};
  if (!qid) return out;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(
      `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qid}&props=claims&format=json&origin=*`,
      { signal: ctrl.signal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CineNetWorthBot/1.0)', 'Accept': 'application/json' } },
    );
    if (!r.ok) return out;
    const j = await r.json();
    const claims = j?.entities?.[qid]?.claims || {};
    const strOf = (pid: string): string | undefined => {
      const v = claims[pid]?.[0]?.mainsnak?.datavalue?.value;
      return typeof v === 'string' && v.trim() ? v.trim() : undefined;
    };
    const ig = strOf('P2003'); if (ig) out.instagram = `https://www.instagram.com/${ig.replace(/^@/, '')}/`;
    const tw = strOf('P2002'); if (tw) out.twitter = `https://x.com/${tw.replace(/^@/, '')}`;
    const fb = strOf('P2013'); if (fb) out.facebook = `https://www.facebook.com/${fb.replace(/^\/+/, '')}`;
    const yt = strOf('P2397'); if (yt) out.youtube = `https://www.youtube.com/channel/${yt}`;
    const tt = strOf('P7085'); if (tt) out.tiktok = `https://www.tiktok.com/@${tt.replace(/^@/, '')}`;
    const web = strOf('P856');
    if (web && /^https?:\/\//i.test(web)) out.website = web;
  } catch { /* free lookup, never fatal */ } finally {
    clearTimeout(timer);
  }
  return out;
}

function countProfiles(p: FictionalProfiles): number {
  return (['instagram', 'facebook', 'twitter', 'youtube', 'tiktok'] as const).filter(k => !!p[k]).length;
}

// Resolve a Wikidata QID for a plain name (free search API) — used when the
// character record had no structured performer/work link.
async function wikidataQidForName(name: string): Promise<string | undefined> {
  const q = (name || '').trim();
  if (!q) return undefined;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(
      `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(q)}&language=en&limit=1&format=json&origin=*`,
      { signal: ctrl.signal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CineNetWorthBot/1.0)', 'Accept': 'application/json' } },
    );
    if (!r.ok) return undefined;
    const j = await r.json();
    return j?.search?.[0]?.id || undefined;
  } catch { return undefined; } finally { clearTimeout(timer); }
}

// Handle-plausibility guard: the account handle must share a token with the
// owner's name (actor or show), otherwise it is somebody else's account.
function handleMatchesOwner(url: string, ownerName: string): boolean {
  const owner = (ownerName || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(t => t.length >= 3);
  if (owner.length === 0) return false;
  let handle = '';
  try {
    const u = new URL(url);
    handle = decodeURIComponent(u.pathname).toLowerCase().replace(/^\/+|\/+$/g, '');
  } catch { return false; }
  handle = handle.replace(/^(?:@|channel\/|c\/|user\/)/, '').replace(/[^a-z0-9]+/g, '');
  if (!handle) return false;
  const joined = owner.join('');
  if (handle.includes(joined)) return true;
  // Surname (or any long token) present in the handle is enough for actors;
  // for shows, any single significant word counts ("southpark" ← South Park).
  return owner.some(t => t.length >= 4 && handle.includes(t));
}

// Stricter variant for real people: a single shared surname is not enough
// ("stephencurry30" is not DC Curry). Require the handle to carry at least two
// of the subject's name tokens (or the full name joined), so lookalike accounts
// belonging to somebody else are discarded.
function handleMatchesRealName(url: string, personName: string): boolean {
  const stop = new Set(['and', 'the', 'of', 'jr', 'sr', 'ii', 'iii']);
  const tokens = (personName || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/)
    .filter(t => t.length >= 2 && !stop.has(t));
  if (tokens.length === 0) return false;
  let handle = '';
  try {
    handle = decodeURIComponent(new URL(url).pathname).toLowerCase();
  } catch { return false; }
  handle = handle.replace(/^\/+|\/+$/g, '').replace(/^(?:@|channel\/|c\/|user\/)/, '').replace(/[^a-z0-9]+/g, '');
  if (!handle) return false;
  if (handle.includes(tokens.join(''))) return true;
  if (tokens.length === 1) return tokens[0].length >= 5 && handle.includes(tokens[0]);
  const present = tokens.filter(t => handle.includes(t));
  return present.length >= 2;
}

// ---- FREE multi-engine social profile scrape (0 search credits) ----
// Google alone frequently answers a bot request with a consent/429 page, which is
// why Profiles boxes came out empty for lesser-known people. Bing + DuckDuckGo +
// Yahoo in parallel means one blocked engine no longer empties the box.
type SocialKey = 'instagram' | 'facebook' | 'twitter' | 'youtube' | 'tiktok';

const SOCIAL_MATCHERS: Array<{
  key: SocialKey; regex: RegExp; reserved: Set<string>; canonical: (h: string) => string;
}> = [
  { key: 'instagram', regex: /^https?:\/\/(?:www\.)?instagram\.com\/([A-Za-z0-9_.]{2,30})\/?(?:[?#].*)?$/i,
    reserved: new Set(['explore','reel','reels','p','tv','stories','about','accounts','directory','privacy','terms','legal','i','session','developer','web','direct']),
    canonical: (h) => `https://instagram.com/${h.replace(/^@/, '')}` },
  { key: 'facebook', regex: /^https?:\/\/(?:www\.|m\.|web\.)?facebook\.com\/([A-Za-z0-9.]{2,50})\/?(?:[?#].*)?$/i,
    reserved: new Set(['sharer','sharer.php','login','login.php','help','help.php','privacy','policies','policy.php','recover','events','groups','marketplace','gaming','watch','watch.php','pages','public','business','ads','dialog','plugins','legal','about','settings','home','search','profile.php','people','story.php','permalink.php','photo.php','media','hashtag']),
    canonical: (h) => `https://facebook.com/${h}` },
  { key: 'twitter', regex: /^https?:\/\/(?:www\.|mobile\.)?(?:twitter|x)\.com\/([A-Za-z0-9_]{2,20})\/?(?:[?#].*)?$/i,
    reserved: new Set(['share','intent','home','about','help','privacy','tos','login','signup','i','search','hashtag','explore','notifications','messages','settings','compose']),
    canonical: (h) => `https://x.com/${h.replace(/^@/, '')}` },
  { key: 'youtube', regex: /^https?:\/\/(?:www\.|m\.)?youtube\.com\/(@[A-Za-z0-9_.-]{2,40}|c\/[A-Za-z0-9_.-]{2,40}|channel\/[A-Za-z0-9_-]{2,40}|user\/[A-Za-z0-9_.-]{2,40})\/?(?:[?#].*)?$/i,
    reserved: new Set(['watch','results','shorts','playlist','feed','about','channels','gaming','music','movies','tv','live','trending','premium','embed']),
    canonical: (h) => `https://youtube.com/${h}` },
  { key: 'tiktok', regex: /^https?:\/\/(?:www\.)?tiktok\.com\/(@[A-Za-z0-9_.]{2,30})\/?(?:[?#].*)?$/i,
    reserved: new Set(['discover','foryou','for_you','tag','trending','live','about','login','signup']),
    canonical: (h) => `https://tiktok.com/${h}` },
];

// Same as pickSocialsFromLinks, but returns every candidate in result order so a
// caller can rank them (name match, cross-engine agreement, then position).
function pickAllSocialsFromLinks(links: string[]): Array<{ key: SocialKey; url: string; rank: number }> {
  const out: Array<{ key: SocialKey; url: string; rank: number }> = [];
  const seen = new Set<string>();
  let rank = 0;
  for (const raw of links) {
    if (typeof raw !== 'string') continue;
    let url = raw;
    const redir = url.match(/[?&](?:q|url|uddg|u3|rurl)=([^&]+)/i);
    if (redir) { try { const d = decodeURIComponent(redir[1]); if (/^https?:\/\//i.test(d)) url = d; } catch { /* ignore */ } }
    const clean = url.split('#')[0].split('?')[0];
    for (const m of SOCIAL_MATCHERS) {
      const mm = clean.match(m.regex) || url.match(m.regex);
      if (!mm) continue;
      const first = mm[1].replace(/^@/, '').split('/')[0].toLowerCase();
      if (m.reserved.has(first) || first.length < 2) continue;
      const canon = m.canonical(mm[1]);
      const id = `${m.key}|${canon}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ key: m.key, url: canon, rank: rank++ });
    }
  }
  return out;
}

function pickSocialsFromLinks(links: string[]): Partial<Record<SocialKey, string>> {
  const out: Partial<Record<SocialKey, string>> = {};
  for (const raw of links) {
    if (typeof raw !== 'string') continue;
    let url = raw;
    // Unwrap engine redirectors (Bing /ck/a?...&u=, DDG /l/?uddg=, Google /url?q=)
    const redir = url.match(/[?&](?:q|url|uddg|u3|rurl)=([^&]+)/i);
    if (redir) { try { const d = decodeURIComponent(redir[1]); if (/^https?:\/\//i.test(d)) url = d; } catch { /* ignore */ } }
    const clean = url.split('#')[0].split('?')[0];
    for (const m of SOCIAL_MATCHERS) {
      if (out[m.key]) continue;
      const mm = clean.match(m.regex) || url.match(m.regex);
      if (!mm) continue;
      const first = mm[1].replace(/^@/, '').split('/')[0].toLowerCase();
      if (m.reserved.has(first) || first.length < 2) continue;
      out[m.key] = m.canonical(mm[1]);
    }
  }
  return out;
}

export type FreeSocialHit = { key: SocialKey; url: string; engines: number };

async function freeSocialScrape(name: string): Promise<FreeSocialHit[]> {
  const clean = (name || '').trim();
  if (!clean) return [];
  const q = `${clean} instagram facebook twitter tiktok youtube official profile`;
  const urls = [
    `https://search.brave.com/search?q=${encodeURIComponent(q)}`,
    `https://search.yahoo.com/search?p=${encodeURIComponent(q)}`,
    `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`,
    `https://www.bing.com/search?q=${encodeURIComponent(q)}&setlang=en-US&cc=US&count=30`,
  ];
  // key|url -> number of engines that returned it (consensus across engines is a
  // second, independent signal that the account really belongs to the subject).
  const votes = new Map<string, { key: SocialKey; url: string; engines: Set<string>; rank: number }>();
  await Promise.all(urls.map(async (u) => {
    const host = new URL(u).host;
    let html = '';
    for (let attempt = 0; attempt < 2 && !html; attempt++) {
      if (attempt) await new Promise(res => setTimeout(res, 700));
      try {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 12000);
        const r = await fetch(u, {
          signal: ctl.signal,
          redirect: 'follow',
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml',
            'Accept-Language': 'en-US,en;q=0.9',
          },
        });
        clearTimeout(timer);
        if (!r.ok) { console.log(`Free socials: ${host} HTTP ${r.status} (attempt ${attempt + 1})`); await r.body?.cancel(); continue; }
        html = await r.text();
      } catch (e) {
        console.log(`Free socials: ${host} failed (attempt ${attempt + 1}): ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    if (!html) return;
    try {
      html = html.replace(/&amp;/g, '&').replace(/&#x2F;/gi, '/').replace(/&#47;/g, '/').replace(/&quot;/g, '"');
      const found: string[] = html.match(/https?:\/\/(?:[A-Za-z0-9-]+\.)*(?:instagram|facebook|twitter|x|youtube|tiktok)\.com\/[^\s"'<>\\)]{2,120}/gi) || [];
      // Redirector wrappers: DuckDuckGo (uddg=), Bing (u=), Yahoo (/RU=<enc>/RK=)
      const wrapped = html.match(/(?:uddg|u3|[?&]u)=(?:https?%3A%2F%2F)[^\s"'<>&]{10,400}/gi) || [];
      for (const w of wrapped) {
        try {
          const d = decodeURIComponent(w.split('=').slice(1).join('='));
          if (/^https?:\/\//i.test(d)) found.push(d);
        } catch { /* ignore */ }
      }
      const ru = html.match(/RU=([^/]{10,400})\//g) || [];
      for (const w of ru) {
        try {
          const d = decodeURIComponent(w.slice(3, -1));
          if (/^https?:\/\//i.test(d)) found.push(d);
        } catch { /* ignore */ }
      }
      const picked = pickAllSocialsFromLinks(found);
      for (const p of picked) {
        const id = `${p.key}|${p.url}`;
        const rec = votes.get(id) || { key: p.key, url: p.url, engines: new Set<string>(), rank: p.rank };
        rec.engines.add(host);
        rec.rank = Math.min(rec.rank, p.rank);
        votes.set(id, rec);
      }
      console.log(`Free socials: ${host} → ${found.length} candidate links, ${picked.length} profiles`);
    } catch { /* free source, a miss is fine */ }
  }));
  const hits: FreeSocialHit[] = [...votes.values()]
    .sort((a, b) => (b.engines.size - a.engines.size) || (a.rank - b.rank))
    .map(v => ({ key: v.key, url: v.url, engines: v.engines.size }));
  console.log(`Free socials for "${clean}": ${hits.length} candidates — ${hits.map(h => `${h.key}=${h.url}(x${h.engines})`).join(' | ') || 'none'} — 0 credits`);
  return hits;
}


// Free IMDb name-page URL (IMDb's own suggestion endpoint — no credits).
async function imdbNameUrl(name: string): Promise<string> {
  const clean = (name || '').trim();
  if (!clean) return '';
  try {
    const slug = clean.toLowerCase().replace(/[^a-z0-9 ]+/g, '').trim().replace(/\s+/g, '_');
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 7000);
    const r = await fetch(`https://v3.sg.media-imdb.com/suggestion/x/${encodeURIComponent(slug)}.json?includeVideos=0`, {
      signal: ctl.signal,
      headers: { 'Accept': 'application/json', 'User-Agent': 'Mozilla/5.0 (compatible; CineNetWorthBot/1.0)' },
    });
    clearTimeout(timer);
    if (!r.ok) return '';
    const j: any = await r.json();
    const list = Array.isArray(j?.d) ? j.d : [];
    const norm = (s: string) => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    const hit = list.find((d: any) => typeof d?.id === 'string' && /^nm\d+$/.test(d.id) && norm(d?.l || '') === norm(clean))
      || list.find((d: any) => typeof d?.id === 'string' && /^nm\d+$/.test(d.id));
    return hit ? `https://www.imdb.com/name/${hit.id}/` : '';
  } catch { return ''; }
}

async function imdbNameUrlForNames(names: string[]): Promise<string> {
  const unique = [...new Set(names.map(v => (v || '').trim()).filter(Boolean))].slice(0, 3);
  for (const name of unique) {
    const url = await imdbNameUrl(name);
    if (url) return url;
  }
  return '';
}



// Full free-first resolution of the Profiles box for a fictional subject.
async function fictionalProfileLinks(c: SubjectClass): Promise<FictionalProfiles> {
  const actor = (c.portrayedBy || '').trim();
  const show = (c.franchise || '').trim();

  // 1) Live-action → performer's official accounts.
  if (actor) {
    const qid = c.portrayedByQid || await wikidataQidForName(actor);
    if (qid) {
      const p = await wikidataSocials(qid);
      if (countProfiles(p) > 0) {
        console.log(`Fictional profiles: using actor "${actor}" (${qid}) — ${countProfiles(p)} accounts from Wikidata`);
        return { ...p, ownerName: actor, ownerKind: 'actor' };
      }
    }
  }

  // 2) Cartoon / no actor accounts → the show/franchise official accounts.
  if (show) {
    const qid = c.franchiseQid || await wikidataQidForName(show);
    if (qid) {
      const p = await wikidataSocials(qid);
      if (countProfiles(p) > 0 || p.website) {
        console.log(`Fictional profiles: using show "${show}" (${qid}) — ${countProfiles(p)} accounts${p.website ? ' + official site' : ''} from Wikidata`);
        return { ...p, ownerName: show, ownerKind: 'show' };
      }
    }
  }

  console.log(`Fictional profiles: no free Wikidata accounts for actor="${actor || '—'}" show="${show || '—'}"`);
  return { ownerName: actor || show || undefined, ownerKind: actor ? 'actor' : 'show' };
}



// Instruction block prepended to every writer prompt for a fictional subject.
function buildFictionalRule(name: string, c: SubjectClass): string {
  const where = c.franchise
    ? `the ${c.medium || 'series'} "${c.franchise}"`
    : (c.medium ? `a ${c.medium}` : 'a work of fiction');
  const actor = c.portrayedBy ? ` The character is portrayed by ${c.portrayedBy}.` : '';
  const creator = c.creator ? ` The character was created by ${c.creator}.` : '';
  return `

---
IMPORTANT — THIS SUBJECT IS A FICTIONAL CHARACTER, NOT A REAL PERSON.
${name} is a fictional character in ${where}.${actor}${creator}
• NEVER state or imply that ${name} has a real net worth, salary, income, house, car, investments, endorsements or bank balance.
• Do NOT invent in-universe money figures, brand deals, assets or business ventures.
• Do NOT write a date of birth, family members, education or address as if they were real-world facts; only mention story details that appear in the research sources.
• Write about the character instead: their role in the story, personality, arc, popularity and cultural impact.${c.portrayedBy ? ` Then cover the real actor ${c.portrayedBy} — their real career, notable roles and publicly reported earnings/net worth, clearly labelled as the actor's, not the character's.` : ''}
• If a fact is not in the research sources, omit it. Never guess.
---`;
}









function jokeTextLooksValid(s: string): boolean {
  const t = s.trim();
  if (t.length < 12 || t.length > 600) return false;
  // require at least one space and some letters
  if (!/\s/.test(t)) return false;
  if (!/[a-zA-Z]/.test(t)) return false;
  // reject obvious noise
  if (/^(http|www\.)/i.test(t)) return false;
  if (/cookie|subscribe|privacy policy|advertisement|read more|click here|sign up/i.test(t)) return false;
  return true;
}

function splitSetupPunchline(text: string): { setup: string; punchline?: string } {
  const t = text.trim().replace(/\s+/g, ' ');
  // Q: ... A: ...
  const qa = t.match(/^Q:?\s*(.+?)\s*A:?\s*(.+)$/i);
  if (qa) return { setup: qa[1].trim(), punchline: qa[2].trim() };
  // Question? Answer
  const qm = t.match(/^(.+\?)\s+(.+)$/);
  if (qm && qm[1].length < 240 && qm[2].length < 360) return { setup: qm[1].trim(), punchline: qm[2].trim() };
  return { setup: t };
}

async function fetchRedditJokes(topic: string): Promise<RawJoke[]> {
  // old.reddit.com is friendlier to non-OAuth scraping than www.reddit.com
  const headers = {
    'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
    'Accept': 'application/json,text/plain,*/*',
    'Accept-Language': 'en-US,en;q=0.9',
  };
  const slug = topic.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const q = encodeURIComponent(topic);
  const urls = [
    `https://old.reddit.com/r/Jokes/search.json?q=${q}&restrict_sr=1&sort=top&limit=100`,
    `https://old.reddit.com/r/cleanjokes/search.json?q=${q}&restrict_sr=1&sort=top&limit=100`,
    `https://old.reddit.com/r/dadjokes/search.json?q=${q}&restrict_sr=1&sort=top&limit=100`,
    `https://old.reddit.com/r/${slug}jokes/top.json?limit=100&t=all`,
    `https://old.reddit.com/r/Jokes/top.json?t=year&limit=100`,
    `https://old.reddit.com/r/dadjokes/hot.json?limit=100`,
  ];
  const results = await Promise.all(urls.map(u => timedFetchJSON(u, 8000, headers, 'Reddit')));
  const out: RawJoke[] = [];
  let urlIdx = 0;
  for (const j of results) {
    const url = urls[urlIdx++];
    const children = j?.data?.children;
    if (!Array.isArray(children)) {
      console.log(`Reddit: no children for ${url} (j=${j ? Object.keys(j).join(',') : 'null'})`);
      continue;
    }
    let added = 0;
    for (const c of children) {
      const d = c?.data;
      if (!d || d.over_18) continue;
      const setup = String(d.title || '').trim();
      const punchline = String(d.selftext || '').trim();
      if (!setup) continue;
      if (punchline && punchline.length < 500 && jokeTextLooksValid(setup + ' ' + punchline)) {
        out.push({ setup, punchline, src: 'reddit' });
        added++;
      } else if (jokeTextLooksValid(setup)) {
        const sp = splitSetupPunchline(setup);
        out.push({ ...sp, src: 'reddit' });
        added++;
      }
    }
    console.log(`Reddit: +${added} from ${url}`);
  }
  console.log(`Reddit harvest: ${out.length} candidates for "${topic}"`);
  return out;
}

function extractJokesFromHtml(html: string): RawJoke[] {
  // Strip scripts/styles
  let h = html.replace(/<script[\s\S]*?<\/script>/gi, ' ')
              .replace(/<style[\s\S]*?<\/style>/gi, ' ')
              .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ');
  const out: RawJoke[] = [];
  // Pull content from <li>, <p>, <blockquote>
  const blockRe = /<(li|p|blockquote)[^>]*>([\s\S]*?)<\/\1>/gi;
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(h)) !== null) {
    let t = m[2].replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ');
    t = t.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    t = t.replace(/\s+/g, ' ').trim();
    // strip leading numbering "12. " or "12) "
    t = t.replace(/^\d{1,3}[.)]\s+/, '');
    if (jokeTextLooksValid(t)) {
      const sp = splitSetupPunchline(t);
      out.push({ ...sp, src: 'web' });
    }
    if (out.length > 80) break;
  }
  return out;
}

async function fetchSearloJokes(topic: string): Promise<RawJoke[]> {
  const SEARLO_API_KEY = Deno.env.get('SEARLO_API_KEY');
  if (!SEARLO_API_KEY) {
    console.log('Searlo: SEARLO_API_KEY missing, skipping web harvest');
    return [];
  }
  const queries = [
    `best ${topic}`,
    `funny ${topic}`,
    `${topic} one liners`,
    `${topic} short`,
    `top ${topic} reddit`,
  ];
  const headers = { 'x-api-key': SEARLO_API_KEY, 'Accept': 'application/json' };
  // Run sequentially with a 1.2s gap. Single attempt per query — repeated 429s
  // mean the Searlo key is rate-limited and retrying just burns the time budget.
  const allUrls: string[] = [];
  for (const q of queries) {
    const url = `https://api.searlo.tech/api/v1/search/web?q=${encodeURIComponent(q)}&limit=10&gl=us&safe=off`;
    bumpSearloApiCall();
    const j = await timedFetchJSON(url, 8000, headers, 'Searlo');
    if (!j) { await new Promise(r => setTimeout(r, 1200)); continue; }
    const items = pickSearloItemsModule(j);
    if (items.length === 0) {
      const keys = j && typeof j === 'object' ? Object.keys(j).join(',') : typeof j;
      const preview = JSON.stringify(j).slice(0, 200);
      console.log(`Searlo: items=0 for query="${q}" topKeys=[${keys}] preview=${preview}`);
    } else {
      console.log(`Searlo: items=${items.length} for query="${q}"`);
    }
    for (const it of items) {
      if (it.link && /^https?:\/\//.test(it.link)) allUrls.push(it.link);
    }
    await new Promise(r => setTimeout(r, 1200));
  }
  const urls = Array.from(new Set(allUrls)).slice(0, 20);
  console.log(`Searlo: ${urls.length} unique URLs to scrape for "${topic}"`);
  const pages = await Promise.all(urls.map(u => timedFetchText(u, 6000, {
    'User-Agent': 'Mozilla/5.0 (compatible; thejokefactory/1.0)',
    'Accept': 'text/html,application/xhtml+xml',
  }, 'Searlo-page')));
  const out: RawJoke[] = [];
  for (const html of pages) {
    if (!html) continue;
    out.push(...extractJokesFromHtml(html));
  }
  console.log(`Searlo harvest: ${out.length} candidates for "${topic}"`);
  return out;
}

function preDedupeJokes(raw: RawJoke[]): RawJoke[] {
  const seen = new Set<string>();
  const out: RawJoke[] = [];
  for (const j of raw) {
    const key = (j.setup + '|' + (j.punchline || '')).toLowerCase().replace(/[^a-z0-9 ]+/g, '').replace(/\s+/g, ' ').trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(j);
  }
  return out;
}

async function dedupeJokesWithAI(raw: RawJoke[], topic: string): Promise<JokeItem[]> {
  const LOVABLE_API_KEY = Deno.env.get('LOVABLE_API_KEY');
  if (!LOVABLE_API_KEY) {
    console.log('LOVABLE_API_KEY missing, returning pre-deduped jokes as-is');
    return raw.map(r => ({ setup: r.setup, punchline: r.punchline }));
  }

  // Chunk if too large (~30k char budget per call)
  const CHUNK_BUDGET = 28000;
  const chunks: RawJoke[][] = [];
  let cur: RawJoke[] = [];
  let curSize = 0;
  for (const r of raw) {
    const sz = r.setup.length + (r.punchline?.length || 0) + 20;
    if (curSize + sz > CHUNK_BUDGET && cur.length) {
      chunks.push(cur); cur = []; curSize = 0;
    }
    cur.push(r); curSize += sz;
  }
  if (cur.length) chunks.push(cur);
  console.log(`AI dedupe: ${raw.length} raw jokes in ${chunks.length} chunk(s)`);

  const callAI = async (jokes: RawJoke[], pass: string): Promise<JokeItem[]> => {
    const list = jokes.map((j, i) => `${i + 1}. ${j.setup}${j.punchline ? ' || ' + j.punchline : ''}`).join('\n');
    const sys = `You are a joke editor. You receive raw scraped joke candidates and return a clean, deduplicated JSON array. Rules:
- Remove EXACT and SEMANTIC duplicates (same joke, different wording).
- Drop broken fragments, ads, navigation text, URLs, usernames, off-topic items.
- Drop NSFW, racist, or genuinely offensive jokes. Keep light/edgy humor.
- For each remaining joke output {"setup":"...","punchline":"..."}. If a joke is a one-liner, split it into a short teaser setup and the rest as the punchline. BOTH fields required.
- Keep ALL quality jokes about the topic — do NOT cap the count.
- Order best/funniest first.
- Output ONLY a JSON array. No prose, no markdown, no code fences.`;
    const usr = `Topic: ${topic}\nPass: ${pass}\n\nCandidates (one per line, "setup || punchline"):\n${list}\n\nReturn the cleaned JSON array now.`;
    const r = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'google/gemini-2.5-flash',
        messages: [{ role: 'system', content: sys }, { role: 'user', content: usr }],
        temperature: 0.3,
        response_format: { type: 'json_object' },
      }),
    });
    if (!r.ok) {
      console.log(`AI dedupe call failed: ${r.status} ${await r.text().catch(() => '')}`);
      return [];
    }
    const j = await r.json();
    let raw = j.choices?.[0]?.message?.content || '';
    // model may wrap array in object {jokes:[...]} since we asked for json_object
    raw = raw.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    let parsed: any;
    try { parsed = JSON.parse(raw); } catch { return []; }
    const arr: any[] = Array.isArray(parsed) ? parsed : (parsed.jokes || parsed.data || parsed.items || []);
    const out: JokeItem[] = [];
    for (const it of arr) {
      if (!it) continue;
      const setup = String(it.setup || '').trim();
      const punchline = String(it.punchline || '').trim();
      if (setup.length < 3) continue;
      out.push({ setup, punchline: punchline || setup });
    }
    return out;
  };

  // Run chunks in parallel, then dedupe their union one more time if >1 chunk
  const chunkResults = await Promise.all(chunks.map((c, i) => callAI(c, `chunk ${i + 1}/${chunks.length}`)));
  let merged = chunkResults.flat();
  // local pre-dedup before optional final pass
  const seen = new Set<string>();
  merged = merged.filter(j => {
    const k = (j.setup + '|' + (j.punchline || '')).toLowerCase().replace(/[^a-z0-9 ]+/g, '').replace(/\s+/g, ' ').trim();
    if (!k || seen.has(k)) return false;
    seen.add(k); return true;
  });
  // If multiple chunks, run a final cross-chunk semantic dedupe
  if (chunks.length > 1 && merged.length > 0) {
    const finalRaw: RawJoke[] = merged.map(j => ({ setup: j.setup, punchline: j.punchline, src: 'merged' }));
    if (finalRaw.length > 0 && finalRaw.length <= 400) {
      const finalPass = await callAI(finalRaw, 'final cross-chunk dedupe');
      if (finalPass.length > 0) merged = finalPass;
    }
  }
  console.log(`AI dedupe: returning ${merged.length} clean jokes`);
  return merged;
}

async function harvestAndCleanJokes(topic: string, budgetMs: number): Promise<JokeItem[]> {
  const start = Date.now();
  const [redditJokes, searloJokes] = await Promise.all([
    fetchRedditJokes(topic),
    fetchSearloJokes(topic),
  ]);
  const combined = preDedupeJokes([...redditJokes, ...searloJokes]);
  console.log(`Harvest: ${redditJokes.length} reddit + ${searloJokes.length} web = ${combined.length} after pre-dedupe (${Date.now() - start}ms)`);
  if (combined.length === 0) return [];
  const remaining = budgetMs - (Date.now() - start);
  if (remaining < 5000) {
    console.log(`Harvest: out of time budget, skipping AI dedupe and returning raw`);
    return combined.map(r => ({ setup: r.setup, punchline: r.punchline }));
  }
  return await dedupeJokesWithAI(combined, topic);
}

async function generateFeatureImage(topic: string): Promise<string | null> {
  const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
  if (!LOVABLE_API_KEY) {
    console.log('LOVABLE_API_KEY not configured, skipping feature image generation');
    return null;
  }

  try {
    console.log('Generating feature image for topic:', topic);
    
    const imagePrompt = `Create a professional, high-quality blog header image for an article about "${topic}". The image should be visually appealing, relevant to the topic, and suitable as a featured image for a product review blog post. Use warm, inviting colors and a clean, modern aesthetic. Photorealistic style. No text in the image.`;
    
    const response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${LOVABLE_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash-image-preview",
        messages: [
          { role: "user", content: imagePrompt }
        ],
        modalities: ["image", "text"]
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Feature image generation error:", response.status, errorText);
      if (response.status === 429) {
        console.log('Rate limited on image generation, skipping feature image');
        return null;
      }
      return null;
    }

    const data = await response.json();
    const imageUrl = data.choices?.[0]?.message?.images?.[0]?.image_url?.url;
    
    if (imageUrl) {
      console.log('Feature image generated successfully');
      return imageUrl;
    }
    
    console.log('No image URL in response');
    return null;
  } catch (error) {
    console.error('Error generating feature image:', error);
    return null;
  }
}

async function handleRequest(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  // Auth guard — verify a real Supabase session or the service-role key (for internal self-invocation from bulk-generate).
  const authHeader = req.headers.get('Authorization');
  if (!authHeader || !authHeader.toLowerCase().startsWith('bearer ')) {
    return new Response(
      JSON.stringify({ success: false, error: 'Unauthorized' }),
      { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
  let creatorCallerUserId: string | null = null;
  {
    const token = authHeader.slice(7).trim();
    const serviceKeyEnv = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!serviceKeyEnv || token !== serviceKeyEnv) {
      const authClient = createAuthClient(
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
      creatorCallerUserId = data.user.id;
    }
  }



  try {
    resetTokenUsage();
    resetSearloApiCalls();
    resetCachedResearchCitations();
    resetSearloCaches();

    const request: GenerateRequest = await req.json();
    resetBatchState(request.batchMode, request.batchPrepared, request.batchTexts, request.templateType === 'listicle_2027');
    if (batchMode !== 'off') console.log(`Batch mode: ${batchMode}`);
    let { topic } = request;
    const { keywords, itemCount: requestedItemCount, tone, includeImages, includeAffiliateLinks, templateType, contentPrompt, amazonAffiliateTag } = request;
    resetProgress(request.jobId || null, topic || null);
    progress(`Starting generation (template: ${templateType || 'listicle'}, provider: ${request.aiProvider || 'mistral'})`);
    
    // Set the AI provider/model for this request
    currentProvider = request.aiProvider || "mistral";
    currentModel = request.aiModel || "mistral-large-2512";
    resetFactsModel(request.factsModel);
    console.log(`Facts model: ${currentFactsModel}`);
    currentTemplateType = (request.templateType || '').toString().trim().toLowerCase();
    // The 3-best-products listicle shares the listicle writing instructions; only its layout differs.
    // listicle_2027 reuses the whole listicle_top3 pipeline; only the final layout differs.
    const isListicle2027 = currentTemplateType === 'listicle_2027';
    const isListicleTop3 = currentTemplateType === 'listicle_top3' || isListicle2027;
    if (isListicleTop3) currentTemplateType = 'listicle';
    // listicle_2027 aims for 20+ products per post.
    const itemCount = isListicle2027 ? l27ItemCount(requestedItemCount) : requestedItemCount;
    // DeepInfra live writing (Mistral/Llama split) is only wired for the 3-best-products listicle.
    listicleDeepinfra = isListicleTop3 && currentProvider === 'deepinfra';
    // Llama 3.1 8B writes every step of the DeepInfra 3-best-products listicle (approved after quality test).
    // Exception: ai_model 'mistral-only' makes Mistral Small 24B write every step (quality comparison).
    listicleMistralOnly = listicleDeepinfra && isListicleMistralOnly(request.aiModel);
    // ai_model 'llama-qwen': Llama prose + Qwen 2.5 7B for Amazon parsing, pros/cons, names, repairs.
    listicleLlamaQwen = listicleDeepinfra && !listicleMistralOnly && isListicleLlamaQwen(request.aiModel);
    // ai_model 'deepseek-only': DeepSeek V4 Flash 0731 writes every step (quality/cost comparison).
    listicleDeepSeekOnly = listicleDeepinfra && !listicleMistralOnly && !listicleLlamaQwen && isListicleDeepSeekOnly(request.aiModel);
    listicleLlamaOnly = listicleDeepinfra && !listicleMistralOnly && !listicleLlamaQwen && !listicleDeepSeekOnly;
    // ai_model 'llama-turbo': Listicle 2027 Economy with Turbo 8B prose/repairs (request-scoped).
    { const st = l27Als.getStore(); if (st) { st.prose = isListicle2027 ? economyProseFor(request.aiModel) : undefined; st.lite = isListicle2027 && isL27Lite(request.aiModel); } }
    // Photo repair: re-run the recipe photo search for one live WordPress post and
    // swap only its lead featured image; article text is left untouched.
    const repair = (request as any).imageRepair;
    if (repair && repair.siteId && Number.isInteger(repair.wpPostId) && typeof repair.topic === 'string' && repair.topic.length < 300) {
      currentTemplateType = 'recipe';
      const url = await searchFeaturedImage(repair.topic);
      const diag = (searchFeaturedImage as any)._lastImageDiag || null;
      if (!url) return new Response(JSON.stringify({ success: false, error: 'no photo found', diag }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      const sb = createAuthClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
      const { data: site } = await sb.from('wordpress_sites').select('site_url, username, application_password').eq('id', repair.siteId).single();
      if (!site) return new Response(JSON.stringify({ success: false, error: 'site not found' }), { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      let base = site.site_url.trim(); if (!/^https?:\/\//.test(base)) base = 'https://' + base; base = base.replace(/\/+$/, '');
      const auth = { Authorization: `Basic ${btoa(`${site.username}:${site.application_password}`)}` };
      const r = await fetch(`${base}/wp-json/wp/v2/posts/${repair.wpPostId}?context=edit&_fields=id,title,content`, { headers: auth });
      if (!r.ok) return new Response(JSON.stringify({ success: false, error: `wp get ${r.status}`, details: (await r.text()).slice(0, 300) }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      const wp = await r.json();
      const raw: string = wp?.content?.raw || '';
      const prev = raw.match(/<img\b[^>]*class="[^"]*hotlinked-featured[^"]*"[^>]*>/i)?.[0] || '';
      const proxied = `https://images.weserv.nl/?url=${encodeURIComponent(url.replace(/^https?:\/\//i, ''))}&w=1600&we&output=jpg&q=88`;
      const alt = String(wp?.title?.raw || repair.topic).replace(/"/g, '&quot;');
      const img = `<img src="${proxied}" alt="${alt}" class="hotlinked-featured skip-lazy no-lazyload" style="width:100%;max-width:100%;height:auto;display:block;margin-bottom:1rem;" />`;
      const content = prev ? raw.replace(prev, img) : `<!-- wp:html -->\n${img}\n<!-- /wp:html -->\n${raw}`;
      const u = await fetch(`${base}/wp-json/wp/v2/posts/${repair.wpPostId}`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ content }) });
      if (!u.ok) return new Response(JSON.stringify({ success: false, error: `wp update ${u.status}`, details: (await u.text()).slice(0, 300) }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      await sb.from('posts').update({ featured_image_url: url }).eq('wordpress_post_id', repair.wpPostId).eq('site_id', repair.siteId);
      return new Response(JSON.stringify({ success: true, url, replaced: !!prev, tier: diag?.chosen_tier || null }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }
    openaiKeys = Array.isArray(request.openaiApiKeys) ? request.openaiApiKeys.filter((k) => typeof k === 'string' && k.trim().length > 0) : [];
    openaiKeyIndex = 0;
    console.log(`Using AI provider: ${currentProvider}, model: ${currentModel}, templateType: ${currentTemplateType || 'none'}${currentProvider === 'openai' ? ` (${openaiKeys.length} key(s) for rotation)` : ''}`);
    // Always run Searlo evidence lookup for net-worth ("article") template so we
    // don't fall back to the fixed range for famous public figures. Other
    // templates still respect the explicit request flag.
    const useResearch = request.useResearch === true || currentTemplateType === 'article';
    console.log(`Research mode: ${useResearch ? 'ON (Searlo Google scrape)' : 'OFF (AI only)'} (templateType=${currentTemplateType || 'none'})`);
    // One shared paid search per post: enable the pool here; the subject is
    // seeded below, after any free name correction, so we never buy a typo.
    setEvidenceEnabled(useResearch);

    // ===== Name-typo correction (research mode only, free Wikipedia lookup) =====
    // Corrects misspelled subject names in the topic before the title, research
    // queries, family lookups and image search derive from it.
    let nameCorrection: { from: string; to: string } | null = null;
    if (useResearch && topic) {
      const seoTail = /\b(net\s*worth|networth|biography|bio|wiki|wikipedia|age|height|weight|salary|income|career|lifestyle|family|wife|husband|spouse|children|parents|facts|profile)\b.*$/i;
      const m = topic.match(seoTail);
      let namePart = (m ? topic.slice(0, m.index) : topic).replace(/\s+/g, ' ').trim();
      const tail = m ? topic.slice(m.index as number) : '';
      // Squash repeated name words ("Eva Longoria Longoria", "Chris Rock Chris",
      // "Mustaine Dave Mustaine") — the duplicate poisons the Wikipedia match.
      {
        const words = namePart.split(/\s+/).filter(Boolean);
        const seen = new Set<string>();
        const dedup: string[] = [];
        for (const w of words) {
          const k = w.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
          if (k && seen.has(k)) continue;
          if (k) seen.add(k);
          dedup.push(w);
        }
        if (dedup.length !== words.length) {
          const squashed = dedup.join(' ');
          console.log(`Name fix: squashed repeated words "${namePart}" → "${squashed}"`);
          namePart = squashed;
          const rebuilt = `${namePart}${tail ? ' ' + tail : ''}`.replace(/\s+/g, ' ').trim();
          nameCorrection = { from: topic, to: rebuilt };
          topic = rebuilt;
          resetProgress(request.jobId || null, topic);
        }
      }
      if (namePart && namePart.split(/\s+/).length >= 2) {

        // Allow one extra search credit on top of the per-post budget, reserved
        // for the identity check (stage 2 only buys when stage 1 finds nothing).
        searloBudgetMax += 1;
        const canonical = await resolveCanonicalSubjectName(namePart);
        searloBudgetMax -= 1;
        if (canonical && canonical.toLowerCase() !== namePart.toLowerCase()) {
          const fixed = `${canonical}${tail ? ' ' + tail : ''}`.replace(/\s+/g, ' ').trim();
          console.log(`Name fix applied: topic "${topic}" → "${fixed}"`);
          nameCorrection = { from: topic, to: fixed };
          topic = fixed;
          resetProgress(request.jobId || null, topic);
          progress(`Corrected subject name to "${canonical}"`);
        }
      }
    }
    // Seed the shared-search subject with the (possibly corrected) clean name.
    if (useResearch && topic) {
      const seoTail2 = /\b(net\s*worth|networth|biography|bio|wiki|wikipedia|age|height|weight|salary|income|career|lifestyle|family|wife|husband|spouse|children|parents|facts|profile)\b.*$/i;
      const m2 = topic.match(seoTail2);
      const cleanSubject = (m2 ? topic.slice(0, m2.index) : topic).replace(/\s+/g, ' ').trim();
      setEvidenceSubject(cleanSubject || topic);
    }

    
    // Use provided prompts or fall back to sensible defaults
    const introPrompt = request.introPrompt?.trim() || 
      `Write an engaging 2-paragraph introduction for a blog post about {{TOPIC}}. The first paragraph should hook the reader by addressing their pain points or desires. The second paragraph should preview what they will discover in the article. Keep it conversational and use a ${tone} tone.`;
    
    const productPrompt = request.productPrompt?.trim() || 
      `Write a compelling 2-3 sentence product description for {{PRODUCT_TITLE}} in the context of {{TOPIC}}. Highlight the key benefits and why someone looking for {{TOPIC}} would love this product. Be specific and persuasive without being salesy. Use a ${tone} tone.`;

    console.log('Generating post for topic:', topic);
    console.log('Template type:', templateType || 'listicle (default)');

    // Use topic directly as the title (no AI generation needed)
    const title = topic;
    console.log('Using topic as title:', title);

    // Check if this is a recipe template
    if (templateType === 'recipe') {
      console.log('Generating recipe post...');
      
      const blogPrompt = contentPrompt?.trim() || 
        `Write an engaging blog introduction about {{TOPIC}}. Include why this recipe is special and what makes it worth trying. Write in a ${tone} tone. 300-500 words.`;
      
      const recipeDataPrompt = request.recipePrompt?.trim() ||
        `Generate a complete recipe for {{TOPIC}} and return ONLY a valid JSON object with: title, description (write 2-3 short sentences about how delicious and easy this recipe is), prepTime, cookTime (MUST be a realistic time like "15 mins" or "30 mins", NEVER "0 mins"), restingTime (use a realistic time if the recipe needs resting, otherwise use "0 mins"), totalTime, servings, calories, course (e.g. "Main Course", "Appetizer", "Dessert"), cuisine (e.g. "Italian", "Mexican", "American", "Asian", "Indian" etc - ALWAYS provide a cuisine), ingredientGroups (array of {heading, items}), equipment (array of at least 3-5 common kitchen tools needed), instructions (array of {step, text}), nutrition ({calories, totalFat, saturatedFat, cholesterol, sodium, totalCarbs, dietaryFiber, sugars, protein} — provide realistic numeric estimates with units like "12g" or "320mg", never leave fields blank), notes.`;

      const filledBlogPrompt = blogPrompt.replace(/\{\{TOPIC\}\}/g, topic).replace(/\{topic\}/g, topic);
      const recipeWriterModel = liveRecipeCardModel(request.jobId, currentProvider, templateType);
      const filledRecipePrompt = recipeDataPrompt.replace(/\{\{TOPIC\}\}/g, topic).replace(/\{topic\}/g, topic);

      // Section 1: YouTube video search
      const section1Raw = request.section1Prompt?.trim() || '';
      const section1WithTopic = section1Raw.replace(/\{\{TOPIC\}\}/gi, topic);
      const youtubeQuery = (section1WithTopic && section1WithTopic.length <= 80) ? section1WithTopic : topic;

      // Section 2 (FAQ)
      const section2Prompt = request.section2Prompt?.trim();

      // RECIPE-RELIABILITY: use the user's selected model first; retry up to 3 more times on the
      // SAME model before falling back to a stronger model on attempt 5.
      const tinyModelRegex = /(3b|8b|nemo|mini|nano|small|flash-lite|haiku)/i;
      const getFallbackModel = (): string | undefined => {
        if (!tinyModelRegex.test(currentModel || '')) return undefined;
        if (currentProvider === 'mistral') return 'mistral-large-latest';
        if (currentProvider === 'openai') return 'gpt-5-mini';
        if (currentProvider === 'lovable-ai') return 'google/gemini-2.5-flash';
        if (currentProvider === 'deepseek') return 'deepseek-chat';
        return undefined;
      };

      // Tolerant JSON parser with multiple recovery strategies
      const parseRecipeJSON = (raw: string): any | null => {
        if (!raw || typeof raw !== 'string') return null;
        let s = raw.replace(/```json|```/gi, '').trim();
        s = s.replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'");
        const start = s.indexOf('{');
        const end = s.lastIndexOf('}');
        if (start === -1 || end === -1 || end <= start) return null;
        let candidate = s.slice(start, end + 1);
        const attempts = [
          candidate,
          candidate.replace(/,\s*([}\]])/g, '$1'),
          candidate.replace(/,\s*([}\]])/g, '$1').replace(/[\u0000-\u001F]+/g, ' '),
        ];
        for (const a of attempts) {
          try { return JSON.parse(a); } catch { /* try next */ }
        }
        return null;
      };

      // Evaluate which required sections are missing/empty.
      const getMissingSections = (d: any): string[] => {
        const missing: string[] = [];
        if (!d || typeof d !== 'object') return ['parse'];
        if (!Array.isArray(d.ingredientGroups) || d.ingredientGroups.length === 0 ||
            !d.ingredientGroups.some((g: any) => Array.isArray(g?.items) && g.items.length > 0)) {
          missing.push('ingredientGroups');
        }
        if (!Array.isArray(d.instructions) || d.instructions.length === 0) missing.push('instructions');
        if (!Array.isArray(d.equipment) || d.equipment.length === 0) missing.push('equipment');
        const n = d.nutrition || {};
        const nutritionFields = ['calories','totalFat','saturatedFat','cholesterol','sodium','totalCarbs','dietaryFiber','sugars','protein'];
        const presentN = nutritionFields.filter(k => n[k]).length;
        if (!n.calories || presentN < 5) missing.push('nutrition');
        return missing;
      };

      // Merge: keep fields the cheap model already produced, fill missing from extra.
      const mergeRecipe = (base: any, extra: any): any => {
        if (!base || typeof base !== 'object') return extra || {};
        if (!extra || typeof extra !== 'object') return base;
        const out: any = { ...base };
        const baseMissing = new Set(getMissingSections(base));
        for (const k of ['ingredientGroups','instructions','equipment']) {
          if (baseMissing.has(k) && extra[k]) out[k] = extra[k];
        }
        if (baseMissing.has('nutrition')) {
          const bn = base.nutrition || {};
          const en = extra.nutrition || {};
          out.nutrition = { ...en, ...bn };
          for (const nk of Object.keys(en)) {
            if (!out.nutrition[nk]) out.nutrition[nk] = en[nk];
          }
        }
        for (const k of ['title','description','prepTime','cookTime','totalTime','servings','calories','notes']) {
          if (!out[k] && extra[k]) out[k] = extra[k];
        }
        return out;
      };

      const retrySuffix = `\n\nIMPORTANT: Return ONLY a single valid JSON object. No prose, no markdown fences, no commentary. Ensure ingredientGroups has items, instructions are listed, equipment has 3-5 items and nutrition has all 9 fields populated with realistic numeric estimates.`;

      // Parallel calls — recipe uses user's selected model (no upfront upgrade)
      // DeepInfra batch: the writer texts arrive precomputed; no live AI calls.
      const pre = request.precomputed && typeof request.precomputed === 'object' ? request.precomputed : null;
      const aiCalls: Promise<string>[] = pre
        ? [
            Promise.resolve(String(pre.blogIntro || '')),
            Promise.resolve(typeof pre.recipe === 'string' ? pre.recipe : JSON.stringify(pre.recipe || {})),
            ...(section2Prompt ? [String(pre.faq || '').trim().length > 80 ? Promise.resolve(String(pre.faq)) : (request as any).noLiveTopup ? Promise.reject(new Error('FAQ too short and live top-up disabled for DeepInfra batch')) : generateWithAI(section2Prompt.replace(/\{\{TOPIC\}\}/g, topic).replace(/\{topic\}/g, topic))] : []),
          ]
        : [
            generateWithAI(filledBlogPrompt),
            generateWithAI(filledRecipePrompt, true, recipeWriterModel, undefined, true),
          ];
      if (section2Prompt && !pre) {
        aiCalls.push(generateWithAI(section2Prompt.replace(/\{\{TOPIC\}\}/g, topic).replace(/\{topic\}/g, topic)));
      }
      if (pre) progress('Using DeepInfra batch text for intro, recipe, FAQ and conclusion');

      const [aiResults, youtubeContent, recipeImageUrl] = await Promise.all([
        Promise.all(aiCalls),
        searchYouTube(youtubeQuery),
        searchFeaturedImage(topic),
      ]);

      const blogContent = aiResults[0].replace(/\*\*/g, '').replace(/\*/g, '').trim();
      let recipeRaw = aiResults[1];
      const section2Content = section2Prompt ? (aiResults[2] || '').replace(/\*\*/g, '').replace(/\*/g, '').trim() : '';

      // Attempt 1: user-selected model
      let recipeData: any = parseRecipeJSON(recipeRaw);
      let missing = getMissingSections(recipeData);
      console.log(`Recipe JSON attempt 1/4 with ${currentModel}: complete=${missing.length === 0}, missing=[${missing.join(',')}]`);

      // Attempts 2-4: retry on SAME user-selected model with stricter prompt
      for (let attempt = 2; attempt <= 4 && missing.length > 0 && !pre; attempt++) {
        try {
          const retryRaw = await generateWithAI(filledRecipePrompt + retrySuffix, true, recipeWriterModel, undefined, true);
          const retryData = parseRecipeJSON(retryRaw);
          const retryMissing = getMissingSections(retryData);
          console.log(`Recipe JSON attempt ${attempt}/4 with ${currentModel}: complete=${retryMissing.length === 0}, missing=[${retryMissing.join(',')}]`);
          if (retryData) {
            if (!recipeData) {
              recipeData = retryData;
              missing = retryMissing;
            } else {
              const merged = mergeRecipe(recipeData, retryData);
              const mergedMissing = getMissingSections(merged);
              if (mergedMissing.length < missing.length) {
                recipeData = merged;
                missing = mergedMissing;
              }
            }
          }
        } catch (e) {
          console.error(`Recipe JSON attempt ${attempt} threw:`, e);
        }
      }

      // Attempt 5: stronger-model fallback (only if tiny model was selected AND still incomplete)
      if (missing.length > 0 && !pre) {
        const fallbackModel = getFallbackModel();
        if (fallbackModel) {
          try {
            console.log(`Recipe JSON attempt 5/5: fallback to ${fallbackModel} (missing=[${missing.join(',')}])`);
            const fbRaw = await generateWithAI(filledRecipePrompt + retrySuffix, true, fallbackModel, undefined, true);
            const fbData = parseRecipeJSON(fbRaw);
            if (fbData) {
              recipeData = recipeData ? mergeRecipe(recipeData, fbData) : fbData;
              missing = getMissingSections(recipeData);
              console.log(`Recipe JSON fallback result: complete=${missing.length === 0}, missing=[${missing.join(',')}]`);
            }
          } catch (e) {
            console.error('Recipe JSON fallback threw:', e);
          }
        } else {
          console.log(`Recipe JSON: no fallback model (user picked non-tiny model ${currentModel}); using skeleton for missing=[${missing.join(',')}]`);
        }
      }

      if (!recipeData) {
        console.error('Recipe JSON parse failed across all attempts — using fallback skeleton');
        recipeData = {};
      }

      // RECIPE-RELIABILITY: guarantee equipment + nutrition are populated so sections always render.
      if (!Array.isArray(recipeData.ingredientGroups) || recipeData.ingredientGroups.length === 0) {
        recipeData.ingredientGroups = [{ heading: 'Ingredients', items: ['See recipe instructions for full ingredient list'] }];
      }
      if (!Array.isArray(recipeData.equipment) || recipeData.equipment.length === 0) {
        recipeData.equipment = ['Mixing bowl', 'Measuring cups and spoons', 'Knife and cutting board', 'Cooking pan or pot', 'Spatula or wooden spoon'];
      }
      if (!Array.isArray(recipeData.instructions) || recipeData.instructions.length === 0) {
        recipeData.instructions = [{ step: 1, text: 'Prepare and measure all ingredients.' }, { step: 2, text: 'Follow standard cooking steps for this dish.' }, { step: 3, text: 'Serve and enjoy.' }];
      }
      // One sentence = one numbered step (also feeds HowToStep schema).
      recipeData.instructions = flattenSteps(recipeData.instructions);
      const n = recipeData.nutrition || {};
      recipeData.nutrition = {
        calories: n.calories || '350 kcal',
        totalFat: n.totalFat || '12g',
        saturatedFat: n.saturatedFat || '4g',
        cholesterol: n.cholesterol || '60mg',
        sodium: n.sodium || '480mg',
        totalCarbs: n.totalCarbs || '35g',
        dietaryFiber: n.dietaryFiber || '3g',
        sugars: n.sugars || '6g',
        protein: n.protein || '18g',
      };
      recipeData.title = recipeData.title || topic;
      recipeData.description = recipeData.description || 'A delicious recipe worth trying. Easy to make and perfect for any occasion.';
      recipeData.prepTime = recipeData.prepTime || '15 mins';
      recipeData.cookTime = recipeData.cookTime || '30 mins';
      recipeData.totalTime = recipeData.totalTime || '45 mins';
      recipeData.servings = recipeData.servings || '4';
      recipeData.calories = recipeData.calories || recipeData.nutrition.calories;


      // Theme color — from request or default
      const colorAccent = (request as any).themeColor || '#6666AA';
      const colorAccentLight = colorAccent + '12';
      const colorAccentBorder = colorAccent + '30';
      const recipeFontFamily = (request as any).fontFamily || 'Delius';
      const recipeFontCss = `'${recipeFontFamily}',cursive`;
      const recipeFontUrl = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(recipeFontFamily)}&display=swap`;
      const colorTextDark = '#333333';
      const colorTextMuted = '#666666';
      const colorTextLight = '#999999';
      const colorBgCard = '#FFFFFF';
      const colorBorder = '#E8E8E8';
      const colorBgLight = '#F8F8F8';

      // Per-item HTML fragments (only the "visual marker" spans — dots, circles,
      // arrows — stay inline so the design survives; the text itself becomes
      // editable WP list-item/paragraph content).
      const dotSpan = `<span style="display:inline-block;width:10px;height:10px;min-width:10px;flex:0 0 10px;border-radius:50%;background:${colorAccent};margin-top:0.75em;"></span>`;
      const arrowSpan = `<span style="display:inline-block;width:0;height:0;flex:0 0 auto;border-top:5px solid transparent;border-bottom:5px solid transparent;border-left:8px solid ${colorAccent};margin-top:0.75em;"></span>`;
      const stepCircleSpan = (n: number | string) =>
        `<span style="display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;min-width:28px;flex:0 0 28px;background:${colorAccent};color:#fff;border-radius:50%;font-weight:700;font-size:0.8rem;line-height:1;margin-top:0.12em;">${n}</span>`;

      // Build nutrition data (rendered later as a single wp:html block — grid layout)
      const nutrition = recipeData.nutrition || {};
      const nutritionItems = [
        { label: 'Calories', value: nutrition.calories, unit: 'kcal', icon: '🔥', color: '#E74C3C' },
        { label: 'Total Fat', value: nutrition.totalFat, unit: '', icon: '🧈', color: '#F39C12' },
        { label: 'Saturated Fat', value: nutrition.saturatedFat, unit: '', icon: '💛', color: '#E67E22' },
        { label: 'Cholesterol', value: nutrition.cholesterol, unit: '', icon: '❤️', color: '#C0392B' },
        { label: 'Sodium', value: nutrition.sodium, unit: '', icon: '🧂', color: '#3498DB' },
        { label: 'Total Carbs', value: nutrition.totalCarbs, unit: '', icon: '🌾', color: '#27AE60' },
        { label: 'Dietary Fiber', value: nutrition.dietaryFiber, unit: '', icon: '🥦', color: '#2ECC71' },
        { label: 'Sugars', value: nutrition.sugars, unit: '', icon: '🍬', color: '#E91E63' },
        { label: 'Protein', value: nutrition.protein, unit: '', icon: '🥩', color: '#8E44AD' },
      ].filter(n => n.value);

      const nutritionBodyHtml = nutritionItems.length > 0 ? `
        <div class="wprm-nutrition-label" style="display: flex; flex-wrap: wrap; gap: 12px 24px;">
          ${nutritionItems.map((n) => `<span class="wprm-nutrition-item" style="display: inline-flex; align-items: center; gap: 6px; padding: 6px 14px; font-size: 0.85rem; color: ${colorTextDark}; background: ${n.color}15; border-radius: 8px; border: 1px solid ${n.color}30;"><span style="font-size: 1.1rem;">${n.icon}</span><strong style="color: ${n.color};">${n.label}</strong>: ${n.value}${n.unit ? ' ' + n.unit : ''}</span>`).join('')}
        </div>` : '';

      // ===== Gutenberg block helpers =====
      const wpHeading = (level: number, htmlInside: string, styleAttr = '') =>
        `<!-- wp:heading {"level":${level}} -->\n<h${level} class="wp-block-heading"${styleAttr ? ` style="${styleAttr}"` : ''}>${htmlInside}</h${level}>\n<!-- /wp:heading -->`;
      const wpParagraph = (htmlInside: string, styleAttr = '') =>
        `<!-- wp:paragraph -->\n<p${styleAttr ? ` style="${styleAttr}"` : ''}>${htmlInside}</p>\n<!-- /wp:paragraph -->`;
      const wpHtml = (raw: string) => `<!-- wp:html -->\n${raw}\n<!-- /wp:html -->`;
      const wpListItem = (htmlInside: string, plain = false) => {
        const liStyle = plain ? ` style="list-style:none;margin:0 0 8px 0;padding:0;display:flex;align-items:flex-start;"` : '';
        return `<!-- wp:list-item -->\n<li${liStyle}>${htmlInside}</li>\n<!-- /wp:list-item -->`;
      };
      const wpList = (itemsHtml: string[], ordered = false, plain = false) => {
        const tag = ordered ? 'ol' : 'ul';
        const attr = ordered ? ' {"ordered":true}' : '';
        const listStyle = plain ? ` style="list-style:none;margin:0;padding:0;"` : '';
        return `<!-- wp:list${attr} -->\n<${tag}${listStyle}>\n${itemsHtml.join('\n')}\n</${tag}>\n<!-- /wp:list -->`;
      };
      // Raw list rendered inside a wp:html block. Gutenberg's wp:list parser
      // re-serializes list blocks and can strip inline `style` attrs on <ul>/<li>.
      // wp:html is passed through verbatim, so our list-style:none + flex-row
      // layout survive untouched. Used only for the recipe card sections.
      const wpRawList = (items: string[], ordered = false) => {
        const tag = ordered ? 'ol' : 'ul';
        const liHtml = items.map((inner, i) => {
          const numAttr = ordered ? ` value="${i + 1}"` : '';
          return `<li${numAttr} style="list-style:none;margin:0 0 8px 0;padding:0;display:flex;align-items:flex-start;">${inner}</li>`;
        }).join('');
        return wpHtml(`<${tag} style="list-style:none;margin:0;padding:0;">${liHtml}</${tag}>`);
      };
      // Group wrapper that preserves the recipe-card body strip styling (grey
      // background, side+bottom borders, inner padding) while letting WP
      // typography controls pass through to inner blocks. `extraStyle` lets the
      // LAST card section add the bottom border-radius.
      const wpGroup = (innerBlocks: string, extraStyle = '') => {
        const styleAttr = `margin-top:0;margin-bottom:0;border-left-color:#E8E8E8;border-left-style:solid;border-left-width:1px;border-right-color:#E8E8E8;border-right-style:solid;border-right-width:1px;border-bottom-color:#E8E8E8;border-bottom-style:solid;border-bottom-width:1px;background-color:${colorBgLight};padding-top:0;padding-right:32px;padding-bottom:24px;padding-left:32px;${extraStyle}`;
        const blockJson = `{"style":{"color":{"background":"${colorBgLight}"},"spacing":{"margin":{"top":"0","bottom":"0"},"padding":{"top":"0","right":"32px","bottom":"24px","left":"32px"}},"border":{"left":{"color":"#E8E8E8","style":"solid","width":"1px"},"right":{"color":"#E8E8E8","style":"solid","width":"1px"},"bottom":{"color":"#E8E8E8","style":"solid","width":"1px"}}},"layout":{"type":"constrained"}}`;
        return `<!-- wp:group ${blockJson} -->\n<div class="wp-block-group has-background" style="${styleAttr}">\n${innerBlocks}\n</div>\n<!-- /wp:group -->`;
      };
      const wpProseBlocks = (prose: string): string => {
        if (!prose) return '';
        const normalized = prose
          .replace(/<\/p>\s*<p[^>]*>/gi, '\n\n')
          .replace(/<\/?p[^>]*>/gi, '')
          .trim();
        return normalized
          .split(/\n\s*\n/)
          .map(s => s.trim())
          .filter(Boolean)
          .map(p => {
            const hMatch = p.match(/^<h([2-4])[^>]*>([\s\S]*?)<\/h\1>$/i);
            if (hMatch) return wpHeading(parseInt(hMatch[1], 10), hMatch[2]);
            const mdH = p.match(/^(#{2,4})\s+(.+)$/);
            if (mdH) return wpHeading(mdH[1].length, mdH[2]);
            return wpParagraph(p);
          })
          .join('\n\n');
      };

      // Section-title h2 inline style — NO font-size / font-weight / color /
      // font-family so the WP toolbar font-size dropdown actually wins.
      // Keep only the styles that visually stitch the heading strip to the
      // body group below it (same grey bg, side borders, top padding).
      const cardSide = `border-left:1px solid ${colorBorder};border-right:1px solid ${colorBorder};`;
      const cardHeadingStyle = (bg: string) =>
        `background:${bg};padding:20px 32px 12px 32px;margin:0;${cardSide}line-height:1.3;`;




      // ===== Assemble blocks =====
      const blocks: string[] = [];

      // Jump buttons strip
      blocks.push(wpHtml(`<style>.recipe-buttons{display:flex;gap:12px;margin:24px 0;flex-wrap:wrap;}.recipe-btn{display:inline-flex;align-items:center;gap:8px;background:#000;color:#fff;text-decoration:none;padding:10px 14px;border-radius:4px;font-weight:600;font-size:14px;transition:all .2s ease;border:none;}.recipe-btn:hover{background:#333;}.icon{display:flex;align-items:center;}.icon svg{width:16px;height:16px;fill:#fff;}</style><div class="recipe-buttons"><a href="#wprm-recipe-card" class="recipe-btn"><span class="icon"><svg viewBox="0 0 24 24"><path d="M5 20h14v-2H5v2zm7-18v10l4-4 1.4 1.4L12 16.8 6.6 9.4 8 8l4 4V2z"/></svg></span> Jump to Recipe</a><a href="#wprm-recipe-video" class="recipe-btn"><span class="icon"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></span> Jump to Video</a><a href="javascript:window.print()" class="recipe-btn"><span class="icon"><svg viewBox="0 0 24 24"><path d="M6 9V2h12v7H6zm12 2h2v7h-4v4H8v-4H4v-7h2v5h12v-5z"/></svg></span> Print Recipe</a></div>`));

      // "The Best {topic}" heading + intro blog content as real heading + paragraphs
      // (no inline typography → WP font-size dropdown wins)
      blocks.push(wpHeading(2, `The Best ${topic}`, 'line-height:1.3;'));
      blocks.push(wpProseBlocks(spreadParagraphs(blogContent, 5, 6).join('\n\n')));

      // ========== RECIPE CARD — WPRM Meadow Style ==========
      const rating = (4.5 + Math.random() * 0.45).toFixed(1);
      const votes = Math.floor(500 + Math.random() * 1500);
      const descSentences = (recipeData.description || 'A delicious recipe worth trying! Your family will love this one.').match(/[^.!?]+[.!?]+/g) || ['A delicious recipe worth trying!', 'Your family will love this one.'];
      const tagline = descSentences.length >= 2 ? descSentences.slice(0, 2).join(' ').trim() : (descSentences[0].trim() + ' This recipe is a must-try for any occasion.');

      const starSvg = `<svg style="width:18px;height:18px;fill:#F4A100;vertical-align:middle;" viewBox="0 0 24 24"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87L18.18 22 12 18.56 5.82 22 7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>`;
      const halfStarSvg = `<svg style="width:18px;height:18px;vertical-align:middle;" viewBox="0 0 24 24"><defs><linearGradient id="hg"><stop offset="50%" stop-color="#F4A100"/><stop offset="50%" stop-color="#D1D5DB"/></linearGradient></defs><path fill="url(#hg)" d="M12 2l3.09 6.26L22 9.27l-5 4.87L18.18 22 12 18.56 5.82 22 7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>`;
      const starsHtml = `${starSvg}${starSvg}${starSvg}${starSvg}${halfStarSvg}`;

      const cookTime = (recipeData.cookTime && recipeData.cookTime !== '0 mins' && recipeData.cookTime !== '0 minutes') ? recipeData.cookTime : '15 mins';
      const restingTime = recipeData.restingTime && recipeData.restingTime !== 'N/A' ? recipeData.restingTime : '0 mins';

      // -------- Notes (normalised early so we can pick the LAST card section for radius) --------
      const normalizeNotes = (n: any): string => {
        if (!n) return '';
        if (typeof n === 'string') {
          const s = n.trim();
          if ((s.startsWith('{') && s.endsWith('}')) || (s.startsWith('[') && s.endsWith(']'))) {
            try { return normalizeNotes(JSON.parse(s)); } catch { /* fall through */ }
          }
          return s;
        }
        const extract = (item: any): string => {
          if (item == null) return '';
          if (typeof item === 'string') return item.trim();
          if (typeof item === 'object') {
            const t = item.text || item.note || item.content || item.description || item.value || item.tip;
            if (typeof t === 'string') return t.trim();
            const title = typeof item.title === 'string' ? item.title.trim() : '';
            if (title && typeof t === 'string') return `<strong>${title}:</strong> ${t}`;
            if (title) return title;
            try { return JSON.stringify(item); } catch { return ''; }
          }
          return String(item);
        };
        const renderList = (arr: any[]): string => {
          const items = arr.map(extract).filter(Boolean);
          if (!items.length) return '';
          return `<div role="list" style="margin:0;padding:0;display:flex;flex-direction:column;gap:6px;">${items.map(i => `<div role="listitem" style="margin:0;padding:0;display:flex;align-items:flex-start;gap:8px;line-height:2em !important;"><span style="display:inline-block;width:7px;height:7px;min-width:7px;flex:0 0 7px;border-radius:50%;background:${colorAccent};margin-top:0.85em;"></span><span style="display:block;min-width:0;flex:1;line-height:2em !important;">${i}</span></div>`).join('')}</div>`;
        };
        if (Array.isArray(n)) return renderList(n);
        if (typeof n === 'object') {
          const labelMap: Record<string, string> = {
            tips: 'Tips', tip: 'Tips',
            substitutions: 'Substitutions', substitution: 'Substitutions', substitutes: 'Substitutions',
            variations: 'Variations', variation: 'Variations',
            storage: 'Storage', storing: 'Storage',
            serving: 'Serving', servingsuggestions: 'Serving Suggestions',
            makeahead: 'Make Ahead',
            notes: 'Notes', note: 'Notes',
            warnings: 'Warnings', warning: 'Warnings',
          };
          const titleCase = (k: string) => k.replace(/[_-]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
          const parts: string[] = [];
          for (const [key, val] of Object.entries(n)) {
            if (val == null || val === '') continue;
            const norm = key.toLowerCase().replace(/[^a-z]/g, '');
            const label = labelMap[norm] || titleCase(key);
            if (Array.isArray(val)) {
              const list = renderList(val);
              if (list) parts.push(`<p style="margin:0 0 6px 0;line-height:3em !important;"><strong>${label}</strong></p>${list}`);
            } else if (typeof val === 'string') {
              const s = val.trim();
              if (s) parts.push(`<p style="margin:0 0 8px 0;line-height:2em !important;"><strong>${label}:</strong> ${s}</p>`);
            } else {
              const s = extract(val);
              if (s) parts.push(`<p style="margin:0 0 8px 0;line-height:2em !important;"><strong>${label}:</strong> ${s}</p>`);
            }
          }
          if (parts.length) return parts.join('');
          return extract(n);
        }
        return String(n);
      };
      const notesHtml = normalizeNotes(recipeData.notes);

      // Which card section is the LAST visible one? (drives the bottom radius)
      const hasEquipment = Array.isArray(recipeData.equipment) && recipeData.equipment.length > 0;
      const hasNutrition = !!nutritionBodyHtml;
      const hasNotes = !!notesHtml;
      const lastCardKey: 'notes' | 'nutrition' | 'equipment' | 'instructions' =
        hasNotes ? 'notes' : hasNutrition ? 'nutrition' : hasEquipment ? 'equipment' : 'instructions';

      // -------- Recipe card HEADER (stays as one wp:html — flex layout) --------
      // Top border + top radius go here so the card visually opens cleanly.
      const headerBlock =
        `<link href="${recipeFontUrl}" rel="stylesheet">` +
        
        `<div id="wprm-recipe-card" class="wprm-recipe wprm-recipe-template-meadow" style="background:${colorBgCard};border-top:1px solid ${colorBorder};${cardSide}border-top-left-radius:8px;border-top-right-radius:8px;padding:0;margin:40px 0 0 0;overflow:hidden;font-family:${recipeFontCss};">` +
        `<div class="wprm-layout-container meadow-header" style="padding:32px;background:${colorBgCard};">` +
        `<div style="display:flex;gap:24px;flex-wrap:wrap;align-items:stretch;">` +
        `<div style="flex:0 0 38%;max-width:38%;min-width:150px;display:flex;align-items:stretch;justify-content:flex-start;">${recipeImageUrl ? `<img class="recipe-header-img" src="${recipeImageUrl}" alt="${recipeData.title || topic}" style="width:100%;height:100%;min-height:220px;border-radius:8px;object-fit:cover;">` : ''}</div>` +
        `<div style="flex:1;min-width:200px;display:flex;flex-direction:column;justify-content:center;">` +
        `<h2 class="wprm-recipe-name recipe-header-title" style="font-weight:700;margin:0 0 10px 0;color:${colorTextDark};line-height:1.3;font-family:${recipeFontCss};">${recipeData.title || topic}</h2>` +
        `<div style="margin-bottom:4px;">${starsHtml}</div>` +
        `<div class="recipe-header-rating" style="color:${colorTextMuted};font-weight:600;margin-bottom:14px;font-family:${recipeFontCss};">${rating} from ${votes} votes</div>` +
        `<p class="recipe-header-desc" style="margin:0 0 18px 0;line-height:1.6;color:${colorTextMuted};font-family:${recipeFontCss};width:100%;text-align:left;">${tagline}</p>` +
        `<div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-start;">` +
        `<a class="recipe-header-btn" href="javascript:window.print()" style="font-size:10px;display:inline-flex;align-items:center;gap:6px;padding:8px 16px;line-height:1.2 !important;white-space:nowrap;height:auto !important;min-height:0 !important;border-radius:50px;text-decoration:none;font-weight:600;color:${colorTextDark};background:transparent;border:1.5px solid ${colorTextDark};font-family:${recipeFontCss};">🖨️ Print Recipe</a>` +
        `<a class="recipe-header-btn" href="https://www.pinterest.com/pin/create/button/?url=${encodeURIComponent(request.siteUrl || '')}&media=${encodeURIComponent(recipeImageUrl || '')}&description=${encodeURIComponent(recipeData.title || topic)}" target="_blank" rel="noopener noreferrer" style="font-size:10px;display:inline-flex;align-items:center;gap:6px;padding:8px 16px;line-height:1.2 !important;white-space:nowrap;height:auto !important;min-height:0 !important;border-radius:50px;text-decoration:none;font-weight:600;color:${colorTextDark};background:transparent;border:1.5px solid ${colorTextDark};font-family:${recipeFontCss};">📌 Pin Recipe</a>` +
        `<a class="recipe-header-btn" href="javascript:void(function(){if(window.sidebar&&window.sidebar.addPanel){window.sidebar.addPanel(document.title,window.location.href,\'\')}else if(window.external&&(\'AddFavorite\' in window.external)){window.external.AddFavorite(window.location.href,document.title)}else{alert(\'Press \'+(/Mac/i.test(navigator.platform)?\'Cmd\':\'Ctrl\')+\'+D to bookmark this page.\')}}())" style="font-size:10px;display:inline-flex;align-items:center;gap:6px;padding:8px 16px;line-height:1.2 !important;white-space:nowrap;height:auto !important;min-height:0 !important;border-radius:50px;text-decoration:none;font-weight:600;color:${colorTextDark};background:transparent;border:1.5px solid ${colorTextDark};font-family:${recipeFontCss};">❤️ Add to Collection</a>` +
        `</div></div></div>` +
        `<div class="wprm-recipe-times-container recipe-header-times" style="display:flex;flex-wrap:wrap;border-top:1px solid ${colorAccent};border-bottom:1px solid ${colorAccent};margin-top:24px;">` +
        `<div class="recipe-header-time" style="flex:1;min-width:80px;padding:10px 16px;text-align:center;border-right:1px solid ${colorAccent};"><span class="recipe-header-time-label" style="display:block;color:${colorTextLight};font-weight:400;font-family:${recipeFontCss};">Prep Time</span><span class="recipe-header-time-value" style="display:block;font-weight:600;color:${colorTextDark};font-family:${recipeFontCss};">${recipeData.prepTime || 'N/A'}</span></div>` +
        `<div class="recipe-header-time" style="flex:1;min-width:80px;padding:10px 16px;text-align:center;border-right:1px solid ${colorAccent};"><span class="recipe-header-time-label" style="display:block;color:${colorTextLight};font-weight:400;font-family:${recipeFontCss};">Cook Time</span><span class="recipe-header-time-value" style="display:block;font-weight:600;color:${colorTextDark};font-family:${recipeFontCss};">${cookTime}</span></div>` +
        `<div class="recipe-header-time" style="flex:1;min-width:80px;padding:10px 16px;text-align:center;border-right:1px solid ${colorAccent};"><span class="recipe-header-time-label" style="display:block;color:${colorTextLight};font-weight:400;font-family:${recipeFontCss};">Resting Time</span><span class="recipe-header-time-value" style="display:block;font-weight:600;color:${colorTextDark};font-family:${recipeFontCss};">${restingTime}</span></div>` +
        `<div class="recipe-header-time" style="flex:1;min-width:80px;padding:10px 16px;text-align:center;"><span class="recipe-header-time-label" style="display:block;color:${colorTextLight};font-weight:400;font-family:${recipeFontCss};">Total Time</span><span class="recipe-header-time-value" style="display:block;font-weight:600;color:${colorTextDark};font-family:${recipeFontCss};">${recipeData.totalTime || 'N/A'}</span></div>` +
        `</div>` +
        `<div class="recipe-header-chips" style="display:flex;flex-wrap:wrap;gap:8px;margin-top:16px;justify-content:center;">` +
        `<span class="recipe-header-chip" style="display:inline-block;padding:4px 14px;border-radius:50px;background:${colorAccent};color:#fff;font-family:${recipeFontCss};">Servings: ${recipeData.servings || 'N/A'}</span>` +
        `${recipeData.course ? `<span class="recipe-header-chip" style="display:inline-block;padding:4px 14px;border-radius:50px;background:${colorAccent};color:#fff;font-family:${recipeFontCss};">Course: ${recipeData.course}</span>` : ''}` +
        `<span class="recipe-header-chip" style="display:inline-block;padding:4px 14px;border-radius:50px;background:${colorAccent};color:#fff;font-family:${recipeFontCss};">Cuisine: ${recipeData.cuisine || 'International'}</span>` +
        `${recipeData.calories ? `<span class="recipe-header-chip" style="display:inline-block;padding:4px 14px;border-radius:50px;background:${colorAccent};color:#fff;font-family:${recipeFontCss};">Calories: ${recipeData.calories}</span>` : ''}` +
        `</div></div></div>`;
      blocks.push(wpHtml(headerBlock));

      // ===== Recipe card BODY — single wp:html block =====
      // Rendering all body sections (Ingredients/Directions/Equipment/Nutrition/Notes)
      // inside ONE wp:html block prevents Gutenberg from re-serializing them into
      // wp-block-list / wp-block-group markup, which the WP theme then re-decorates
      // with bullets, numbers, and vertical gaps. V4 also avoids real ul/ol/li tags
      // in the card body so theme list CSS cannot misalign custom dots/numbers.
      // Version marker so we can confirm deployed function output: RECIPE-CARD-V4
      const sectionTitleStyle =
        `margin:0;padding:20px 32px 12px 32px;background:${colorBgLight};${cardSide}line-height:3em !important;font-family:${recipeFontCss};`;
      const sectionBodyStyle = (extra = '') =>
        `margin:0;padding:0 32px 24px 32px;background:${colorBgLight};${cardSide}border-bottom:1px solid ${colorBorder};${extra}`;
      const radiusStyleRaw = `border-bottom-left-radius:8px;border-bottom-right-radius:8px;`;
      const listReset = `margin:0;padding:0;display:flex;flex-direction:column;gap:0;`;
      const itemReset = `margin:0;padding:8px 0;border-bottom:1px solid ${colorBorder};display:flex;align-items:flex-start;gap:10px;line-height:2em !important;`;
      const itemTextStyle = `display:block;min-width:0;flex:1;line-height:2em !important;`;

      const renderRawList = (items: string[], ordered: boolean) => {
        const rows = items.map((inner, i) => {
          const aria = ordered ? ` aria-label="Step ${i + 1}"` : '';
          return `<div role="listitem"${aria} style="${itemReset}">${inner}</div>`;
        }).join('');
        return `<div role="list" style="${listReset}">${rows}</div>`;
      };

      const bodyParts: string[] = ['<!-- RECIPE-CARD-V4 -->'];

      // Ingredients
      {
        const groups = recipeData.ingredientGroups || [];
        const inner: string[] = [];
        for (const group of groups) {
          if (group?.heading) {
            inner.push(`<h3 style="margin:8px 0 0 0;font-weight:700;color:${colorAccent};line-height:3em !important;font-family:${recipeFontCss};">${group.heading}</h3>`);
          }
          const items = (group?.items || []).map((item: string) => `${dotSpan}<span style="${itemTextStyle}">${item}</span>`);
          if (items.length) inner.push(renderRawList(items, false));
        }
        bodyParts.push(
          `<h2 style="${sectionTitleStyle}"><span style="color:#E74C3C;margin-right:8px;">🥘</span>Ingredients</h2>` +
          `<div style="${sectionBodyStyle()}">${inner.join('')}</div>`
        );
      }

      // Directions
      {
        const items = (recipeData.instructions || []).map((inst: any) => `${stepCircleSpan(inst.step)}<span style="${itemTextStyle}">${stepLinesHtml(inst.text)}</span>`);
        const isLast = lastCardKey === 'instructions';
        bodyParts.push(
          `<h2 style="${sectionTitleStyle}"><span style="color:#3498DB;margin-right:8px;">👨‍🍳</span>Directions</h2>` +
          `<div style="${sectionBodyStyle(isLast ? radiusStyleRaw : '')}">${renderRawList(items, true)}</div>`
        );
      }

      // Equipment
      if (hasEquipment) {
        const items = (recipeData.equipment || []).map((item: string) => `${arrowSpan}<span style="${itemTextStyle}">${item}</span>`);
        const isLast = lastCardKey === 'equipment';
        bodyParts.push(
          `<h2 style="${sectionTitleStyle}"><span style="color:#E67E22;margin-right:8px;">🔧</span>Equipment</h2>` +
          `<div style="${sectionBodyStyle(isLast ? radiusStyleRaw : '')}">${renderRawList(items, false)}</div>`
        );
      }

      // Nutrition
      if (hasNutrition) {
        const isLast = lastCardKey === 'nutrition';
        bodyParts.push(
          `<h2 style="${sectionTitleStyle}"><span style="color:#27AE60;margin-right:8px;">📊</span>Nutrition Facts <span style="font-weight:400;font-size:0.8rem;color:${colorTextMuted};">(per serving)</span></h2>` +
          `<div style="${sectionBodyStyle(isLast ? radiusStyleRaw : '')}">${nutritionBodyHtml}</div>`
        );
      }

      // Notes
      if (hasNotes) {
        const isLast = lastCardKey === 'notes';
        const callout =
          `<div style="border-left:4px solid ${colorAccent};border-top-right-radius:6px;border-bottom-right-radius:6px;background:${colorAccentLight};padding:14px 18px;">${notesHtml}</div>`;
        bodyParts.push(
          `<h2 style="${sectionTitleStyle}"><span style="color:#9B59B6;margin-right:8px;">📝</span>Notes</h2>` +
          `<div style="${sectionBodyStyle(isLast ? radiusStyleRaw : '')}">${callout}</div>`
        );
      }

      // Each card section is its own native wp:html block (same markup, same look)
      // so the WP editor shows separate blocks and ad injectors get slots between them.
      blocks.push(wpHtml(bodyParts[0] + (bodyParts[1] || '')));
      for (const part of bodyParts.slice(2)) blocks.push(wpHtml(part));

      // -------- YouTube video (heading + body) --------
      if (youtubeContent) {
        const videoTitle = recipeData.title || topic;
        blocks.push(wpHeading(2, `<span style="margin-right:8px;"><svg style="width:24px;height:24px;vertical-align:middle;display:inline-block;" viewBox="0 0 24 24"><path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814z" fill="#FF0000"/><path d="M9.545 15.568V8.432L15.818 12z" fill="#fff"/></svg></span>Watch Video Of How ${videoTitle} Works`, `margin:32px 0 16px 0;`));
        blocks.push(wpHtml(`<div id="wprm-recipe-video" class="wprm-recipe-video" style="margin:0 0 32px 0;">${youtubeContent}</div>`));
      }

      // -------- Conclusion (prose) --------
      const conclusionPrompt = request.conclusionPrompt?.trim();
      if (conclusionPrompt) {
        const filledConclusionPrompt = conclusionPrompt.replace(/\{\{TOPIC\}\}/gi, topic).replace(/\{topic\}/gi, topic);
        const conclusionContent = (pre && typeof pre.conclusion === 'string' && wordCount(pre.conclusion) >= 60) ? pre.conclusion : (pre && (request as any).noLiveTopup) ? (() => { throw new Error('Conclusion too short and live top-up disabled for DeepInfra batch'); })() : await generateWithAI(filledConclusionPrompt);
        const cleanConclusion = conclusionContent.replace(/\*\*/g, '').replace(/\*/g, '').trim();
        blocks.push(wpProseBlocks(spreadParagraphs(cleanConclusion, 3, 4).join('\n\n')));
      }

      // -------- FAQ (heading + body) --------
      if (section2Content) {
        const foodName = (recipeData.title || topic)
          .replace(/\b(recipe|best|easy|simple|homemade|authentic|traditional|classic|perfect|ultimate|delicious)\b/gi, '')
          .replace(/\b\d{4}\b/g, '')
          .replace(/\s+/g, ' ')
          .trim();
        blocks.push(wpHeading(2, `❓ Frequently Asked Questions About ${foodName}`, `margin:48px 0 20px 0;`));
        blocks.push(wpHtml(section2Content));
      }

      const content = blocks.filter(Boolean).join('\n\n');
      const excerpt = (recipeData.description || blogContent.substring(0, 160)).replace(/\n/g, ' ').replace(/<[^>]*>/g, '').trim().substring(0, 160) + '...';

      return new Response(
        JSON.stringify({
          success: true,
          nameCorrection,
          title,
          content,
          excerpt,
          featuredImageUrl: recipeImageUrl || null,
          featuredImageDiag: (searchFeaturedImage as any)._lastImageDiag || null,
          products: [],
          tags: [],
          keywords: keywords || [],
          usage: tokenUsage,
          searloCalls: searloApiCalls,
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Check if this is a joke template — AI-only generation using the user's custom prompt
    if (templateType === 'joke') {
      console.log(`Generating joke post for "${topic}" via AI-only loop...`);
      const allJokes: JokeItem[] = [];
      const jokePromptRaw = (request.jokePrompt || '').trim() ||
        `Write exactly 50 ORIGINAL short jokes about {{TOPIC}}. Output ONLY a JSON array — no markdown, no commentary. EVERY item MUST be an object of the form {"setup":"...","punchline":"..."} with BOTH fields filled. Keep each joke under 280 chars total. Do not repeat any joke from earlier in this conversation. If you genuinely cannot produce 50 more unique jokes, return the JSON literal "DONE" instead.`;
      const filledPrompt = jokePromptRaw.replace(/\{\{TOPIC\}\}/g, topic).replace(/\{topic\}/g, topic);
      const messages: Array<{ role: string; content: string }> = [
        { role: 'system', content: `You are a joke writer. Always respond with EITHER a JSON array where every item is an object {"setup":"...","punchline":"..."} (both fields required), OR the literal text "DONE".` },
        { role: 'user', content: filledPrompt },
      ];
      const seen = new Set<string>();
      const startMs = Date.now();
      let lastRefusalRaw = '';
      const looksLikeRefusal = (s: string) => /\b(i can'?t|i cannot|i'?m unable|i am unable|as an ai|i won'?t|cannot help|can'?t help|not able to|against my|inappropriate|i apologize)\b/i.test(s);

      // Capped to 2 rounds + 100s wall-clock so a joke post always returns well under the 150s idle limit.
      for (let round = 1; round <= 2; round++) {
        if (Date.now() - startMs > 100000) break;

        // Round 1 gets up to 3 attempts (transient model refusals are common on edgy topics).
        // Round >= 2 still attempts once.
        const maxAttempts = round === 1 ? 3 : 1;
        let parsed: JokeItem[] | 'DONE' | null = null;
        let raw = '';
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          try { raw = await generateWithAIMessages(messages); }
          catch (e) { console.error(`Joke AI call failed (round ${round} attempt ${attempt}):`, (e as Error).message); raw = ''; }
          parsed = parseJokesResponse(raw);
          if (parsed !== null && parsed !== 'DONE') break;
          if (parsed === 'DONE') break;
          console.log(`Joke round ${round} attempt ${attempt} unparseable. Raw[0..300]: ${raw.slice(0, 300).replace(/\n/g, ' ')}`);
          if (looksLikeRefusal(raw)) lastRefusalRaw = raw;
          if (attempt < maxAttempts) await new Promise(r => setTimeout(r, 1000));
        }

        // Round 1 final fallback: explicit nudge if still unparseable.
        if (round === 1 && parsed === null) {
          const nudgeMessages = [
            ...messages,
            { role: 'user', content: 'Reply with the JSON array of joke objects only — no commentary, no refusal, no preamble. If you truly cannot, reply with the literal text DONE.' },
          ];
          try { raw = await generateWithAIMessages(nudgeMessages); } catch { raw = ''; }
          parsed = parseJokesResponse(raw);
          if (parsed === null) console.log(`Joke round 1 nudge unparseable. Raw[0..300]: ${raw.slice(0, 300).replace(/\n/g, ' ')}`);
          if (looksLikeRefusal(raw)) lastRefusalRaw = raw;
        }

        if (parsed === 'DONE' || parsed === null) break;
        let added = 0;
        for (const j of parsed) {
          const norm = normalizeJoke(j);
          if (!norm || seen.has(norm)) continue;
          seen.add(norm); allJokes.push(j); added++;
        }
        console.log(`Joke round ${round}: +${added} (total ${allJokes.length})`);
        if (added < 5 && round > 1) break;
        // If round 1 produced nothing usable, fail fast — outer bulk-generate retry handles it.
        if (round === 1 && allJokes.length === 0) break;
        // Early exit: round 1 typically returns 40-119 jokes — close enough to the 50 target. Skip round 2.
        if (round === 1 && allJokes.length >= 40) break;
        messages.push({ role: 'assistant', content: raw });
        messages.push({ role: 'user', content: `Write 50 MORE original jokes about ${topic}. Same JSON array format. If no more, return "DONE".` });
      }

      console.log(`Joke generation finished. Total jokes: ${allJokes.length}`);

      if (allJokes.length === 0) {
        const errMsg = lastRefusalRaw
          ? 'AI provider refused this topic. Try again or switch model (Claude/DeepSeek often comply).'
          : 'No jokes could be generated for this topic.';
        return new Response(JSON.stringify({ success: false, error: errMsg }),
          { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      }

      const content = renderJokesHtml(topic, allJokes, (request as any).fontFamily);
      const excerpt = `${allJokes.length} ${topic} jokes — vote your favorite!`;

      return new Response(JSON.stringify({
        success: true,
        nameCorrection,
        title,
        content,
        excerpt,
        featuredImageUrl: null,
        products: [],
        tags: [],
        keywords: keywords || [],
        usage: tokenUsage,
        searloCalls: searloApiCalls,
      }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    // Check if this is an infolist template
    if (templateType === 'infolist') {
      console.log('Generating info list article...');
      
      // Use the user's configured AI provider via generateWithAI

      const listItemCount = Math.min(itemCount || 10, 20);
      
      // Build the content generation prompt
      const infoContentPrompt = contentPrompt?.trim() || 
        `You are an expert content writer. Research and write a comprehensive, authoritative article about {{TOPIC}}.`;
      
      const introPromptFilled = (request.introPrompt?.trim() || 
        `Write an engaging 2-3 paragraph introduction for an article about {{TOPIC}}. Hook the reader, explain why this topic matters, and preview what they'll learn.`)
        .replace(/\{\{TOPIC\}\}/g, topic).replace(/\{topic\}/g, topic);

      const mainPrompt = `You are an expert content writer and researcher. Write a comprehensive, well-researched article about "${topic}".

${infoContentPrompt.replace(/\{\{TOPIC\}\}/g, topic).replace(/\{topic\}/g, topic)}

You MUST return ONLY a valid JSON object (no markdown, no code fences) with this exact structure:
{
  "items": [
    {
      "name": "Item Name",
      "websiteUrl": "https://example.com - the official website URL for this item",
      "description": "2-3 detailed paragraphs about this item. What it is, why it's notable, who it's best for.",
      "features": [
        {"label": "Key Feature 1", "value": "Description of this feature"},
        {"label": "Key Feature 2", "value": "Description of this feature"}
      ],
      "pricing": "Free / $X/month / One-time $X / etc.",
      "imageSearchQuery": "specific search query to find a screenshot or logo of this item"
    }
  ],
  "faqs": [
    {"question": "Common question about the topic?", "answer": "Detailed answer."}
  ]
}

Requirements:
- Include exactly ${listItemCount} items in the list
- Each item MUST include a "websiteUrl" field with the official website URL
- Each item should have 3-5 features
- Each description should be 100-200 words, detailed and informative
- Do NOT use any markdown formatting like ** or * in any text
- FAQs should have 5-7 questions
- Write in a ${tone} tone
- Make it more comprehensive and detailed than competing articles
- Include real, accurate information based on your knowledge`;

      // Live DeepInfra: name the items, then write them in small parallel groups so a post
      // finishes well inside the bulk per-post limit. Falls back to the single call.
      const infolistChunked = async (): Promise<string> => {
        let names: string[] = [];
        try { names = parseInfolistNames(await generateWithAI(infolistNamesPrompt(topic, listItemCount), true, undefined, undefined, true, 'article-names'), listItemCount); } catch (e) { console.warn('infolist names step failed:', e instanceof Error ? e.message : e); }
        if (names.length < Math.ceil(listItemCount / 2)) return await generateWithAI(mainPrompt, true, undefined, undefined, true, 'article');
        const groups = splitInfolistNames(names);
        const settled = await Promise.allSettled(groups.map((g, i) => generateWithAI(infolistChunkPrompt(mainPrompt, listItemCount, g, i === groups.length - 1), true, undefined, undefined, true, 'article')));
        const chunks = settled.map((r, i) => {
          if (r.status !== 'fulfilled') { console.warn(`infolist group ${i + 1} failed:`, r.reason instanceof Error ? r.reason.message : r.reason); return null; }
          try { return robustJsonParse(r.value); } catch { console.warn(`infolist group ${i + 1} unreadable`); return null; }
        });
        const merged = mergeInfolistChunks(chunks);
        console.log(`infolist live groups: ${groups.length} groups, items=${merged.items.length}/${listItemCount}, faqs=${merged.faqs.length}`);
        return JSON.stringify(merged);
      };

      // Run AI content generation + intro + featured image in parallel
      const customTopImageUrl = request.customTopImageUrl?.trim() || '';
      console.log(`infolist items: requested=${listItemCount} model=${currentModel || '(default)'} provider=${currentProvider}`);
      const infolistStartedAt = Date.now();
      const [mainResult, introContent, featuredImageUrl] = await Promise.all([
        currentProvider === 'deepinfra' ? infolistChunked() : generateWithAI(mainPrompt, true, undefined, undefined, true, 'article'),
        generateWithAI(introPromptFilled, false, undefined, undefined, false, 'intro'),
        customTopImageUrl ? overlayTitleOnImage(customTopImageUrl, topic) : generateFeaturedImage(topic),
      ]);

      // Robust JSON parsing with repair and retry
      function robustJsonParse(raw: string): any {
        let cleaned = raw.trim();
        // Remove markdown code fences
        cleaned = cleaned.replace(/```json\s*/gi, '').replace(/```\s*/g, '');
        // Remove control characters except newlines and tabs
        cleaned = cleaned.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');

        // Extract JSON object
        const jsonStart = cleaned.indexOf('{');
        const jsonEnd = cleaned.lastIndexOf('}');
        if (jsonStart === -1 || jsonEnd === -1 || jsonEnd <= jsonStart) {
          throw new Error('No JSON object found in response');
        }
        cleaned = cleaned.substring(jsonStart, jsonEnd + 1);

        // Repair trailing commas
        cleaned = cleaned.replace(/,\s*}/g, '}').replace(/,\s*]/g, ']');

        // Attempt to close unclosed braces/brackets
        let braceCount = 0, bracketCount = 0;
        for (const ch of cleaned) {
          if (ch === '{') braceCount++;
          if (ch === '}') braceCount--;
          if (ch === '[') bracketCount++;
          if (ch === ']') bracketCount--;
        }
        if (bracketCount > 0) cleaned += ']'.repeat(bracketCount);
        if (braceCount > 0) cleaned += '}'.repeat(braceCount);

        return JSON.parse(cleaned);
      }

      let parsed: any = {};
      try {
        parsed = robustJsonParse(mainResult);
      } catch (firstErr) {
        console.error('First parse attempt failed:', firstErr);
        console.error('Raw AI response (first 500 chars):', mainResult.substring(0, 500));

        // Retry with a simplified prompt
        console.log('Retrying infolist generation with simplified prompt...');
        try {
          const retryPrompt = `The following text was supposed to be a JSON object but had formatting errors. Please extract the data and return ONLY a valid JSON object with this structure: {"items": [{"name": "...", "websiteUrl": "...", "description": "...", "features": [{"label": "...", "value": "..."}], "pricing": "...", "imageSearchQuery": "..."}], "faqs": [{"question": "...", "answer": "..."}]}

Here is the malformed text to fix:
${mainResult.substring(0, 6000)}

Return ONLY the corrected JSON. No markdown, no code fences, no explanation.`;

          const retryResult = await generateWithAI(retryPrompt, true);
          parsed = robustJsonParse(retryResult);
          console.log('Retry parse succeeded!');
        } catch (retryErr) {
          console.error('Retry parse also failed:', retryErr);
          throw new Error('Failed to parse AI-generated content after retry. Please try again.');
        }
      }

      const items = parsed.items || [];
      const faqs = parsed.faqs || [];
      console.log(`infolist items: firstPass=${items.length}/${listItemCount}, faqs=${faqs.length}`);

      // Top-up policy (tightened to stay inside the 150s edge runtime budget):
      //   - skip entirely if first pass already returned >= 60% of requested items
      //   - allow at most 1 top-up round
      //   - skip if we've already spent > 90s on this infolist generation (soft budget)
      const topupThreshold = Math.ceil(listItemCount * 0.6);
      const SOFT_BUDGET_MS = 90000;
      let topupRounds = 0;
      const MAX_TOPUP_ROUNDS = 1;
      while (
        items.length < listItemCount &&
        items.length < topupThreshold &&
        topupRounds < MAX_TOPUP_ROUNDS &&
        (Date.now() - infolistStartedAt) < SOFT_BUDGET_MS
      ) {
        topupRounds++;
        const missing = listItemCount - items.length;
        const existingNames = items.map((it: any) => String(it?.name || '').trim()).filter(Boolean);
        const topupPrompt = `You previously returned ${items.length} items for an article about "${topic}". Return ONLY a valid JSON object (no markdown, no code fences) with this exact structure:
{
  "items": [
    {
      "name": "Item Name",
      "websiteUrl": "https://example.com",
      "description": "2-3 detailed paragraphs (100-200 words).",
      "features": [{"label": "Feature", "value": "Description"}],
      "pricing": "Free / $X/month / etc.",
      "imageSearchQuery": "specific search query"
    }
  ]
}

Requirements:
- Return EXACTLY ${missing} NEW items (do not repeat any of these names: ${existingNames.join(', ')})
- Each item must have 3-5 features and a websiteUrl
- No markdown formatting (no ** or *)
- Write in a ${tone} tone`;
        try {
          const topupRaw = await generateWithAI(topupPrompt, true, undefined, undefined, true);
          const topupParsed = robustJsonParse(topupRaw);
          const newItems = Array.isArray(topupParsed.items) ? topupParsed.items : [];
          const existingLower = new Set(existingNames.map((n: string) => n.toLowerCase()));
          const dedupedNew = newItems.filter((it: any) => {
            const n = String(it?.name || '').trim().toLowerCase();
            return n && !existingLower.has(n);
          });
          items.push(...dedupedNew.slice(0, missing));
          console.log(`infolist top-up round ${topupRounds}: added ${dedupedNew.length} new items, total=${items.length}/${listItemCount}, elapsed=${Date.now() - infolistStartedAt}ms`);
          if (dedupedNew.length === 0) break;
        } catch (topupErr) {
          console.warn(`infolist top-up round ${topupRounds} failed:`, topupErr);
          break;
        }
      }
      if (items.length < listItemCount && topupRounds === 0) {
        console.log(`infolist top-up skipped (firstPass=${items.length} >= threshold=${topupThreshold} OR elapsed=${Date.now() - infolistStartedAt}ms)`);
      }

      const minRequired = Math.max(5, Math.ceil(listItemCount / 2));
      if (items.length < minRequired) {
        throw new Error(`Info List too short: only ${items.length}/${listItemCount} items after top-ups (min required ${minRequired}).`);
      }
      console.log(`infolist items: final=${items.length}/${listItemCount}`);

      // Search images for each item (in parallel, max 5 concurrent)
      const imageResults: string[] = [];
      const batchSize = 5;
      for (let i = 0; i < items.length; i += batchSize) {
        const batch = items.slice(i, i + batchSize);
        const batchImages = await Promise.all(
          batch.map((item: any) => searchInfolistItemImage(String(item?.name || ''), topic, String(item?.websiteUrl || '')))
        );
        imageResults.push(...batchImages);
        if (i + batchSize < items.length) {
          await new Promise(resolve => setTimeout(resolve, 500));
        }
      }

      // Clean intro content - remove markdown and any headings
      const cleanIntro = introContent
        .replace(/\*\*/g, '').replace(/\*/g, '')
        .replace(/#{1,6}\s+[^\n]*/g, '') // Remove markdown headings
        .replace(/<h[1-6][^>]*>.*?<\/h[1-6]>/gi, '') // Remove HTML headings
        .split('\n\n').filter((p: string) => p.trim())
        .map((p: string) => `<p style="margin: 0 0 18px 0;">${p.trim()}</p>`)
        .join('\n');

      // Build Table of Contents
      const tocItems = items.map((item: any, i: number) => {
        const anchorId = `item-${i + 1}`;
        return `<li style="margin: 6px 0;"><a href="#${anchorId}" style="color: #57257D; text-decoration: none; font-size: 1rem;" onmouseover="this.style.textDecoration='underline'" onmouseout="this.style.textDecoration='none'">${i + 1}. ${item.name}</a></li>`;
      }).join('\n');

      const tocHtml = `
<div style="background: #f3edf8; border-left: 4px solid #57257D; border-radius: 8px; padding: 24px 28px; margin: 30px 0;">
  <h3 style="color: #57257D; margin: 0 0 14px 0; text-transform: uppercase; letter-spacing: 0.5px;">📋 Table of Contents</h3>
  <ol style="margin: 0; padding: 0; list-style: none;">
    ${tocItems}
  </ol>
</div>`;

      // Build item blocks
      const itemBlocks = items.map((item: any, i: number) => {
        const anchorId = `item-${i + 1}`;
        const imageUrl = imageResults[i] || '';
        const websiteUrl = item.websiteUrl || '';
        
        const featuresHtml = (item.features || []).map((f: any) => 
          `<li style="margin: 8px 0; line-height: 1.6;"><strong style="color: #1a202c;">${String(f.label).replace(/\*\*/g, '').replace(/\*/g, '')}:</strong> ${String(f.value).replace(/\*\*/g, '').replace(/\*/g, '')}</li>`
        ).join('\n');

        const imgTag = `<img src="${imageUrl}" alt="${item.name}" style="max-width: 60%; height: auto; border-radius: 6px; border: 1px solid #e2e8f0;" />`;
        const imageBlock = imageUrl ? `
  <div style="margin: 20px 0;">
    ${websiteUrl ? `<a href="${websiteUrl}" target="_blank" rel="noopener noreferrer">${imgTag}</a>` : imgTag}
  </div>` : '';

        const pricingBlock = item.pricing ? `
  <div style="display: inline-block; background: #f1f5f9; border-radius: 20px; padding: 6px 16px; margin: 16px 0 0 0; font-size: 0.9rem; color: #475569;">
    💰 <strong>Pricing:</strong> ${String(item.pricing).replace(/\*\*/g, '').replace(/\*/g, '')}
  </div>` : '';

        const descParagraphs = (item.description || '')
          .replace(/\*\*/g, '').replace(/\*/g, '')
          .split('\n\n').filter((p: string) => p.trim())
          .map((p: string) => `<p style="margin: 0 0 14px 0; color: #4a5568;">${p.trim()}</p>`)
          .join('\n');

        const titleText = `${i + 1}. ${item.name}`;
        const titleContent = websiteUrl 
          ? `<a href="${websiteUrl}" target="_blank" rel="noopener noreferrer" style="color: #1a202c; text-decoration: none;" onmouseover="this.style.textDecoration='underline'" onmouseout="this.style.textDecoration='none'">${titleText}</a>`
          : titleText;

        return `
<div id="${anchorId}" style="background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 28px 32px; margin: 24px 0;">
  <h3 style="color: #1a202c; margin: 0 0 16px 0;">${titleContent}</h3>
  ${imageBlock}
  <div style="margin: 16px 0;">
    ${descParagraphs}
  </div>
  ${featuresHtml ? `<ul style="margin: 16px 0; padding-left: 20px; list-style: disc;">\n${featuresHtml}\n</ul>` : ''}
  ${pricingBlock}
</div>`;
      }).join('\n');

      // Build FAQ section
      let faqHtml = '';
      const section2Prompt = request.section2Prompt?.trim();
      if (section2Prompt) {
        // Use custom FAQ prompt
        const filledFaq = section2Prompt.replace(/\{\{TOPIC\}\}/g, topic).replace(/\{topic\}/g, topic);
        const faqContent = await generateWithAI(filledFaq, false, undefined, undefined, false, 'faq');
        faqHtml = `
<div style="margin: 40px 0;">
  <h2 style="color: #1a202c; margin: 0 0 24px 0;">Frequently Asked Questions</h2>
  <div style="color: #4a5568;">${faqContent.replace(/\*\*/g, '').replace(/\*/g, '')}</div>
</div>`;
      } else if (faqs.length > 0) {
        const faqItems = faqs.map((faq: any) => `
  <div style="border-bottom: 1px solid #e2e8f0; padding: 18px 0;">
    <h4 style="color: #1a202c; margin: 0 0 10px 0;">${String(faq.question).replace(/\*\*/g, '').replace(/\*/g, '')}</h4>
    <p style="margin: 0; color: #4a5568;">${String(faq.answer).replace(/\*\*/g, '').replace(/\*/g, '')}</p>
  </div>`).join('\n');
        
        faqHtml = `
<div style="margin: 40px 0;">
  <h2 style="color: #1a202c; margin: 0 0 8px 0;">Frequently Asked Questions</h2>
  ${faqItems}
</div>`;
      }

      // Build conclusion
      let conclusionHtml = '';
      const conclusionPromptVal = request.conclusionPrompt?.trim();
      if (conclusionPromptVal) {
        const filledConclusion = conclusionPromptVal.replace(/\{\{TOPIC\}\}/g, topic).replace(/\{topic\}/g, topic);
        const conclusionContent = await generateWithAI(filledConclusion);
        conclusionHtml = `
<div style="margin: 40px 0 0 0;">
  <h2 style="color: #1a202c; margin: 0 0 16px 0;">Conclusion</h2>
  <div style="color: #4a5568;">${conclusionContent.replace(/\*\*/g, '').replace(/\*/g, '')}</div>
</div>`;
      }

      // Mobile styles
      const mobileStyles = `<style>
@media (max-width: 768px) {
  .infolist-item { padding: 20px 16px !important; }
}
</style>`;

      // Assemble final content
      const content = `${mobileStyles}
<div style="color: #2d3748;">
  ${cleanIntro}
  ${tocHtml}
  ${itemBlocks}
  ${faqHtml}
  ${conclusionHtml}
</div>`;

      const excerpt = introContent.substring(0, 160).replace(/\n/g, ' ').replace(/<[^>]*>/g, '').trim() + '...';

      console.log('Info list article generation complete!');
      console.log('Featured image URL:', featuredImageUrl || 'none found');

      return new Response(
        JSON.stringify({
          success: true,
          nameCorrection,
          title,
          content,
          excerpt,
          featuredImageUrl: featuredImageUrl || null,
          products: [],
          tags: [],
          keywords: keywords || [],
          usage: tokenUsage,
          searloCalls: searloApiCalls,
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Check if this is an article template (no products, just content)
    if (templateType === 'article') {
      console.log('Generating article content (two-phase for consistency)...');
      
      const articlePrompt = contentPrompt?.trim() || 
        `Write a comprehensive, informative blog article about {{TOPIC}}. Include an engaging introduction, well-organized body paragraphs with helpful information, and a thoughtful conclusion. Use clear headings to structure the content. Write in a ${tone} tone. Aim for 800-1200 words.`;
      
      // Clean AI content: strip markdown bold/italic and remove Sources: blocks
      function cleanAIContent(text: string): string {
        return text
          .replace(/\*\*\[\d+\]\*\*/g, '')       // **[1]**
          .replace(/\[\d+\]/g, '')                // [1], [2], [3]
          .replace(/\[source\]/gi, '')            // [source]
          .replace(/\*\*/g, '')
          .replace(/\*/g, '')
          .replace(/^\\#{1,6}\s+/gm, '')          // Escaped markdown headings like \###
          .replace(/\s*[—–-]+\s*$/gm, '')
          .replace(/\s*[—–-]+\s*(?=\n)/g, '')
          .replace(/Sources?:[\s\S]*$/gi, '')
          .replace(/Citations?:[\s\S]*$/gi, '')
          .replace(/References?:[\s\S]*$/gi, '')
          .replace(/https?:\/\/[^\s)<]+/g, '')    // Strip raw URLs
          .replace(/\n{3,}/g, '\n\n')
          .trim();
      }

      // Parse outline section names from a filled article prompt. Looks for an "Outline"
      // header (markdown or plain) followed by a numbered list, OR any contiguous numbered
      // list of short section names. Returns [] if nothing reliable found.
      function parseOutlineFromPrompt(prompt: string): string[] {
        if (!prompt) return [];
        const lines = prompt.split('\n');
        // Find "Outline" header
        let startIdx = -1;
        for (let i = 0; i < lines.length; i++) {
          if (/^\s*(?:#{1,6}\s+|\*\*)?\s*outline\b/i.test(lines[i])) { startIdx = i + 1; break; }
        }
        if (startIdx === -1) return [];
        const items: string[] = [];
        for (let i = startIdx; i < lines.length; i++) {
          const m = lines[i].match(/^\s*\d+[.)]\s+(.+?)\s*$/);
          if (m) {
            items.push(m[1].replace(/[*_`#]+/g, '').trim());
          } else if (items.length > 0 && lines[i].trim() === '') {
            // allow blank lines within list
            continue;
          } else if (items.length > 0) {
            break;
          }
        }
        return items.filter(s => s.length > 0 && s.length < 120);
      }

      // Post-process article body to: strip echoed outline, convert markdown headings to <h2>,
      // and inject missing H2s from the outline when AI left them out. Idempotent.
      function normalizeArticleHeadings(text: string, outlineHeadings?: string[]): string {
        if (!text) return text;
        let out = text;

        // 1) Strip echoed outline block: an "Outline" line + a contiguous numbered list.
        out = out.replace(
          /(^|\n)\s*(?:\\?#{1,6}\s*)?(?:\*\*)?\s*outline\s*(?:\*\*)?\s*:?\s*\n(?:\s*\d+[.)]\s+[^\n]+\n?)+/gi,
          '\n'
        );

        // 2) Convert markdown headings (any level) to <h2>.
        out = out.replace(/^\s*#{1,6}\s+(.+?)\s*#*\s*$/gm, (_m, title) => `<h2>${title.trim()}</h2>`);

        // 3) Strip stray escaped/leftover leading hashes.
        out = out.replace(/^\s*\\?#{1,6}\s*$/gm, '');

        // 4) If outline known and body has zero <h2>, inject them before each top-level block.
        const hasH2 = /<h2[\s>]/i.test(out);
        if (!hasH2 && outlineHeadings && outlineHeadings.length >= 2) {
          // Split into blocks by blank lines
          const blocks = out.split(/\n{2,}/).map(b => b.trim()).filter(Boolean);
          if (blocks.length >= outlineHeadings.length) {
            // Distribute blocks evenly across headings so multi-paragraph sections
            // are preserved (e.g. 12 blocks / 6 headings = 2 paragraphs each).
            const blocksPerHeading = Math.max(1, Math.round(blocks.length / outlineHeadings.length));
            const rebuilt: string[] = [];
            let cursor = 0;
            for (let i = 0; i < outlineHeadings.length; i++) {
              const isLast = i === outlineHeadings.length - 1;
              const slice = isLast ? blocks.slice(cursor) : blocks.slice(cursor, cursor + blocksPerHeading);
              cursor += slice.length;
              rebuilt.push(`<h2>${outlineHeadings[i]}</h2>\n\n${slice.join('\n\n')}`);
            }
            console.log(`Outline injection: blocks=${blocks.length} headings=${outlineHeadings.length} → ~${blocksPerHeading} paragraphs per section`);
            out = rebuilt.join('\n\n');
          }
        }


        return out.replace(/\n{3,}/g, '\n\n').trim();
      }


      // Helper: shared-pool read → returns { snippets: string, citations: string[] }
      // No longer buys its own search: every caller reads the single shared paid
      // query for this post (see ensureEvidencePool). Costs 0 extra credits.
      async function searloWebSearch(query: string, limit = 10): Promise<{ snippets: string; citations: string[] }> {
        if (!useResearch) {
          return { snippets: '', citations: [] };
        }
        const pool = await ensureEvidencePool(subjectHintFromQuery(query));
        if (!pool) return { snippets: '', citations: [] };
        const items = evidenceItemsFor(query, Math.max(limit, 12));
        if (items.length === 0) return { snippets: '', citations: [] };
        // Cap each snippet at 600 chars, dedupe by title+first-200 of snippet.
        const seen = new Set<string>();
        const kept: EvidenceItem[] = [];
        for (const r of items) {
          const capped = r.snippet.length > 600 ? r.snippet.slice(0, 600) + '…' : r.snippet;
          const dedupeKey = (r.title + '|' + capped.slice(0, 200)).toLowerCase().replace(/\s+/g, ' ').trim();
          if (dedupeKey && seen.has(dedupeKey)) continue;
          if (dedupeKey) seen.add(dedupeKey);
          kept.push({ ...r, snippet: capped });
        }
        const snippets = kept.map((r, i) =>
          `[${i + 1}] ${r.title}\n${r.snippet}\nSource: ${r.link}`
        ).join('\n\n');
        const citations = kept.map(r => r.link).filter(Boolean);
        console.log(`Evidence read (0 credits): "${query.substring(0, 70)}" → ${kept.length} results from the shared pool`);
        return { snippets, citations };
      }

      // Helper: data-critical call — Searlo web search + main-provider AI extraction.
      async function generateWithSearlo(prompt: string, _options?: { model?: string; searchDomainFilter?: string[]; searchRecencyFilter?: string }): Promise<string> {
        if (!useResearch) {
          console.log('Searlo data call skipped (useResearch=false), using AI directly');
          return generateWithAI(prompt, true, undefined, undefined, false, 'searlo-data');
        }
        try {
          // Use the prompt itself as the search query (truncated). This works well for short
          // factual prompts like "What is X's net worth in 2025?". For longer prompts, the
          // most salient terms still drive Searlo's ranking.
          const query = prompt.replace(/\s+/g, ' ').trim().slice(0, 300);
          console.log('Searlo data call, query:', query.substring(0, 120));
          const { snippets, citations } = await searloWebSearch(query, 10);
          if (!snippets) {
            console.log('Searlo returned no snippets, falling back to main provider for data call');
            return generateWithAI(prompt, true, undefined, undefined, false, 'searlo-data');
          }
          const extractionPrompt = `You are an expert research assistant. Use ONLY the web search evidence below to answer the user's request. Prefer authoritative sources (Wikipedia, official sites, well-known publications). Do not invent figures.

WEB SEARCH EVIDENCE:
${snippets}

USER REQUEST:
${prompt}

Answer concisely and factually, based strictly on the evidence above.`;
          return await generateWithAI(extractionPrompt, true, undefined, undefined, false, 'searlo-data');
        } catch (err) {
          console.error('Searlo data call error, falling back:', err);
          return generateWithAI(prompt, true, undefined, undefined, false, 'searlo-data');
        }
      }

      // ===== FREE research source: the subject's own Wikipedia article =====
      // Uses only the Wikimedia APIs (no Searlo credit, no AI call). Returns a
      // distilled block (lead + Early life + Personal life + Career) plus a
      // compact filmography list, or null when no matching person page exists.
      const WIKI_UA = 'CineNetWorthBot/1.0 (research; contact: editor@cinenetworth.com)';
      const WIKI_BLOCK_CAP = 3500;
      async function wikiApiJson(url: string, timeoutMs = 8000, retries = 2): Promise<any | null> {
        for (let attempt = 0; attempt <= retries; attempt++) {
          const ctl = new AbortController();
          const timer = setTimeout(() => ctl.abort(), timeoutMs);
          try {
            const r = await fetch(url, {
              signal: ctl.signal,
              headers: { 'User-Agent': WIKI_UA, 'Accept': 'application/json' },
            });
            clearTimeout(timer);
            if (r.status === 429 || r.status >= 500) throw new Error(`HTTP ${r.status}`);
            if (!r.ok) return null;
            return await r.json();
          } catch (e) {
            clearTimeout(timer);
            if (attempt === retries) {
              console.log(`Wiki research: request failed (${(e as Error)?.message}) ${url.slice(0, 110)}`);
              return null;
            }
            await new Promise((res) => setTimeout(res, 400 * (attempt + 1)));
          }
        }
        return null;
      }

      async function fetchWikipediaResearch(subject: string): Promise<{ url: string; text: string } | null> {
        const name = subject.trim();
        if (!name) return null;
        const t0 = Date.now();
        try {
          // 1) Resolve the page title (redirect-safe via the search API).
          const sJson = await wikiApiJson(
            `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(name)}&srlimit=3&format=json&origin=*`,
          );
          const hits: Array<{ title: string; snippet?: string }> = sJson?.query?.search || [];
          if (!hits.length) {
            console.log(`Wiki research: no page found for "${name}"`);
            return null;
          }
          // Fuzzy, accent-folded token match: "Emma Bugg" must still reach the
          // "Emma Bug" page, and a middle name in either direction is fine.
          const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
          const editDist = (a: string, b: string): number => {
            if (a === b) return 0;
            const m = a.length, n = b.length;
            if (Math.abs(m - n) > 2) return 3;
            const prev = new Array(n + 1); const cur = new Array(n + 1);
            for (let j = 0; j <= n; j++) prev[j] = j;
            for (let i = 1; i <= m; i++) {
              cur[0] = i;
              for (let j = 1; j <= n; j++) {
                cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
              }
              for (let j = 0; j <= n; j++) prev[j] = cur[j];
            }
            return prev[n];
          };
          const nameTokens = fold(name).split(' ').filter((t) => t.length > 2);
          const tokenNear = (tok: string, titleToks: string[]) =>
            titleToks.some((tt) => tt === tok || (Math.min(tt.length, tok.length) >= 4 && editDist(tt, tok) <= 1));
          const titleMatches = (title: string) => {
            const titleToks = fold(title).split(' ').filter(Boolean);
            if (!nameTokens.length || !titleToks.length) return false;
            const hitCount = nameTokens.filter((t) => tokenNear(t, titleToks)).length;
            // First and last typed token must both land; middle names may differ.
            const firstOk = tokenNear(nameTokens[0], titleToks);
            const lastOk = tokenNear(nameTokens[nameTokens.length - 1], titleToks);
            return firstOk && lastOk && hitCount >= Math.min(2, nameTokens.length);
          };
          const chosen = hits.find((h) => titleMatches(h.title)) || null;
          if (!chosen) {
            console.log(`Wiki research: top hits ("${hits.map((h) => h.title).join('", "')}") do not match "${name}", skipping`);
            return null;
          }
          const title = chosen.title;

          // 2) Full plaintext extract (free, tables excluded) + filmography HTML.
          const [eJson, pJson] = await Promise.all([
            wikiApiJson(
              `https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&exsectionformat=wiki&redirects=1&titles=${encodeURIComponent(title)}&format=json&origin=*`,
              8000,
              2,
            ),
            wikiApiJson(
              `https://en.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(title)}&prop=text&format=json&origin=*`,
              8000,
              1,
            ),
          ]);
          const pagesObj = eJson?.query?.pages || {};
          const extract: string = (Object.values(pagesObj)[0] as any)?.extract || '';
          if (!extract || extract.length < 200) {
            console.log(`Wiki research: empty/short extract for "${title}"`);
            return null;
          }

          // Person check: the article must open like a biography. No profession
          // whitelist — any "born <date>" / "is a/an <nationality> <noun>" lead
          // counts, so adult performers, authors and niche athletes pass too.
          const headRaw = extract.slice(0, 900);
          const head = headRaw.toLowerCase();
          const bioOpening = /\bborn\s+(?:on\s+)?(?:\d{1,2}\s+)?(january|february|march|april|may|june|july|august|september|october|november|december|\d{4})/i.test(headRaw)
            || /\b(?:is|was)\s+(?:an?|the)\s+[a-z-]+(?:\s+[a-z-]+){0,3}\s+(?:actor|actress|performer|model|singer|rapper|artist|author|writer|player|athlete|director|producer|comedian|dancer|musician|entrepreneur|businessperson|businessman|businesswoman|politician|chef|host|presenter|youtuber|influencer|personality|journalist|coach|wrestler|boxer|driver|streamer)\b/i.test(headRaw)
            || /\b(?:is|was)\s+(?:an?|the)\s+(?:american|british|canadian|australian|indian|nigerian|french|german|italian|spanish|mexican|brazilian|japanese|korean|chinese|russian|swedish|dutch|irish|scottish|filipino|pakistani|south african)\b/i.test(headRaw);
          const looksLikeWork = /\b(is|was) an? (?:\d{4} )?(film|movie|television series|tv series|album|song|novel|book|video game|game|show|franchise|company|brand|band)\b/i.test(headRaw)
            && !/\bborn\b/.test(head);
          if ((!bioOpening || looksLikeWork) && !subjectClass?.isFictional) {
            console.log(`Wiki research: "${title}" does not look like a person page, skipping`);
            return null;
          }

          // 3) Keep the lead plus the sections that carry usable ground truth.
          const WANTED = /^(early life|early life and (education|career)|life and career|personal life|relationships?|family|marriage|career|acting career|music career|education|philanthropy)\b/i;
          const sections = extract.split(/\n(?==+\s?[^=]+\s?=+\s*\n)/);
          const lead = (sections.shift() || '').trim();
          const keptSections: string[] = [];
          for (const sec of sections) {
            const m = sec.match(/^=+\s?([^=]+?)\s?=+\s*\n/);
            if (!m) continue;
            const heading = m[1].trim();
            if (!WANTED.test(heading)) continue;
            const body = sec.slice(m[0].length).replace(/\n{2,}/g, '\n').replace(/[ \t]+/g, ' ').trim();
            if (body.length < 60) continue;
            keptSections.push(`${heading}: ${body.slice(0, 1400)}`);
          }

          // 4) Filmography / discography rows from the rendered HTML tables & lists.
          const credits: string[] = [];
          const html: string = pJson?.parse?.text?.['*'] || '';
          if (html) {
            const scoped = html.length > 400_000 ? html.slice(0, 400_000) : html;
            const rows = scoped.match(/<tr[\s\S]{0,1500}?<\/tr>/gi) || [];
            for (const row of rows) {
              const cells = (row.match(/<t[dh][\s\S]*?<\/t[dh]>/gi) || []).map((c) =>
                c.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim(),
              ).filter(Boolean);
              if (cells.length < 2) continue;
              const year = cells.find((c) => /^(19|20)\d{2}(–|-|—)?((19|20)\d{2})?$/.test(c));
              if (!year) continue;
              const rest = cells.filter((c) => c !== year && c.length > 1 && c.length < 90);
              if (!rest.length) continue;
              const line = `${rest[0]} (${year})${rest[1] ? ` — ${rest[1]}` : ''}`;
              if (!credits.includes(line)) credits.push(line);
              if (credits.length >= 15) break;
            }
          }

          const parts: string[] = [lead.replace(/\n{2,}/g, '\n').trim()];
          if (keptSections.length) parts.push(keptSections.join('\n'));
          if (credits.length) parts.push(`Credits: ${credits.join('; ')}`);
          let text = parts.filter(Boolean).join('\n');
          if (text.length > WIKI_BLOCK_CAP) text = text.slice(0, WIKI_BLOCK_CAP);
          const url = `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`;
          console.log(`Wiki research: "${title}" → ${text.length}ch, ${keptSections.length} sections, ${credits.length} credits (${Date.now() - t0}ms)`);
          return { url, text };
        } catch (e) {
          console.log('Wiki research: failed:', (e as Error)?.message || e);
          return null;
        }
      }

      // Shared wrapper for the RESEARCH SOURCES block. Emitted as a SUFFIX (appended
      // after the instruction prompt) so the stable template + rules text forms an
      // identical leading prefix across posts and stays eligible for Mistral caching.
      function buildResearchSourcesBlock(blocks: string[]): string {
        if (!blocks.length) return '';
        return [
          '',
          '',
          '---',
          'WEB RESEARCH — use the following as your factual ground truth for the task above.',
          'Prefer facts that appear in multiple sources; when sources conflict, trust the encyclopedic source.',
          'Use the specific names, places, schools, family members and titles given below instead of vague wording.',
          'If a fact is missing, omit it rather than invent.',
          'Do NOT quote the sources verbatim and do NOT mention them.',
          '',
          'RESEARCH SOURCES:',
          blocks.join('\n\n'),
        ].join('\n');
      }

      // Helper: Gather top Searlo results for the topic, scrape each page's main text,
      // and return a formatted RESEARCH SOURCES block. Used to ground the main article
      // call for lesser-known subjects. Returns '' if Searlo unavailable or all fetches fail.
      async function gatherArticleResearch(subject: string): Promise<string> {
        if (batchMode === 'assemble' && typeof batchPrepared.research === 'string') {
          console.log('Batch assemble: reusing cached research block');
          return batchPrepared.research;
        }
        if (!useResearch) {
          console.log('Research: useResearch=false, skipping Searlo research gather');
          return '';
        }
        // Free, unmetered: start the Wikipedia lookup and the free biography-page
        // scrape immediately and let both run in parallel with the Searlo queries.
        const wikiPromise = fetchWikipediaResearch(subject).catch(() => null);
        const bioPagesPromise = fetchFreeBioPages(subject).catch(() => ({ block: '', hosts: [] as string[] }));
        const apiKey = Deno.env.get('SEARLO_API_KEY');
        if (!apiKey) {
          console.log('Research: SEARLO_API_KEY not set, using free sources only');
          const [wikiOnly, bioOnly] = await Promise.all([wikiPromise, bioPagesPromise]);
          const freeBlocks: string[] = [];
          if (wikiOnly) freeBlocks.push(`[1] ${wikiOnly.url} (HIGHEST TRUST — encyclopedic)\n${wikiOnly.text}`);
          if (bioOnly.block) freeBlocks.push(`[${freeBlocks.length + 1}] free biography sources (${bioOnly.hosts.join(', ')})\n${bioOnly.block.slice(0, 3000)}`);
          if (!freeBlocks.length) return '';
          return buildResearchSourcesBlock(freeBlocks);
        }
        const t0 = Date.now();
        try {
          const skipHosts = /(?:^|\.)(pinterest|facebook|instagram|tiktok|x\.com|twitter|amazon|ebay|reddit|quora)\.com$/i;
          // Reuse citations the bio cascade already gathered via Searlo. If we have
          // ≥3 non-social cached URLs, we can skip query #1 entirely (≈1 credit saved).
          // We still run the "wiki age born" query when no wikipedia URL is cached.
          const nonSocialCached = cachedResearchCitations.filter(u => {
            try {
              const h = new URL(u).hostname.replace(/^www\./, '');
              return !skipHosts.test(h);
            } catch { return false; }
          });
          const cachedWiki = nonSocialCached.some(u => /(^|\.)wikipedia\.org$/i.test((() => { try { return new URL(u).hostname; } catch { return ''; } })()));
          // The Wikipedia article is fetched directly (free), so when it resolves we
          // never need to spend a Searlo credit on the "wiki age born" query.
          const directWiki = await wikiPromise;
          const hasWiki = cachedWiki || !!directWiki;
          const skipQ1 = nonSocialCached.length >= 3;
          const queries: string[] = [];
          if (!skipQ1) queries.push(`"${subject}" net worth biography career`);
          if (!hasWiki) queries.push(`"${subject}" wiki age born`);
          if (directWiki) console.log('Research: direct Wikipedia article found, skipping the "wiki age born" Searlo query (≈1 credit saved)');
          if (skipQ1) console.log(`Research: reusing ${nonSocialCached.length} cached cascade citations, skipping broad query`);
          // Run sequentially with a small gap to avoid hammering Searlo rate-limits.
          const results: Array<{ citations: string[] }> = [];
          if (nonSocialCached.length > 0) {
            results.push({ citations: nonSocialCached } as any);
          }
          for (const q of queries) {
            try {
              const r = await searloWebSearch(q, 10);
              console.log(`Research: query "${q}" → ${r.citations?.length || 0} citations`);
              if (r.citations?.length) console.log(`Research: sample citation: ${r.citations[0]}`);
              results.push(r);
            } catch (e) {
              console.log(`Research: query "${q}" FAILED: ${(e as Error)?.message}`);
              results.push({ citations: [] } as any);
            }
            await new Promise((r) => setTimeout(r, 400));
          }
          const seen = new Set<string>();
          const urls: string[] = [];
          let filtered = 0;
          // Cap scraped pages at 4 when Wikipedia already occupies slot [1] so the
          // combined block never exceeds today's size.
          const maxScraped = directWiki ? 4 : 5;
          for (const r of results) {
            for (const link of (r.citations || [])) {
              try {
                const u = new URL(link);
                const host = u.hostname.replace(/^www\./, '');
                if (skipHosts.test(host)) { filtered++; continue; }
                // Already have the encyclopedic article — don't scrape it twice.
                if (directWiki && /(^|\.)wikipedia\.org$/i.test(host)) { filtered++; continue; }
                if (seen.has(u.href)) continue;
                seen.add(u.href);
                urls.push(u.href);
                if (urls.length >= maxScraped) break;
              } catch { /* ignore bad URL */ }
            }
            if (urls.length >= maxScraped) break;
          }
          console.log(`Research: ${urls.length} unique URLs (${filtered} filtered by host) for "${subject}"`);
          if (urls.length === 0) {
            if (directWiki) {
              console.log('Research: no scraped pages, using Wikipedia only');
              return buildResearchSourcesBlock([`[1] ${directWiki.url} (HIGHEST TRUST — encyclopedic)\n${directWiki.text}`]);
            }
            return '';
          }


          // Token-cost reduction: page text used to be cut at 3500 chars by POSITION,
          // which on celebrity sites means nav labels, category lists and cookie text
          // reach the model before the biography starts. distillPageText() keeps only
          // sentences that carry usable ground truth (subject name, money, years,
          // places, family/career words), so the same facts arrive in far fewer tokens.
          const PAGE_CAP = 2000;
          const TOTAL_CAP = 10000;
          const RELEVANT_RE = /(\$|€|£|million|billion|thousand|\b(19|20)\d{2}\b|net worth|salary|earn|income|born|birth|age\b|marri|wife|husband|spouse|partner|son|daughter|child|father|mother|parents|school|college|university|grew up|hometown|career|debut|starred|role|album|film|series|show|company|founded|owns|bought|purchas|house|mansion|car\b|estate|brand|endorse|deal|contract|award|nominat)/i;
          function distillPageText(text: string, subj: string): string {
            const subjTokens = subj.toLowerCase().split(/\s+/).filter(t => t.length > 2);
            // Split on sentence boundaries; keep it cheap (no lookbehind).
            const sentences = text.split(/(?<=[.!?])\s+/);
            const kept: string[] = [];
            let len = 0;
            for (const raw of sentences) {
              const s = raw.trim();
              if (s.length < 40 || s.length > 600) continue;          // nav fragments / junk blobs
              const words = s.split(/\s+/);
              if (words.length < 6) continue;
              // Boilerplate / navigation heuristics
              if (/(cookie|privacy policy|terms of|subscribe|newsletter|sign in|log in|all rights reserved|advertisement|read more|share this|follow us|comments? \(|related (posts|articles))/i.test(s)) continue;
              const lower = s.toLowerCase();
              const mentionsSubject = subjTokens.some(t => lower.includes(t));
              if (!mentionsSubject && !RELEVANT_RE.test(s)) continue;
              if (len + s.length > PAGE_CAP) break;
              kept.push(s);
              len += s.length + 1;
            }
            // If distillation found almost nothing (unusual markup), fall back to a
            // positional slice so research never silently disappears.
            if (len < 300) return text.slice(0, PAGE_CAP);
            return kept.join(' ');
          }
          const pages = await Promise.all(urls.map(async (u) => {
            const ts = Date.now();
            try {
              const ctl = new AbortController();
              const timer = setTimeout(() => ctl.abort(), 8000);
              const resp = await fetch(u, {
                signal: ctl.signal,
                headers: {
                  'User-Agent': 'Mozilla/5.0 (compatible; ResearchBot/1.0)',
                  'Accept': 'text/html,application/xhtml+xml',
                },
                redirect: 'follow',
              });
              clearTimeout(timer);
              if (!resp.ok) {
                console.log(`Research: HTTP ${resp.status} ${u} (${Date.now() - ts}ms)`);
                return null;
              }
              const rawHtml = await resp.text();
              // Cap raw HTML at 60KB BEFORE regex processing — keeps peak memory low
              // and avoids OOM on huge Wikipedia pages (some are 200KB+). The
              // extractor only needs the lead/infobox; everything else is wasted bytes.
              const html = rawHtml.length > 60_000 ? rawHtml.slice(0, 60_000) : rawHtml;
              const text = html
                .replace(/<script[\s\S]*?<\/script>/gi, ' ')
                .replace(/<style[\s\S]*?<\/style>/gi, ' ')
                .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
                .replace(/<header[\s\S]*?<\/header>/gi, ' ')
                .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
                .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
                .replace(/<[^>]+>/g, ' ')
                .replace(/&nbsp;/g, ' ')
                .replace(/&amp;/g, '&')
                .replace(/&lt;/g, '<')
                .replace(/&gt;/g, '>')
                .replace(/&#\d+;/g, ' ')
                .replace(/\s+/g, ' ')
                .trim();
              console.log(`Research: scraped ${text.length}ch (raw=${rawHtml.length}ch) ${u} (${Date.now() - ts}ms)`);
              if (text.length < 100) return null;
              // Keep a wider window here so the on-subject filter below still sees the
              // full page; distillation to PAGE_CAP happens when blocks are assembled.
              return { url: u, text: text.slice(0, 12000) };
            } catch (e) {
              console.log(`Research: fetch failed ${u} (${Date.now() - ts}ms):`, (e as Error)?.message || e);
              return null;
            }
          }));

          const allGood = pages.filter((p): p is { url: string; text: string } => !!p);

          // On-subject filter: keep only pages that actually mention the subject.
          // Accept if full "first last" phrase appears, OR each name token appears >=2 times.
          const subjLower = subject.toLowerCase();
          const subjTokens = subjLower.split(/\s+/).filter(t => t.length > 1);
          const phrase = subjTokens.join(' ');
          const isOnSubject = (text: string): boolean => {
            const lower = text.toLowerCase();
            if (subjTokens.length <= 1) return lower.includes(subjLower);
            if (lower.includes(phrase)) return true;
            return subjTokens.every(tok => {
              const re = new RegExp(`\\b${tok.replace(/[.*+?^${}()|[\]\\]/g, '\\\\$&')}\\b`, 'gi');
              return (lower.match(re) || []).length >= 2;
            });
          };
          const good = allGood.filter(p => {
            const ok = isOnSubject(p.text);
            if (!ok) console.log(`Research: dropped off-subject page ${p.url}`);
            return ok;
          });
          console.log(`Research: on-subject filter kept ${good.length}/${allGood.length} pages for "${subject}"`);
          const freeBio = await bioPagesPromise;
          if (good.length === 0 && !directWiki && !freeBio.block) {
            console.log(`Research: 0 on-subject pages, returning empty research block (${Date.now() - t0}ms)`);
            return '';
          }
          let total = 0;
          const blocks: string[] = [];
          // Wikipedia always takes slot [1] with a larger share of the same TOTAL_CAP;
          // the weakest scraped page falls off if space runs out. Block size unchanged.
          if (directWiki) {
            const wikiPiece = `[1] ${directWiki.url} (HIGHEST TRUST — encyclopedic)\n${directWiki.text}`;
            blocks.push(wikiPiece);
            total += wikiPiece.length;
          }
          // Free biography pages (IMDb and other page-one bio sources) come next:
          // higher trust than a random blog, no paid credit spent.
          if (freeBio.block) {
            const bioPiece = `[${blocks.length + 1}] free biography sources (${freeBio.hosts.join(', ')})\n${freeBio.block.slice(0, 2600)}`;
            if (total + bioPiece.length <= TOTAL_CAP) {
              blocks.push(bioPiece);
              total += bioPiece.length;
            }
          }
          for (let i = 0; i < good.length; i++) {
            const distilled = distillPageText(good[i].text, subject);
            const piece = `[${blocks.length + 1}] ${good[i].url}\n${distilled}`;
            if (total + piece.length > TOTAL_CAP) {
              const remaining = TOTAL_CAP - total;
              if (remaining > 400) blocks.push(piece.slice(0, remaining));
              break;
            }
            blocks.push(piece);
            total += piece.length;
          }
          console.log(`Research: injected ${blocks.length} sources${directWiki ? ' (incl. Wikipedia)' : ''}${freeBio.block ? ` (incl. free bios: ${freeBio.hosts.join(', ')})` : ''}, ${total}ch total (${Date.now() - t0}ms)`);
          return buildResearchSourcesBlock(blocks);
        } catch (err) {
          console.error('Research: gather failed:', err);
          return '';
        }
      }

      // ===== Subject classification: real person or fictional character? =====
      // Free (Wikipedia/Wikidata only) and runs before any paid lookup, so a
      // fictional subject never burns Searlo credits on a net-worth hunt.
      const classifyName = topic
        .replace(/\b(net\s*worth|networth|biography|bio|age|height|weight|wiki|wikipedia|salary|income|career|lifestyle)\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim() || topic;
      let subjectClass: SubjectClass = { isFictional: false, hasRecord: false, confidence: 0 };
      if (batchMode === 'assemble' && batchPrepared.subjectClass) {
        subjectClass = batchPrepared.subjectClass;
        console.log('Batch assemble: reusing cached subject classification');
      } else {
        subjectClass = await classifySubject(classifyName);
        if (batchMode === 'prepare') batchPrepared.subjectClass = subjectClass;
      }
      const fictionalRule = subjectClass.isFictional ? buildFictionalRule(classifyName, subjectClass) : '';
      // Lesser-known REAL person with no encyclopedia record: allow the extra
      // targeted paid searches the "scrape Google" toggle exists for.
      if (useResearch && !subjectClass.isFictional && !subjectClass.hasRecord) {
        unlockThinSubjectBudget('no encyclopedia record');
      }

      const headingPrompt = request.headingPrompt?.trim();
      let headingFigure = '';
      let lastNetWorthCandidateCount = 0;

      // Focused net-worth lookup: clean topic-based Searlo queries + on-subject filter + median.

      async function extractNetWorthFromTopic(topicName: string): Promise<string> {
        if (batchMode === 'assemble' && typeof batchPrepared.headingFigure === 'string') {
          return batchPrepared.headingFigure;
        }
        if (!useResearch) return '';
        const t = topicName.trim();
        if (!t) return '';
        const tLower = t.toLowerCase();
        const tokens = tLower.split(/\s+/).filter(Boolean);
        const firstTok = tokens[0] || '';
        const lastTok = tokens[tokens.length - 1] || '';

        const queries = [
          `"${t}" net worth 2025`,
          `"${t}" net worth site:celebritynetworth.com OR site:wikipedia.org OR site:forbes.com OR site:thethings.com OR site:wealthypersons.com OR site:idolnetworth.com`,
          `"${t}" worth`,
        ];

        async function runRound(qs: string[]): Promise<{ snippets: string; citations: string[] }> {
          const results = await Promise.all(qs.map(q => searloWebSearch(q, 10)));
          const seen = new Set<string>();
          const merged: string[] = [];
          const cites: string[] = [];
          for (const r of results) {
            // Split combined snippets back into per-result blocks
            const blocks = (r.snippets || '').split(/\n\n(?=\[\d+\])/).filter(Boolean);
            for (let i = 0; i < blocks.length; i++) {
              const block = blocks[i];
              const url = r.citations[i] || '';
              const key = url || block.slice(0, 80);
              if (seen.has(key)) continue;
              const lower = block.toLowerCase();
              // Keep only on-subject blocks (must mention both first AND last name token, or full name)
              const onSubject = lower.includes(tLower)
                || (firstTok && lastTok && firstTok !== lastTok && lower.includes(firstTok) && lower.includes(lastTok));
              if (!onSubject) continue;
              seen.add(key);
              merged.push(block);
              if (url) cites.push(url);
            }
          }
          return { snippets: merged.slice(0, 20).join('\n\n'), citations: cites };
        }

        // Round 1: try the broad query first; only fire the trusted-host site: query
        // if R1a didn't already surface a trusted-host figure. Saves ~0.5 Searlo call/post
        // on popular subjects where celebritynetworth/forbes/wikipedia ranks naturally.
        const TRUSTED_HOST_RE_FOR_SKIP = /(celebritynetworth|wikipedia|forbes|wealthypersons|idolnetworth|thethings)\.(?:com|org)/i;
        let { snippets, citations } = await runRound([queries[0]]);
        const hasTrustedAlready = TRUSTED_HOST_RE_FOR_SKIP.test(snippets) || citations.some(c => TRUSTED_HOST_RE_FOR_SKIP.test(c));
        if (!hasTrustedAlready) {
          const r2 = await runRound([queries[1]]);
          // Merge results from queries[1] into the R1 set
          if (r2.snippets) {
            const blocksA = (snippets || '').split(/\n\n(?=\[\d+\])/).filter(Boolean);
            const blocksB = r2.snippets.split(/\n\n(?=\[\d+\])/).filter(Boolean);
            snippets = [...blocksA, ...blocksB].join('\n\n');
            citations = [...citations, ...r2.citations];
          }
        } else {
          console.log('Net worth lookup R1: trusted-host figure already in queries[0], skipping queries[1]');
        }
        console.log(`Net worth lookup R1: on-subject snippets=${snippets ? snippets.split(/\n\n(?=\[\d+\])/).length : 0}, cites=${citations.length}`);
        if (!snippets) {
          // Round 2: broader fallback
          ({ snippets, citations } = await runRound([queries[2]]));
          console.log(`Net worth lookup R2: on-subject snippets=${snippets ? snippets.split(/\n\n(?=\[\d+\])/).length : 0}`);
        }
        if (!snippets) return '';

        const extractionPrompt = `You are a fact extractor. Use ONLY the web evidence below. The subject is: "${t}".

WEB EVIDENCE:
${snippets}

TASK:
1. List every distinct net worth dollar figure that is explicitly attributed to "${t}" (NOT to other people mentioned in the snippets). Format EXACTLY: "$X (Million|Billion|Thousand) — <source-host>" where <source-host> is the domain of the source (e.g. celebritynetworth.com, forbes.com, wikipedia.org). One per line.
2. Then on a final line output: FINAL: $X Million  (or Billion / Thousand / exact dollars)
3. Prefer figures from authoritative sources (celebritynetworth.com, wikipedia.org, forbes.com, wealthypersons.com, idolnetworth.com, thethings.com) over random blogs. If multiple authoritative sources agree, use their median.
4. If a range like "$1.5–$3 million" is given, use the midpoint ($2 million).
5. If ZERO figures are attributable to "${t}" in the evidence, output exactly: FINAL: NONE
6. Do NOT speculate. Do NOT use figures from snippets that are about other people.`;

        const raw = await generateWithAI(extractionPrompt, true, undefined, undefined, false, 'networth-extract');
        const text = (raw || '').replace(/\r/g, '');
        const m = text.match(/FINAL:\s*([^\n]+)/i);
        if (!m) return '';
        const finalLine = m[1].trim();
        if (/^none$/i.test(finalLine)) {
          console.log('Net worth extractor: no on-subject figure found, returning NONE');
          return '';
        }
        // Pull just the dollar amount
        const fig = finalLine.match(/\$[\d.,]+\s*(?:million|billion|thousand|k|m|b)?/i);
        let picked = rollUpMoneyUnits((fig ? fig[0] : finalLine).replace(/\bk\b/i, 'Thousand').replace(/\bm\b/i, 'Million').replace(/\bb\b/i, 'Billion'));
        console.log(`Net worth extractor candidates:\n${text.substring(0, 600)}`);
        console.log(`Net worth extractor picked (pre-sanity): ${picked}`);

        // Trusted-source bias: parse listed "$X ... — host" lines, group by trusted vs not.
        // If any trusted-source figures exist, replace `picked` with the median of THAT group.
        const TRUSTED_HOSTS = [
          'celebritynetworth.com',
          'wikipedia.org',
          'forbes.com',
          'wealthypersons.com',
          'idolnetworth.com',
          'thethings.com',
        ];
        try {
          const figureToUsdLocal = (s: string): number | null => {
            const mm = s.match(/\$\s*([\d,]+(?:\.\d+)?)\s*(million|billion|thousand|k|m|b)?/i);
            if (!mm) return null;
            const n = parseFloat(mm[1].replace(/,/g, ''));
            if (!isFinite(n) || n <= 0) return null;
            const u = (mm[2] || '').toLowerCase();
            const mult = u.startsWith('b') ? 1e9 : u.startsWith('m') ? 1e6 : (u.startsWith('t') || u.startsWith('k')) ? 1e3 : 1;
            return n * mult;
          };
          const formatUsdLocal = (v: number): string => {
            if (v >= 1e9) return `$${+(v / 1e9).toFixed(2)} Billion`;
            if (v >= 1e6) return `$${+(v / 1e6).toFixed(2)} Million`;
            if (v >= 1e3) return `$${+(v / 1e3).toFixed(2)} Thousand`;
            return `$${Math.round(v)}`;
          };
          // Match lines like: $600 Million — celebritynetworth.com
          const lineRe = /(\$\s*[\d,]+(?:\.\d+)?\s*(?:million|billion|thousand|k|m|b)?)\s*[—–\-]\s*([a-z0-9.\-]+\.(?:com|org|net|io|co|tv|us|uk))/gi;
          const trustedUsds: number[] = [];
          for (const lm of text.matchAll(lineRe)) {
            const host = (lm[2] || '').toLowerCase();
            if (!TRUSTED_HOSTS.some(h => host.endsWith(h))) continue;
            const usd = figureToUsdLocal(lm[1]);
            if (usd) trustedUsds.push(usd);
          }
          if (trustedUsds.length >= 1) {
            const sorted = [...trustedUsds].sort((a, b) => a - b);
            const mid = Math.floor(sorted.length / 2);
            const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
            // Prefer the MAX of trusted figures when they cluster within 2x (most
            // celebrity-net-worth queries want the headline flagship figure).
            const max = sorted[sorted.length - 1];
            const useFigure = (max <= median * 2) ? max : median;
            const replaced = formatUsdLocal(useFigure);
            const pickedUsd = figureToUsdLocal(picked) || 0;
            console.log(`Net worth trusted-source bias: trusted=${trustedUsds.length} median=${formatUsdLocal(median)} max=${formatUsdLocal(max)} → using ${replaced} (was ${picked})`);
            if (pickedUsd !== useFigure) picked = replaced;
          } else {
            console.log('Net worth trusted-source bias: no trusted-host figures found, keeping median path');
          }
        } catch (e) {
          console.log('Trusted-source bias error:', e instanceof Error ? e.message : e);
        }

        // Sanity check: parse ALL candidate figures from the LLM's listing and
        // compute a deterministic median. If picked is an outlier (>3x median)
        // and >=2 other candidates cluster near the median (within 2x), prefer
        // the median. Also cap picked at 5x the minimum candidate.
        try {
          const figureToUsd = (s: string): number | null => {
            const m = s.match(/\$\s*([\d,]+(?:\.\d+)?)\s*(million|billion|thousand|k|m|b)?/i);
            if (!m) return null;
            const n = parseFloat(m[1].replace(/,/g, ''));
            if (!isFinite(n) || n <= 0) return null;
            const unit = (m[2] || '').toLowerCase();
            const mult = unit.startsWith('b') ? 1e9 : unit.startsWith('m') ? 1e6 : (unit.startsWith('t') || unit.startsWith('k')) ? 1e3 : 1;
            return n * mult;
          };
          const all = Array.from(text.matchAll(/\$[\d,]+(?:\.\d+)?\s*(?:million|billion|thousand|k|m|b)?/gi)).map(m => m[0]);
          let usds = all.map(figureToUsd).filter((n): n is number => n !== null);
          // Drop thousand-scale scrape artefacts once any candidate is
          // million/billion-scale — otherwise the min-multiple cap drags a
          // genuine billion-dollar figure down to a stray "$500 thousand".
          if (usds.some(v => v >= 1_000_000)) usds = usds.filter(v => v >= 1_000_000);
          lastNetWorthCandidateCount = usds.length;


          // Skip the final line's figure itself appearing once — but ratios still hold either way.
          if (usds.length >= 3) {
            const sorted = [...usds].sort((a, b) => a - b);
            const mid = Math.floor(sorted.length / 2);
            const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
            const min = sorted[0];
            const pickedUsd = figureToUsd(picked) || 0;
            const formatUsd = (v: number): string => {
              if (v >= 1e9) return `$${+(v / 1e9).toFixed(2)} Billion`;
              if (v >= 1e6) return `$${+(v / 1e6).toFixed(2)} Million`;
              if (v >= 1e3) return `$${+(v / 1e3).toFixed(2)} Thousand`;
              return `$${Math.round(v)}`;
            };
            console.log(`Net worth sanity: candidates=${usds.length} median=${formatUsd(median)} min=${formatUsd(min)} picked=${formatUsd(pickedUsd)}`);
            if (pickedUsd > 0 && median > 0) {
              const nearMedian = usds.filter(v => v <= median * 2 && v >= median / 2).length;
              const isOutlier = pickedUsd > median * 3 && nearMedian >= 2;
              const exceedsMinCap = pickedUsd > min * 5;
              if (isOutlier || exceedsMinCap) {
                const replaced = formatUsd(median);
                console.log(`Net worth sanity: REJECTED outlier picked=${formatUsd(pickedUsd)} (outlier=${isOutlier}, exceedsMinCap=${exceedsMinCap}) → using median=${replaced}`);
                picked = replaced;
              }
            }
          }
        } catch (e) {
          console.log('Net worth sanity check error:', e instanceof Error ? e.message : e);
        }

        console.log(`Net worth extractor picked (final): ${picked}`);
        return picked;
      }

      // Detects junk/empty values returned by extractors (e.g. "$0", "unknown", "n/a").
      const isJunkFigure = (s: string): boolean => {
        const v = (s || '').trim().toLowerCase();
        if (!v) return true;
        if (/^(unknown|n\/a|na|none|null|tbd|undisclosed)$/i.test(v)) return true;
        // "$0", "$0.00", "$0 million" etc.
        if (/\$\s*0+(\.0+)?\s*(million|billion|thousand|k|m|b)?\s*$/i.test(v)) return true;
        // bare small number with no unit (e.g. "$500" or "500")
        const bare = v.match(/^\$?\s*([\d,]+(?:\.\d+)?)\s*$/);
        if (bare && parseFloat(bare[1].replace(/,/g, '')) < 1000) return true;
        return false;
      };
      // Stricter variant for an actor's own figure: a working screen actor is
      // never worth a few hundred thousand dollars, so a thousand-scale value is
      // a scrape artefact, not a figure.
      const isJunkActorFigure = (s: string): boolean => {
        if (isJunkFigure(s)) return true;
        const v = (s || '').toLowerCase();
        if (/\bthousand\b|\$\s*[\d.,]+\s*k\b/.test(v)) return true;
        const m = v.match(/\$\s*([\d.,]+)\s*(million|billion)?/);
        if (!m) return true;
        const n = parseFloat(m[1].replace(/,/g, ''));
        const mult = (m[2] || '').startsWith('b') ? 1e9 : (m[2] || '').startsWith('m') ? 1e6 : 1;
        if (!isFinite(n) || n * mult < 1_000_000) return true;
        return false;
      };

      // For unknown / weakly sourced subjects pick deterministically from a
      // fixed 6-value pool so the same subject always maps to the same value.
      const UNKNOWN_NET_WORTH_POOL = ['$500K', '$600K', '$700K', '$800K', '$900K', '$1 Million'];
      const pickFallbackNetWorth = (t: string): string => {
        const norm = (t || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
        let h = 0;
        for (let i = 0; i < norm.length; i++) h = ((h << 5) - h + norm.charCodeAt(i)) | 0;
        const idx = Math.abs(h) % UNKNOWN_NET_WORTH_POOL.length;
        return UNKNOWN_NET_WORTH_POOL[idx];
      };

      // Pretty-format raw dollar values like "$1000000" -> "$1 Million".
      const prettyFormatRawDollars = (s: string): string => {
        return s.replace(/\$\s*(\d{4,})(?!\s*(?:million|billion|thousand|k|m|b))\b/gi, (_m, n) => {
          const v = parseInt(n, 10);
          if (!isFinite(v) || v <= 0) return _m;
          if (v >= 1e9) return `$${+(v / 1e9).toFixed(2)} Billion`;
          if (v >= 1e6) return `$${+(v / 1e6).toFixed(2)} Million`;
          if (v >= 1e3) return `$${+(v / 1e3).toFixed(0)} Thousand`;
          return `$${v}`;
        });
      };

      // Collapse repeated segments inside a net-worth range, e.g.
      // "$500k – $500k – $1 Million" -> "$500k – $1 Million"
      // "$500k – $500k – $500k – $1 Million" -> "$500k – $1 Million"
      // Works on en-dash, em-dash, hyphen, and the word "to" as separators.
      const dedupeWorthRange = (s: string): string => {
        if (!s) return s;
        let out = s.replace(/\s+/g, ' ').trim();
        // Repeatedly collapse "<X> SEP <X>" into "<X>" (X = dollar token).
        const SEP = '\\s*(?:–|—|-|to)\\s*';
        const TOK = '\\$\\s*[\\d.,]+\\s*(?:million|billion|thousand|k|m|b)?';
        const dupRe = new RegExp(`(${TOK})${SEP}\\1(?=${SEP}|\\s|$)`, 'gi');
        let prev = '';
        let guard = 0;
        while (prev !== out && guard++ < 5) {
          prev = out;
          out = out.replace(dupRe, '$1');
        }
        return out;
      };

      // ===== Shared (memoised) research block =====
      // The research gather is kicked off lazily and reused: the net-worth step
      // may need it to read a figure out of the sources we already paid for, and
      // the writer prompts need it right after. Never gathered twice.
      let researchBlockPromise: Promise<string> | null = null;
      const getResearchBlock = (): Promise<string> => {
        if (!researchBlockPromise) {
          const researchSubject = topic
            .replace(/\b(net\s*worth|biography|bio|age|height|weight|wiki|salary|income|career|lifestyle)\b/gi, '')
            .replace(/\s+/g, ' ')
            .trim() || topic;
          console.log('Research: handler reached for topic=', topic);
          const p = gatherArticleResearch(researchSubject).then((r) => {
            if (batchMode === 'prepare') batchPrepared.research = r;
            return r;
          });
          const timeoutP = new Promise<string>((resolve) => setTimeout(() => {
            console.log('Research: 28s budget exceeded, proceeding without');
            resolve('');
          }, 28000));
          researchBlockPromise = Promise.race([p, timeoutP]);
        }
        return researchBlockPromise;
      };

      // Read a net-worth figure out of research text we already have (free).
      // Only sentences that mention this subject (or are clearly about them) AND
      // state a net worth are considered; the median candidate wins.
      const extractNetWorthFromResearchText = (text: string, name: string, minUsd = 10_000, preferMax = false): string => {
        if (!text || !name) return '';
        const nm = name.toLowerCase().trim();
        const toks = nm.split(/\s+/).filter(t => t.length > 2);
        const first = toks[0] || '';
        const last = toks[toks.length - 1] || '';
        const sentences = text.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/);
        const AMT = /\$\s*([\d.,]+)\s*(billion|million|thousand|k|b|m)\b/gi;
        const vals: Array<{ usd: number; raw: string }> = [];
        for (const s of sentences) {
          const low = s.toLowerCase();
          if (!/net\s*worth|worth (?:an )?estimated|fortune (?:is|of)/.test(low)) continue;
          const onSubject = low.includes(nm)
            || (first && last && first !== last && low.includes(first) && low.includes(last));
          if (!onSubject) continue;
          AMT.lastIndex = 0;
          let m: RegExpExecArray | null;
          while ((m = AMT.exec(s)) !== null) {
            const n = parseFloat(m[1].replace(/,/g, ''));
            if (!isFinite(n) || n <= 0) continue;
            const u = (m[2] || '').toLowerCase();
            const mult = u.startsWith('b') ? 1e9 : u.startsWith('m') ? 1e6 : 1e3;
            const usd = n * mult;
            if (usd < minUsd) continue;
            const unit = u.startsWith('b') ? 'Billion' : u.startsWith('m') ? 'Million' : 'Thousand';
            vals.push({ usd, raw: formatUsdFigure(usd) || `$${+n.toFixed(2)} ${unit}` });
          }
        }
        if (vals.length === 0) return '';
        vals.sort((a, b) => a.usd - b.usd);
        // Scrape artefact guard: when any source reports a million/billion-scale
        // figure for this subject, thousand-scale candidates are junk lines from
        // unrelated snippets — drop them before choosing.
        let pool = vals;
        if (vals.some(v => v.usd >= 1_000_000)) {
          const big = vals.filter(v => v.usd >= 1_000_000);
          if (big.length) pool = big;
        }
        const pick = preferMax ? pool[pool.length - 1] : pool[Math.floor((pool.length - 1) / 2)];
        console.log(`Net worth from research text: ${pick.raw} (from ${pool.length}/${vals.length} candidate${vals.length === 1 ? '' : 's'}${preferMax ? ', preferMax' : ''})`);
        return pick.raw;
      };

      // Rich-list / billionaire signal from free evidence about this subject.
      // When present, the subject is definitely not an obscure person, so the
      // placeholder pool must never be used and a thousand-scale figure is junk.
      const richListSignal = (text: string, name: string): boolean => {
        if (!text || !name) return false;
        const low = text.toLowerCase();
        const last = name.toLowerCase().split(/\s+/).filter(Boolean).pop() || '';
        if (last && !low.includes(last)) return false;
        return /\bbillionaire\b|forbes\.com\/profile|real\s*time\s*net\s*worth|world'?s billionaires|bloomberg billionaires|richest\s+(?:people|person)/.test(low);
      };


      let isUnknownNetWorth = false;
      let netWorthSource = 'none';
      if (subjectClass.isFictional) {
        console.log(`PHASE 1 skipped: "${classifyName}" is a fictional character — no net-worth lookup, no heading figure.`);
        // The character has no money of its own. If we know the actor who plays
        // them, resolve THAT person's net worth (free research first, paid only
        // when credits remain) and label it clearly as the actor's figure.
        const actor = (subjectClass.portrayedBy || '').trim();
        if (actor && batchMode !== 'prepare') {
          try {
            // The figure must come from research about the ACTOR, never out of the
            // character's research text (that is where "$900K" style artefacts came
            // from). Free sources first: the actor's encyclopedia article plus free
            // Bing/DDG snippets for "<actor> net worth".
            let actorText = '';
            const [wikiActor, freeSnips] = await Promise.all([
              fetchWikipediaResearch(actor).catch(() => null),
              freeNetWorthSnippets(actor).catch(() => ''),
            ]);
            actorText = `${wikiActor?.text || ''}\n${freeSnips}`.trim();
            let af = extractNetWorthFromResearchText(actorText, actor, 1_000_000);
            if (isJunkActorFigure(af)) af = '';
            if (!af && !searloCreditsExhausted && searloBudgetLeft()) {
              try { af = await extractNetWorthFromTopic(`${actor} net worth`); } catch { af = ''; }
              if (isJunkActorFigure(af)) af = '';
            }
            if (af) {
              subjectClass.actorNetWorth = dedupeWorthRange(prettyFormatRawDollars(cleanAIContent(af)));
              console.log(`Fictional subject: actor "${actor}" net worth resolved as ${subjectClass.actorNetWorth}`);
            } else {
              console.log(`Fictional subject: no net worth found for actor "${actor}" — row omitted`);
            }
          } catch (err) {
            console.log('Actor net worth lookup failed:', err instanceof Error ? err.message : err);
          }
        }
      }
      if (headingPrompt && !subjectClass.isFictional) {
        const filledHeading = headingPrompt
          .replace(/\{\{TOPIC\}\}/g, topic)
          .replace(/\{topic\}/g, topic);

        const parseUsd = (s: string): number => {
          const m = (s || '').match(/\$\s*([\d,]+(?:\.\d+)?)\s*(million|billion|thousand|k|m|b)?/i);
          if (!m) return 0;
          const n = parseFloat(m[1].replace(/,/g, ''));
          if (!isFinite(n) || n <= 0) return 0;
          const u = (m[2] || '').toLowerCase();
          const mult = u.startsWith('b') ? 1e9 : u.startsWith('m') ? 1e6 : (u.startsWith('t') || u.startsWith('k')) ? 1e3 : 1;
          return n * mult;
        };

        let figure = '';

        // ===== STEP 1 (FREE, ALWAYS FIRST) =====
        // Read the figure out of the Google + Wikipedia research we already
        // gather for the article. No paid search call, no extra cost.
        console.log('PHASE 1: STEP 1 (free) reading net worth from research text for:', classifyName);
        try {
          const rb = await getResearchBlock();
          const fromResearch = extractNetWorthFromResearchText(rb, classifyName);
          if (fromResearch && !isJunkFigure(fromResearch)) {
            figure = fromResearch;
            netWorthSource = 'research-text';
            console.log(`PHASE 1: figure taken from FREE research text: ${figure}`);
          } else {
            console.log('PHASE 1: free research text produced no usable figure → trying paid search');
          }
        } catch (err) {
          console.log('Research-text net worth pass failed:', err instanceof Error ? err.message : err);
        }

        // ===== STEP 1b (FREE) — dedicated "<name> net worth" web pass =====
        // Wikipedia articles rarely contain the phrase "net worth", so a
        // genuinely well-known subject can fall through STEP 1. Scrape the free
        // engines (Bing + DuckDuckGo + Yahoo, plus a Forbes/rich-list site
        // search) before spending a single paid credit.
        let richListHit = false;
        if (batchMode !== 'assemble') {
          try {
            const freeWeb = await freeNetWorthSnippets(classifyName).catch(() => '');
            if (freeWeb) {
              richListHit = richListSignal(freeWeb, classifyName);
              const fromWeb = extractNetWorthFromResearchText(classifyName ? freeWeb : '', classifyName, richListHit ? 1_000_000 : 10_000, richListHit);
              if (!figure && fromWeb && !isJunkFigure(fromWeb)) {
                figure = fromWeb;
                netWorthSource = 'free-web';
                console.log(`PHASE 1: figure taken from FREE web pass: ${figure} (richList=${richListHit})`);
              } else if (!figure) {
                console.log(`PHASE 1: free web pass produced no usable figure (richList=${richListHit})`);
              }
            }
          } catch (err) {
            console.log('Free web net worth pass failed:', err instanceof Error ? err.message : err);
          }
        }

        // ===== STEP 2 (PAID) — only if the free passes found nothing =====

        if (!figure && searloCreditsExhausted) {
          console.log('PHASE 1: search credits exhausted (HTTP 402) — skipping paid net-worth lookups entirely');
        } else if (!figure) {
          console.log('PHASE 1: STEP 2 reading the shared paid search for subject:', classifyName);
          // The shared pool holds one paid query. If it came back with nothing
          // about this subject, spend the single allowed refine credit.
          await ensureEvidencePool(classifyName);
          if (!evidenceMentionsSubject(classifyName)) {
            await refineEvidencePool(classifyName, 'net-worth subject absent from pool');
          }
          try {
            figure = await extractNetWorthFromTopic(classifyName);
          } catch (err) {
            console.error('Focused net worth lookup error:', err);
          }
          if (isJunkFigure(figure)) figure = '';
          if (figure) netWorthSource = 'focused-search';

          // 2b) Fallback to the original paid search + AI extractor.
          if (!figure && !searloCreditsExhausted) {
            console.log('PHASE 1: Focused lookup empty, falling back to Searlo+AI heading path');
            const headingResult = await generateWithSearlo(filledHeading);
            figure = (headingResult || '').replace(/["'`\n]/g, '').trim();
            if (isJunkFigure(figure)) figure = '';
            if (figure) netWorthSource = 'ai-heading';
          }

          // 2c) Suspicion check on PAID values only: the AI fallback often
          // hallucinates a small placeholder when snippets are thin.
          if (figure) {
            const usd = parseUsd(figure);
            const isGenericOne = /^\s*\$?\s*1(\.0+)?\s*(million|m)?\s*$/i.test(figure.trim()) || usd === 1_000_000;
            const suspicious = usd > 0 && usd <= 5_000_000 && (lastNetWorthCandidateCount < 2 || isGenericOne);
            if (suspicious) {
              console.log(`Net worth suspicion: figure="${figure}" usd=${usd} candidates=${lastNetWorthCandidateCount} → retrying with stronger source bias`);
              let retryFig = '';
              if (!searloCreditsExhausted) {
                try {
                  retryFig = await extractNetWorthFromTopic(`${classifyName} celebritynetworth wealthypersons forbes wikipedia`);
                } catch (err) {
                  console.log('Net worth retry error:', err instanceof Error ? err.message : err);
                }
              }
              if (isJunkFigure(retryFig)) retryFig = '';
              const retryUsd = parseUsd(retryFig);
              if (retryFig && retryUsd >= 5_000_000 && lastNetWorthCandidateCount >= 2) {
                console.log(`Net worth retry accepted: "${retryFig}" (candidates=${lastNetWorthCandidateCount})`);
                figure = retryFig;
                netWorthSource = 'focused-search-retry';
              } else {
                console.log(`Net worth retry rejected: "${retryFig}" candidates=${lastNetWorthCandidateCount}`);
                figure = '';
              }
            }
          }
        }

        // ===== Sanity floor =====
        // A rich-list / billionaire subject can never be a thousand-scale figure.
        if (figure && richListHit && parseUsd(figure) > 0 && parseUsd(figure) < 1_000_000) {
          console.log(`Net worth floor: rejecting thousand-scale figure "${figure}" for rich-list subject ${classifyName}`);
          figure = '';
        }

        // ===== STEP 3 — last resort: the six fixed values =====
        // Only for genuinely thin subjects: no encyclopedia record and no
        // rich-list signal. A notable person is never given a placeholder — the
        // figure is left blank so the article says it is not publicly disclosed.
        if (!figure) {
          const notable = !!subjectClass.wikiTitle || richListHit;
          if (notable) {
            isUnknownNetWorth = true;
            netWorthSource = 'notable-no-figure';
            console.error(`NET WORTH MISSING for notable subject "${classifyName}" (wiki=${subjectClass.wikiTitle || 'none'}, richList=${richListHit}) — placeholder pool suppressed, figure left blank`);
          } else {
            figure = pickFallbackNetWorth(topic);
            isUnknownNetWorth = true;
            netWorthSource = 'unknown-pool';
            console.log(`Heading figure fallback used (no public evidence, creditsExhausted=${searloCreditsExhausted}): ${figure} from pool=[${UNKNOWN_NET_WORTH_POOL.join(', ')}]`);
          }
        }



        headingFigure = dedupeWorthRange(prettyFormatRawDollars(cleanAIContent(figure)));
        console.log(`Heading figure extracted: ${headingFigure} unknown=${isUnknownNetWorth} source=${netWorthSource}`);
      }

      // Batch mode: the net-worth figure is decided once, during 'prepare'.
      if (batchMode === 'prepare') {
        batchPrepared.headingFigure = headingFigure;
        batchPrepared.isUnknownNetWorth = isUnknownNetWorth;
      } else if (batchMode === 'assemble' && typeof batchPrepared.headingFigure === 'string') {
        headingFigure = batchPrepared.headingFigure;
        isUnknownNetWorth = !!batchPrepared.isUnknownNetWorth;
        console.log('Batch assemble: reusing cached heading figure:', headingFigure, 'unknown=', isUnknownNetWorth);
      }

      // ========== PHASE 2: Run remaining calls with injected figure ==========
      // Extract clean subject name from topic for {{NAME}} placeholder
      // e.g. "Tom Cruise Net Worth 2025" -> "Tom Cruise"
      const titleCaseName = (s: string): string => {
        const lowers = new Set(['de', 'da', 'la', 'le', 'van', 'von', 'der', 'di', 'del', 'al', 'bin', 'ibn']);
        return s.split(/\s+/).map((w, i) => {
          if (!w) return w;
          if (/^[A-Z]\.([A-Z]\.)+$/.test(w)) return w; // J.K.
          const lc = w.toLowerCase();
          if (i > 0 && lowers.has(lc)) return lc;
          return lc.charAt(0).toUpperCase() + lc.slice(1);
        }).join(' ');
      };
      const cleanSubjectText = (raw: string): string => {
        const spaced = String(raw || '')
          .replace(/[\-–—_|:]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        const cutBeforeSeo = spaced
          .replace(/\b(net\s*worth|networth|biography|bio|wiki|wikipedia|age|height|weight|salary|income|career|lifestyle|family|wife|husband|spouse|children|parents|facts|profile)\b.*$/i, '')
          .trim();
        const base = cutBeforeSeo || spaced
          .replace(/\b(net\s*worth|networth|biography|bio|wiki|wikipedia|age|height|weight|salary|income|career|lifestyle|family|wife|husband|spouse|children|parents|facts|profile)\b/gi, '')
          .trim();
        return base.replace(/\b(19|20)\d{2}\b/g, '').replace(/\s+/g, ' ').trim();
      };
      const subjectName = (() => {
        const stripped = cleanSubjectText(topic);
        return stripped ? titleCaseName(stripped) : topic;
      })();
      console.log('Subject name extracted:', subjectName);

      // ========== FAST-FACTS PRE-FETCH (Wikidata) ==========
      // Pulls birthPlace/birthDate/nationality/profession BEFORE the article/intro/section2
      // AI calls fire, so the body cannot drift from the "At a Glance" table.
      // Self-contained (no dependency on later bio-cascade helpers) and capped at ~6s.
      async function fetchFastFacts(name: string): Promise<{ birthPlace?: string; birthDate?: string; nationality?: string; profession?: string; gender?: string; knownFor?: string }> {
        const facts: { birthPlace?: string; birthDate?: string; nationality?: string; profession?: string; gender?: string; knownFor?: string } = {};
        const ctrl = new AbortController();
        const overall = setTimeout(() => ctrl.abort(), 6000);
        const ua = 'Mozilla/5.0 (compatible; CineNetWorthBot/1.0)';
        const jget = async (url: string): Promise<any | null> => {
          try {
            const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': ua, 'Accept': 'application/json' } });
            if (!r.ok) return null;
            return await r.json();
          } catch { return null; }
        };
        try {
          const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(name)}&srlimit=1&format=json&origin=*`;
          const sJson = await jget(searchUrl);
          const title = sJson?.query?.search?.[0]?.title;
          if (!title) return facts;
          const propsUrl = `https://en.wikipedia.org/w/api.php?action=query&prop=pageprops&titles=${encodeURIComponent(title)}&format=json&origin=*`;
          const pJson = await jget(propsUrl);
          const pages = pJson?.query?.pages || {};
          const qid: string | undefined = Object.values(pages).map((p: any) => p?.pageprops?.wikibase_item).find(Boolean) as string | undefined;
          if (!qid) return facts;
          const claimsUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qid}&props=claims&format=json&origin=*`;
          const cJson = await jget(claimsUrl);
          const claims = cJson?.entities?.[qid]?.claims || {};
          const firstId = (pid: string): string | undefined => {
            const arr = claims[pid];
            if (!Array.isArray(arr)) return undefined;
            for (const c of arr) {
              const id = c?.mainsnak?.datavalue?.value?.id;
              if (id) return id;
            }
            return undefined;
          };
          const allIds = (pid: string, max = 3): string[] => {
            const arr = claims[pid];
            if (!Array.isArray(arr)) return [];
            const ids: string[] = [];
            for (const c of arr) {
              const id = c?.mainsnak?.datavalue?.value?.id;
              if (id && !ids.includes(id)) ids.push(id);
              if (ids.length >= max) break;
            }
            return ids;
          };
          const dobClaim = claims['P569']?.[0]?.mainsnak?.datavalue?.value?.time as string | undefined;
          if (dobClaim) {
            const m = dobClaim.match(/([+-]?)(\d{4})-(\d{2})-(\d{2})/);
            if (m) {
              const year = m[2], mo = parseInt(m[3], 10), day = parseInt(m[4], 10);
              const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
              if (mo >= 1 && mo <= 12) {
                if (day > 0) facts.birthDate = `${months[mo - 1]} ${day}, ${year}`;
                else facts.birthDate = `${months[mo - 1]} ${year}`;
              } else {
                facts.birthDate = year;
              }
            }
          }
          // P21 sex/gender — fast QID map, no extra label lookup needed.
          const genderId = firstId('P21');
          if (genderId === 'Q6581072' || genderId === 'Q1052281') facts.gender = 'Female';
          else if (genderId === 'Q6581097' || genderId === 'Q2449503') facts.gender = 'Male';

          const bpId = firstId('P19');
          const natIds = allIds('P27', 2);
          const profIds = allIds('P106', 3);
          const workIds = allIds('P800', 3);
          const refIds = Array.from(new Set([bpId, ...natIds, ...profIds, ...workIds].filter(Boolean) as string[]));
          if (refIds.length) {
            const labelsUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${refIds.join('|')}&props=labels&languages=en&format=json&origin=*`;
            const lJson = await jget(labelsUrl);
            const ents = lJson?.entities || {};
            const labelOf = (id?: string) => (id ? ents[id]?.labels?.en?.value : undefined);
            if (bpId) {
              const bp = labelOf(bpId);
              if (bp) facts.birthPlace = bp;
            }
            const natLabels = natIds.map(labelOf).filter(Boolean) as string[];
            if (natLabels.length) {
              const demonym: Record<string, string> = {
                'United States of America': 'American', 'United States': 'American',
                'United Kingdom': 'British', 'England': 'English', 'Scotland': 'Scottish',
                'Canada': 'Canadian', 'Australia': 'Australian', 'France': 'French',
                'Germany': 'German', 'Italy': 'Italian', 'Spain': 'Spanish',
                'India': 'Indian', 'Japan': 'Japanese', 'China': 'Chinese',
                'Mexico': 'Mexican', 'Brazil': 'Brazilian', 'Ireland': 'Irish',
              };
              facts.nationality = demonym[natLabels[0]] || natLabels[0];
            }
            const profLabels = profIds.map(labelOf).filter(Boolean) as string[];
            if (profLabels.length) {
              facts.profession = profLabels.map(s => s.toLowerCase()).join(', ');
            }
            const workLabels = workIds.map(labelOf).filter(Boolean) as string[];
            if (workLabels.length) {
              facts.knownFor = workLabels.join(', ');
            }
          }
        } catch (e) {
          console.log('fetchFastFacts error:', e instanceof Error ? e.message : e);
        } finally {
          clearTimeout(overall);
        }
        return facts;
      }

      const factsStart = Date.now();
      const fastFacts = await Promise.race([
        fetchFastFacts(subjectName),
        new Promise<Record<string, string>>((resolve) => setTimeout(() => resolve({}), 6500)),
      ]) as { birthPlace?: string; birthDate?: string; nationality?: string; profession?: string; gender?: string; knownFor?: string };
      console.log(`Fast facts (${Date.now() - factsStart}ms):`, JSON.stringify(fastFacts));

      const factLines: string[] = [];
      if (fastFacts.birthPlace) factLines.push(`- Birth place: ${fastFacts.birthPlace}`);
      if (fastFacts.birthDate)  factLines.push(`- Date of birth: ${fastFacts.birthDate}`);
      if (fastFacts.nationality) factLines.push(`- Nationality: ${fastFacts.nationality}`);
      if (fastFacts.profession) factLines.push(`- Profession: ${fastFacts.profession}`);
      if (fastFacts.gender) factLines.push(`- Gender: ${fastFacts.gender}`);
      if (fastFacts.knownFor) factLines.push(`- Known for: ${fastFacts.knownFor}`);
      const pronounRule = fastFacts.gender === 'Female'
        ? `\nPRONOUNS: ${subjectName} is female. Use "she", "her", "hers", "herself" for the subject throughout. Never use "he", "his", "him" for the subject.`
        : fastFacts.gender === 'Male'
          ? `\nPRONOUNS: ${subjectName} is male. Use "he", "his", "him", "himself" for the subject throughout. Never use "she", "her", "hers" for the subject.`
          : '';
      const noInventionRule = `\nNO INVENTION: Do not invent schooling, universities, hardship or "worked multiple jobs" stories, family details, specific film/TV credits, awards, brand deals, properties, or vehicles. If such a detail is not in the facts above or the research sources, either omit it or state plainly that it is not publicly documented.`;
      const strictFactsBlock = factLines.length
        ? `\n\nSTRICT FACTS — use these exact values throughout the article. Do not invent or contradict them:\n${factLines.join('\n')}\nIf a fact is not listed above, do not invent one — write around it.${pronounRule}${noInventionRule}`
        : `\n\n${noInventionRule.trim()}`;
      if (strictFactsBlock) console.log(`Facts injected into prompts: ${factLines.length} field(s), gender=${fastFacts.gender || 'unknown'}`);

      // Inject the heading figure into content and section2 prompts for consistency
      let filledArticlePrompt = articlePrompt
        .replace(/\{\{TOPIC\}\}/g, topic)
        .replace(/\{topic\}/g, topic)
        .replace(/\{\{NAME\}\}/gi, subjectName)
        .replace(/\{name\}/gi, subjectName)
        .replace(/\{\{NET_?WORTH\}\}/gi, headingFigure);

      
      // Strict subject guard — prevent the model from substituting a more famous similarly-named person.
      const strictSubjectGuard = subjectName
        ? `\n\nSTRICT SUBJECT: The article must be about "${subjectName}" only. If any research source describes a different person with a similar name, ignore that source. Never substitute a more famous similarly-named person.`
        : '';
      if (strictSubjectGuard) filledArticlePrompt += strictSubjectGuard;
      if (strictFactsBlock) filledArticlePrompt += strictFactsBlock;

      // If we have a heading figure, append consistency instruction
      if (headingFigure) {
        filledArticlePrompt += buildNetWorthPromptRule(headingFigure);
      }
      if (fictionalRule) filledArticlePrompt += fictionalRule;

      
      console.log('Article content prompt:', filledArticlePrompt.substring(0, 100) + '...');

      // Inject Searlo-scraped research as ground truth for the main article call.
      // Hard 28s budget; on timeout/empty we proceed with the unmodified prompt.
      // (Searlo rate-limit retries can take up to ~15s alone, so 12s was too tight.)
      let researchBlock = '';
      let researchQuality = { score: 0, missing: [] as string[], thin: true };
      {
        // Reuses the shared, memoised gather (the net-worth step may already have
        // started it) so research is never fetched twice.
        researchBlock = await getResearchBlock();
        // How much real material do we actually have? A thin score unlocks the
        // extra research budget even when an encyclopedia record exists — the
        // Emma Bugg failure (record found, but almost no facts read).
        researchQuality = scoreResearch(researchBlock, (fastFacts || {}) as Record<string, unknown>);
        const deepResearch = (request as any)?.deepResearch === true;
        console.log(`Research quality for "${topic}": score=${researchQuality.score} thin=${researchQuality.thin} deepResearch=${deepResearch} missing=[${researchQuality.missing.join(', ')}]`);
        if (researchQuality.thin || deepResearch) {
          unlockThinSubjectBudget(`thin research (score ${researchQuality.score}: missing ${researchQuality.missing.join(', ')})${deepResearch ? ' + deep-research re-run' : ''}`);
          if (deepResearch) researchQuality.thin = true;
        }
        if (researchBlock) {
          // Research is APPENDED (not prepended) so the template + static rules stay
          // as a stable cacheable prefix.
          filledArticlePrompt = filledArticlePrompt + researchBlock;
          if (researchQuality.thin) {
            filledArticlePrompt += `\n\nIMPORTANT — LIMITED SOURCE MATERIAL FOR THIS SUBJECT.
The sources above are all that could be verified. Write only what they support.
- Never invent family members, schools, hometowns, employers, awards, deals or figures.
- If a section has no sourced facts, keep it to one or two honest sentences or omit it.
- A shorter, accurate article is required; padding with invented detail is a failure.`;
          }
        }
      }

      // Token-cost reduction: the full research block is only needed by the main
      // article call, which writes every factual section. The intro and section2
      // (FAQ) calls write far less text, so they receive a compact digest of the
      // SAME sources. Same instructions, same ground truth, far less input.
      const buildResearchDigest = (digestCap: number): string => {
        if (!researchBlock) return '';
        const marker = 'RESEARCH SOURCES:';
        const at = researchBlock.indexOf(marker);
        // Fallback: never return the FULL block — hard-truncate to the cap instead.
        if (at === -1) return researchBlock.slice(0, digestCap);
        const header = researchBlock.slice(0, at + marker.length);
        const body = researchBlock.slice(at + marker.length);
        const perSourceCap = Math.min(1400, digestCap);
        const blocks = body.split(/\n\n(?=\[\d+\]\s)/).map(b => b.trim()).filter(Boolean);
        const out: string[] = [];
        let total = 0;
        for (const b of blocks) {
          const trimmed = b.length > perSourceCap ? b.slice(0, perSourceCap) : b;
          if (total + trimmed.length > digestCap) break;
          out.push(trimmed);
          total += trimmed.length;
        }
        // If not even one source fits, truncate the first source to the cap rather
        // than falling back to the entire block (the old bug that made intro/section2
        // cost as much as the article call).
        if (out.length === 0) {
          const first = (blocks[0] || body.trim()).slice(0, digestCap);
          return `${header}\n${first}`;
        }
        const digest = `${header}\n${out.join('\n\n')}`;
        console.log(`Research digest: ${researchBlock.length}ch → ${digest.length}ch (${out.length}/${blocks.length} sources, cap=${digestCap})`);
        return digest;
      };
      const introResearchDigest = buildResearchDigest(2400);
      const section2ResearchDigest = buildResearchDigest(1200);




      // Build parallel AI calls
      const aiCalls: Promise<string>[] = [];
      let introCallIndex = -1;
      let section2CallIndex = -1;
      let bioCallIndex = -1;
      
      // Call 0: Main article content
      aiCalls.push(generateWithAI(filledArticlePrompt, false, undefined, undefined, false, 'article'));

      
      // Section 1: YouTube video search
      const section1Raw = request.section1Prompt?.trim() || '';
      const section1WithTopic = section1Raw.replace(/\{\{TOPIC\}\}/gi, topic);
      const youtubeQuery = (section1WithTopic && section1WithTopic.length <= 80) 
        ? section1WithTopic 
        : topic;
      console.log('Section 1: Searching YouTube for:', youtubeQuery);
      const youtubePromise = searchYouTube(youtubeQuery);
      
      // Shared static rule suffix — built once instead of three times. Identical text
      // per post, appended right after the (locked) template so the leading prefix
      // stays cache-friendly.
      const staticRulesSuffix = `${strictSubjectGuard || ''}${strictFactsBlock || ''}${fictionalRule || ''}`;
      const netWorthRuleSuffix = headingFigure ? buildNetWorthPromptRule(headingFigure) : '';

      // Intro section prompt (appears after net worth box, before at-a-glance)
      const introSectionPrompt = request.introPrompt?.trim();
      if (introSectionPrompt) {
        let filledIntro = introSectionPrompt
          .replace(/\{\{TOPIC\}\}/g, topic)
          .replace(/\{topic\}/g, topic)
          .replace(/\{\{NAME\}\}/gi, subjectName)
          .replace(/\{name\}/gi, subjectName)
          .replace(/\{\{NET_?WORTH\}\}/gi, headingFigure);

        // Intro writes no per-year earnings sections, so the long net-worth figure
        // rule is not needed here (the figure is already substituted above).
        filledIntro += staticRulesSuffix;
        if (introResearchDigest) {
          filledIntro += introResearchDigest;
        }
        console.log('Intro section prompt:', filledIntro.substring(0, 100) + '...');
        introCallIndex = aiCalls.length;
        aiCalls.push(generateWithAI(filledIntro, false, undefined, undefined, false, 'intro'));
      }
      
      // Section 2 (e.g. FAQs) if prompt provided
      const section2Prompt = request.section2Prompt?.trim();
      if (section2Prompt) {
        let filledSection2 = section2Prompt
          .replace(/\{\{TOPIC\}\}/g, topic)
          .replace(/\{topic\}/g, topic)
          .replace(/\{\{NAME\}\}/gi, subjectName)
          .replace(/\{name\}/gi, subjectName)
          .replace(/\{\{NET_?WORTH\}\}/gi, headingFigure);

        filledSection2 += staticRulesSuffix + netWorthRuleSuffix;
        if (section2ResearchDigest) {
          filledSection2 += section2ResearchDigest;
        }
        
        console.log('Section 2 prompt:', filledSection2.substring(0, 100) + '...');
        section2CallIndex = aiCalls.length;
        aiCalls.push(generateWithAI(filledSection2, false, undefined, undefined, false, 'section2'));
      }
      console.log(`Research block applied to: main${researchBlock ? ' + intro' : ''}${researchBlock && section2Prompt ? ' + section2' : ''}`);
      
      // "At a Glance" biographical data — multi-step live search extraction pipeline.
      // Also title-case the cleaned name so Wikipedia's exact-title lookups
      // (infobox parse API) match pages like "Tom_Cruise" even when the topic
      // was typed as "tom cruise net worth".
      const bioSearchNameRaw = topic
        ? cleanSubjectText(topic) || topic
        : topic;
      const bioSearchNameTitleCased = bioSearchNameRaw
        .split(' ')
        .map(w => w.length === 0
          ? w
          : /^[A-Z']+$/.test(w) // keep ALL-CAPS abbreviations like "JFK", "AOC"
            ? w
            : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
        .join(' ');

      // ============ SUBJECT NAME CANONICALIZATION ============
      // Wikipedia's search API fuzzy-matches typos and plurals (e.g.
      // "David Beckhams" → "David Beckham", "Stephen Hawkins" → "Stephen Hawking").
      // Wikidata's wbsearchentities does NOT fuzzy-match the same way, so without
      // this normalization the entire structured-data pipeline (Wikidata occupation,
      // children, spouse claims) silently returns nothing and the post falls back
      // to weak regex/LLM extraction that produces values like Profession=Author.
      // Capped at 4s, fully optional — if it fails we just use the title-cased name.
      let bioSearchName = bioSearchNameTitleCased;
      try {
        const ctrl = new AbortController();
        const to = setTimeout(() => ctrl.abort(), 4000);
        const wsUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(bioSearchNameTitleCased)}&srlimit=1&format=json&origin=*`;
        const r = await fetch(wsUrl, { signal: ctrl.signal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CineNetWorthBot/1.0)', 'Accept': 'application/json' } });
        clearTimeout(to);
        if (r.ok) {
          const j = await r.json();
          const title: string | undefined = j?.query?.search?.[0]?.title;
          if (title && typeof title === 'string') {
            const cand = title.trim();
            // Only accept if it looks like a person name (has at least one space,
            // no parentheticals/disambiguation, no obvious non-person tokens) and
            // shares at least one token with the original to guard against the
            // first result being unrelated (e.g. typo "Foo Bar" → page "Bar (film)").
            const lowerCand = cand.toLowerCase();
            const lowerOrig = bioSearchNameTitleCased.toLowerCase();
            const origTokens = lowerOrig.split(/\s+/).filter(Boolean);
            const candTokens = lowerCand.split(/\s+/).filter(Boolean);
            // Every token of the topic must be represented in the candidate
            // (exact or prefix). Sharing only the surname is not enough: "DC Curry"
            // used to normalize to the unrelated "Don Curry", and every later stage
            // then researched the wrong person.
            const sharesToken = origTokens.every(t => candTokens.some(c => c === t || c.startsWith(t) || t.startsWith(c)));
            // Accept both normal multi-word names and one-word public/stage names
            // (Shakira, Madonna, Zendaya). The previous multi-word-only guard
            // rejected Wikipedia's canonical "Shakira" result when the topic had
            // a junk suffix, causing Wikidata P451 partner data to be skipped.
            const looksPersonish = !/[()]/.test(cand) && (
              / /.test(cand) || /^[\p{L}][\p{L}\p{M}'’.-]{2,}$/u.test(cand)
            );
            if (looksPersonish && sharesToken && cand !== bioSearchNameTitleCased) {

              console.log(`Bio search: normalized subject "${bioSearchNameTitleCased}" → "${cand}" (via Wikipedia title search)`);
              bioSearchName = cand;
            }
          }
        }
      } catch (e) {
        console.log('Bio search: subject normalization failed (non-fatal):', e instanceof Error ? e.message : e);
      }
      console.log('Bio search: cleaned name =', bioSearchName, '(raw was:', bioSearchNameRaw + ')');

      // Helper: run a Searlo web-search query and return { content, citations }.
      async function searloSearch(query: string): Promise<{ content: string; citations: string[] }> {
        const { snippets, citations } = await searloWebSearch(query, 10);
        return { content: snippets, citations };
      }

      // Helper: scrape Google Knowledge Panel directly (primary bio source)
      // ========================================================================
      // Bio source cascade: Google KP → Bing → DuckDuckGo → Wikipedia/Wikidata.
      // All free, no API keys. Each helper returns a partial bio map or null.
      // ========================================================================

      const decodeEntities = (s: string) => s
        .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'").replace(/&nbsp;/g, ' ')
        .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
        .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
      const stripHtml = (s: string) => decodeEntities(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

      const normalizeHeight = (raw: string): string => {
        let h = raw.replace(/′/g, "'").replace(/″/g, '"').replace(/\s+/g, ' ').trim();
        const cmMatch = h.match(/(\d{2,3})\s*cm/i);
        // X'Y or X' Y or X'Y"
        const ftMatch = h.match(/(\d)\s*'\s*(\d{1,2})/);
        // X ft Y in, X feet Y inches, X-ft-Y, X ft Y (no unit)
        const ftWordMatch = h.match(/(\d)\s*(?:ft|feet|foot)[\s\-]*?(\d{1,2})(?:\s*(?:in|inches|inch|"|″))?\b/i);
        const mMatch  = h.match(/(1[.,]\d{1,2})\s*m\b/);
        const useFt = ftMatch || ftWordMatch;
        if (useFt && cmMatch) return `${useFt[1]}'${useFt[2]}" (${cmMatch[1]} cm)`;
        if (useFt) {
          const ft = parseInt(useFt[1], 10), inch = parseInt(useFt[2], 10);
          const cm = Math.round((ft * 12 + inch) * 2.54);
          return `${ft}'${inch}" (${cm} cm)`;
        }
        if (cmMatch) {
          const cm = parseInt(cmMatch[1], 10);
          const totalIn = Math.round(cm / 2.54);
          const ft = Math.floor(totalIn / 12), inch = totalIn % 12;
          return `${ft}'${inch}" (${cm} cm)`;
        }
        if (mMatch) {
          const cm = Math.round(parseFloat(mMatch[1].replace(',', '.')) * 100);
          const totalIn = Math.round(cm / 2.54);
          const ft = Math.floor(totalIn / 12), inch = totalIn % 12;
          return `${ft}'${inch}" (${cm} cm)`;
        }
        return h;
      };

      // Centralized height extractor: finds any common height format in free text
      // and returns the normalized "X'Y\" (Z cm)" string, or null if nothing matches.
      const extractHeight = (text: string): string | null => {
        if (!text) return null;
        const t = text.replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
        const patterns: RegExp[] = [
          /(\d)\s*['′]\s*(\d{1,2})\s*(?:["″]|in\b|inches\b)?/i,                  // 5'8", 5' 8, 5'8
          /(\d)\s*(?:ft|feet|foot)[\s\-]*?(\d{1,2})\s*(?:in|inches|inch|["″])?\b/i, // 5 ft 8 in / 5 feet 8 / 5-ft-8
          /(\d{2,3})\s*cm\b/i,                                                    // 173 cm
          /(1[.,]\d{1,2})\s*m\b/i,                                                // 1.73 m / 1,73 m
        ];
        for (const p of patterns) {
          const m = t.match(p);
          if (m) {
            const normalized = normalizeHeight(m[0]);
            // Only accept if normalize produced the canonical X'Y" (Z cm) shape
            if (/^\d'\d{1,2}"\s*\(\d{2,3}\s*cm\)$/.test(normalized)) return normalized;
          }
        }
        return null;
      };



      const UAS = [
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
      ];
      const pickUA = () => UAS[Math.floor(Math.random() * UAS.length)];

      async function timedFetch(url: string, ms = 8000, headers: Record<string, string> = {}): Promise<Response | null> {
        try {
          const ctrl = new AbortController();
          const t = setTimeout(() => ctrl.abort(), ms);
          const resp = await fetch(url, {
            signal: ctrl.signal,
            headers: {
              'User-Agent': pickUA(),
              'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
              'Accept-Language': 'en-US,en;q=0.9',
              'Cache-Control': 'no-cache',
              ...headers,
            },
          });
          clearTimeout(t);
          return resp;
        } catch (e) {
          console.log(`fetch failed (${url.slice(0, 60)}): ${e instanceof Error ? e.message : e}`);
          return null;
        }
      }

      // Wikimedia (wikidata.org / wikipedia.org) JSON fetch with an IDENTIFYING
      // User-Agent (Wikimedia throttles anonymous browser-UA clients hard, which
      // is why family fields intermittently vanished) plus bounded retries.
      let wdFamilyLookupFailed = false;
      async function wikiJson(url: string, ms = 10000, attempts = 3, label = 'wikimedia'): Promise<any | null> {
        for (let i = 1; i <= attempts; i++) {
          try {
            const ctrl = new AbortController();
            const t = setTimeout(() => ctrl.abort(), ms);
            const resp = await fetch(url, {
              signal: ctrl.signal,
              headers: {
                'User-Agent': 'WPAutoPublisher/1.0 (Lovable app; contact: admin@cinenetworth.com)',
                'Accept': 'application/json',
                'Accept-Language': 'en',
              },
            });
            clearTimeout(t);
            if (resp.ok) return await resp.json();
            console.log(`${label}: HTTP ${resp.status} (attempt ${i}/${attempts})`);
            await resp.body?.cancel().catch(() => {});
            if (resp.status < 500 && resp.status !== 429) return null;
          } catch (e) {
            console.log(`${label}: ${e instanceof Error ? e.message : e} (attempt ${i}/${attempts})`);
          }
          if (i < attempts) await new Promise(r => setTimeout(r, 400 * i));
        }
        return null;
      }



      // ========== 1. GOOGLE KNOWLEDGE PANEL (fixed parser) ==========
      async function fetchGoogleKnowledgePanel(name: string): Promise<Record<string, string> | null> {
        const url = `https://www.google.com/search?q=${encodeURIComponent(name)}&num=10&hl=en&gl=us&pws=0&gws_rd=cr`;
        const resp = await timedFetch(url);
        if (!resp || !resp.ok) {
          console.log(`Google KP: status=${resp?.status ?? 'fail'} — skipping`);
          return null;
        }
        const html = await resp.text();
        if (html.length < 5000 || /\/sorry\/|unusual traffic|detected unusual/i.test(html)) {
          console.log(`Google KP: blocked or empty (${html.length} bytes)`);
          return null;
        }

        const out: Record<string, string> = {};
        const attridFields: string[] = [];
        const textFields: string[] = [];
        const jsonLdFields: string[] = [];

        // --- Strategy 1: data-attrid blocks (modern Google KP markup) ---
        const attridMap: Record<string, string> = {
          'kc:/people/person:date of birth': 'birthDate',
          'kc:/people/person:born': 'birthDate',
          'kc:/people/person:place of birth': 'birthPlace',
          'kc:/people/person:height': 'height',
          'kc:/people/person:spouse': 'spouse',
          'kc:/people/person:spouses': 'spouse',
          'kc:/people/person:children': 'children',
          'kc:/people/person:parents': 'parents',
          'kc:/people/person:nationality': 'nationality',
          'kc:/people/person:profession': 'profession',
          'kc:/common/topic:notable_for': 'profession',
          'kc:/people/person:full_name': 'fullName',
        };
        for (const [attrid, field] of Object.entries(attridMap)) {
          if (out[field]) continue;
          // Match the div with this data-attrid and capture ~600 chars of inner content
          const re = new RegExp(`data-attrid=["']${attrid.replace(/[/.:]/g, '\\$&').replace(/\s/g, '\\s')}["'][^>]*>([\\s\\S]{1,800}?)</div>`, 'i');
          const m = html.match(re);
          if (m) {
            // The label text appears first; cut it off by removing leading "Label:" if present
            let val = stripHtml(m[1]);
            val = val.replace(/^(Born|Date of birth|Place of birth|Height|Spouse(?:\(s\))?|Children|Parents|Nationality|Profession|Occupation|Known for|Full name)\s*:?\s*/i, '');
            // Strip trailing "More" / "Wikipedia" / "View 5+ more" UI noise
            val = val.replace(/\s+(?:View\s+\d+\+?\s+more|More|Wikipedia|See more)\s*$/i, '').trim();
            if (val && val.length < 300) {
              if (field === 'birthDate') {
                const dm = val.match(/^([A-Z][a-z]+\s+\d{1,2},\s*\d{4}|\d{4})/);
                out.birthDate = dm ? dm[1] : val;
                const placeM = val.match(/\)\s*,?\s*(.+)$/) || val.match(/\d{4}\s*,\s*(.+)$/);
                if (placeM && !out.birthPlace) {
                  const place = placeM[1].replace(/^[,\s]+/, '').trim();
                  if (place && place.length < 150) out.birthPlace = place;
                }
              } else if (field === 'height') {
                out.height = normalizeHeight(val);
              } else {
                out[field] = val;
              }
              attridFields.push(field);
            }
          }
        }

        // --- Strategy 2: flat-text label regex (fallback for fields not in attrid) ---
        const flat = stripHtml(html);
        const grab = (re: RegExp): string | undefined => {
          const m = flat.match(re);
          if (!m) return undefined;
          let val = m[1].trim();
          const stops = /\b(Born|Died|Full name|Height|Weight|Spouse|Children|Parents|Siblings|Nationality|Profession|Occupation|Known for|Education|Awards|Net worth|Movies|TV shows|Albums|Books|Party|Office)\b\s*:/i;
          const stopIdx = val.search(stops);
          if (stopIdx > 0) val = val.slice(0, stopIdx).trim();
          val = val.replace(/[\s,;·•]+$/, '').trim();
          return val.length > 0 && val.length < 300 ? val : undefined;
        };
        if (!out.birthDate) {
          const bornRaw = grab(/\b(?:Born|Date of birth)\s*:?\s*([^]{2,200}?)(?=\s+(?:Died|Full name|Height|Weight|Spouse|Children|Parents|Siblings|Nationality|Profession|Occupation|Known for|Education|Net worth|Party|Office)\b\s*:|$)/i);
          if (bornRaw) {
            const dm = bornRaw.match(/^([A-Z][a-z]+\s+\d{1,2},\s*\d{4}|\d{4})/);
            if (dm) { out.birthDate = dm[1]; textFields.push('birthDate'); }
            const placeM = bornRaw.match(/\)\s*,?\s*(.+)$/) || bornRaw.match(/\d{4}\s*,\s*(.+)$/);
            if (placeM && !out.birthPlace) {
              const place = placeM[1].replace(/^[,\s]+/, '').trim();
              if (place && place.length < 150) { out.birthPlace = place; textFields.push('birthPlace'); }
            }
          }
        }
        const textGrabs: Array<[keyof typeof attridMap | string, RegExp]> = [
          ['fullName', /\bFull name\s*:?\s*([^]{2,120}?)(?=\s+(?:Born|Died|Height|Spouse|Children|Parents|Nationality|Profession|Occupation|Known for|Education|Net worth)\b\s*:|$)/i],
          ['height', /\bHeight\s*:?\s*([^]{2,60}?)(?=\s+(?:Born|Died|Full name|Weight|Spouse|Children|Parents|Nationality|Profession|Occupation|Known for|Education|Net worth)\b\s*:|$)/i],
          ['spouse', /\bSpouse(?:\(s\))?\s*:?\s*([^]{2,200}?)(?=\s+(?:Born|Died|Full name|Height|Children|Parents|Nationality|Profession|Occupation|Known for|Education|Net worth)\b\s*:|$)/i],
          ['children', /\bChildren\s*:?\s*([^]{2,200}?)(?=\s+(?:Born|Died|Full name|Height|Spouse|Parents|Nationality|Profession|Occupation|Known for|Education|Net worth)\b\s*:|$)/i],
          ['parents', /\bParents\s*:?\s*([^]{2,200}?)(?=\s+(?:Born|Died|Full name|Height|Spouse|Children|Siblings|Nationality|Profession|Occupation|Known for|Education|Net worth)\b\s*:|$)/i],
          ['nationality', /\bNationality\s*:?\s*([^]{2,80}?)(?=\s+(?:Born|Died|Full name|Height|Spouse|Children|Parents|Profession|Occupation|Known for|Education|Net worth)\b\s*:|$)/i],
          ['profession', /\b(?:Profession|Occupation|Known for)\s*:?\s*([^]{2,150}?)(?=\s+(?:Born|Died|Full name|Height|Spouse|Children|Parents|Nationality|Education|Net worth|Awards|Movies|TV shows|Albums|Books|Party|Office)\b\s*:|$)/i],
        ];
        for (const [field, re] of textGrabs) {
          if (out[field as string]) continue;
          const v = grab(re);
          if (v) {
            out[field as string] = field === 'height' ? normalizeHeight(v) : v;
            textFields.push(field as string);
          }
        }

        // --- Strategy 3: JSON-LD Person schema ---
        // toStr safely unwraps schema.org / JSON-LD nested objects (e.g. {"@value":"2007-08-21"})
        // so we never end up with the literal string "[object Object]".
        const toStr = (v: unknown): string => {
          if (v == null) return '';
          if (typeof v === 'string') return v.trim();
          if (typeof v === 'number' || typeof v === 'boolean') return String(v);
          if (Array.isArray(v)) return v.map(toStr).filter(Boolean).join(', ');
          if (typeof v === 'object') {
            const o = v as Record<string, unknown>;
            const candidate = o['@value'] ?? o.value ?? o.name ?? o.text
              ?? o.addressLocality ?? o.address ?? o.identifier;
            if (candidate != null) {
              const s = toStr(candidate);
              if (s) console.log(`JSON-LD: unwrapped value from object`);
              return s;
            }
            return '';
          }
          return '';
        };
        const normBirthDate = (raw: string): string => {
          if (!raw) return '';
          // Convert ISO YYYY-MM-DD to Month DD, YYYY
          const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
          if (iso) {
            const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
            const y = +iso[1], m = +iso[2], d = +iso[3];
            if (m >= 1 && m <= 12 && d >= 1 && d <= 31) return `${months[m-1]} ${d}, ${y}`;
          }
          const ym = raw.match(/^(\d{4})-(\d{2})$/);
          if (ym) {
            const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
            const m = +ym[2];
            if (m >= 1 && m <= 12) return `${months[m-1]} ${ym[1]}`;
          }
          const y4 = raw.match(/^(\d{4})$/);
          if (y4) return y4[1];
          const dm = raw.match(/^([A-Z][a-z]+\s+\d{1,2},\s*\d{4}|[A-Z][a-z]+\s+\d{4}|\d{4})/);
          return dm ? dm[1] : raw;
        };
        const ldMatches = html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
        for (const lm of ldMatches) {
          try {
            const parsed = JSON.parse(lm[1].trim());
            const items = Array.isArray(parsed) ? parsed : [parsed];
            for (const item of items) {
              if (item['@type'] === 'Person' || (Array.isArray(item['@type']) && item['@type'].includes('Person'))) {
                if (!out.fullName) { const v = toStr(item.name); if (v) { out.fullName = v; jsonLdFields.push('fullName'); } }
                if (!out.birthDate) { const v = normBirthDate(toStr(item.birthDate)); if (v) { out.birthDate = v; jsonLdFields.push('birthDate'); } }
                if (!out.birthPlace) { const v = toStr(item.birthPlace); if (v) { out.birthPlace = v; jsonLdFields.push('birthPlace'); } }
                if (!out.nationality) { const v = toStr(item.nationality); if (v) { out.nationality = v; jsonLdFields.push('nationality'); } }
                if (!out.height) { const v = toStr(item.height); if (v) { out.height = normalizeHeight(v); jsonLdFields.push('height'); } }
                if (!out.profession) { const v = toStr(item.jobTitle); if (v) { out.profession = v; jsonLdFields.push('profession'); } }
              }
            }
          } catch { /* ignore malformed JSON-LD */ }
        }

        console.log(`Google KP: status=200, bytes=${html.length}, attridFields=[${attridFields.join(',')}], textFields=[${textFields.join(',')}], jsonLdFields=[${jsonLdFields.join(',')}]`);
        return Object.keys(out).length > 0 ? out : null;
      }

      // ========== 2. BING KNOWLEDGE CARD ==========
      async function fetchBingKnowledge(name: string): Promise<Record<string, string> | null> {
        const url = `https://www.bing.com/search?q=${encodeURIComponent(name)}&form=QBLH&setlang=en-US&cc=US`;
        const resp = await timedFetch(url);
        if (!resp || !resp.ok) {
          console.log(`Bing KP: status=${resp?.status ?? 'fail'} — skipping`);
          return null;
        }
        const html = await resp.text();
        if (html.length < 3000) {
          console.log(`Bing KP: empty (${html.length} bytes)`);
          return null;
        }
        // Extract the entity panel block
        const panelMatch = html.match(/<div[^>]+class=["'][^"']*b_entityTP[^"']*["'][\s\S]{0,40000}?(?=<div[^>]+class=["'][^"']*b_ans[^"']*["']|<\/body>)/i)
          || html.match(/<div[^>]+id=["']b_context["'][\s\S]{0,40000}?<\/div>\s*<\/div>/i);
        const block = panelMatch ? panelMatch[0] : '';
        if (!block) {
          console.log('Bing KP: no entity card found');
          return null;
        }
        const out: Record<string, string> = {};

        // Bing renders rows as <li><a>Label</a> value</li> or <span>Label:</span> value
        const rowRe = /<li[^>]*>([\s\S]*?)<\/li>/gi;
        let rm: RegExpExecArray | null;
        const labelMap: Record<string, string> = {
          'born': 'birthDate', 'date of birth': 'birthDate',
          'birthplace': 'birthPlace', 'place of birth': 'birthPlace',
          'height': 'height',
          'spouse': 'spouse', 'spouses': 'spouse', 'partner': 'spouse',
          'children': 'children',
          'parents': 'parents',
          'nationality': 'nationality',
          'profession': 'profession', 'occupation': 'profession',
          'full name': 'fullName',
        };
        while ((rm = rowRe.exec(block)) !== null) {
          const text = stripHtml(rm[1]);
          const colon = text.indexOf(':');
          if (colon < 1 || colon > 30) continue;
          const label = text.slice(0, colon).trim().toLowerCase();
          const value = text.slice(colon + 1).trim();
          const field = labelMap[label];
          if (field && value && !out[field]) {
            if (field === 'birthDate') {
              const dm = value.match(/^([A-Z][a-z]+\s+\d{1,2},\s*\d{4}|\d{4})/);
              out.birthDate = dm ? dm[1] : value;
              const placeM = value.match(/\)\s*,?\s*(.+)$/) || value.match(/\d{4}\s*,\s*(.+)$/);
              if (placeM && !out.birthPlace) out.birthPlace = placeM[1].replace(/^[,\s]+/, '').trim();
            } else if (field === 'height') {
              out.height = normalizeHeight(value);
            } else {
              out[field] = value.length < 300 ? value : value.slice(0, 300);
            }
          }
        }

        // itemprop fallbacks
        const ipRe = /<meta[^>]+itemprop=["'](birthDate|birthPlace|nationality|height|name)["'][^>]+content=["']([^"']+)["']/gi;
        let im: RegExpExecArray | null;
        while ((im = ipRe.exec(block)) !== null) {
          const k = im[1] === 'name' ? 'fullName' : im[1] as string;
          if (!out[k]) out[k] = k === 'height' ? normalizeHeight(im[2]) : im[2];
        }

        // Social profile links inside the entity card
        const aRe = /<a[^>]+href=["']([^"']+)["'][^>]*>/gi;
        const socialMap: Array<[RegExp, string]> = [
          [/(?:https?:\/\/)?(?:www\.)?instagram\.com\/[A-Za-z0-9_.]+\/?/i, 'instagram'],
          [/(?:https?:\/\/)?(?:www\.)?facebook\.com\/[A-Za-z0-9_.\-]+\/?/i, 'facebook'],
          [/(?:https?:\/\/)?(?:www\.)?(?:twitter|x)\.com\/[A-Za-z0-9_]+\/?/i, 'twitter'],
          [/(?:https?:\/\/)?(?:www\.)?youtube\.com\/(?:channel\/|user\/|@)[A-Za-z0-9_\-]+\/?/i, 'youtube'],
          [/(?:https?:\/\/)?(?:www\.)?tiktok\.com\/@[A-Za-z0-9_.]+\/?/i, 'tiktok'],
        ];
        let am: RegExpExecArray | null;
        while ((am = aRe.exec(block)) !== null) {
          let href = am[1];
          // Bing wraps externals in /ck/a?...&u=<encoded>
          const uMatch = href.match(/[?&]u=([^&]+)/);
          if (uMatch) {
            try { href = decodeURIComponent(uMatch[1].replace(/^a1/, '')); } catch { /* ignore */ }
          }
          for (const [re, key] of socialMap) {
            if (out[key]) continue;
            const m = href.match(re);
            if (m) { out[key] = m[0].startsWith('http') ? m[0] : `https://${m[0]}`; break; }
          }
        }

        console.log(`Bing KP: bytes=${html.length}, parsedFields=[${Object.keys(out).join(',')}]`);
        return Object.keys(out).length > 0 ? out : null;
      }

      // ========== 3. DUCKDUCKGO ==========
      async function fetchDuckDuckGo(name: string): Promise<Record<string, string> | null> {
        const out: Record<string, string> = {};
        // Stage A: Instant Answer JSON
        try {
          const iaUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(name)}&format=json&no_html=1&skip_disambig=1&t=lovable`;
          const resp = await timedFetch(iaUrl, 6000, { 'Accept': 'application/json' });
          if (resp && resp.ok) {
            const data = await resp.json();
            const labelMap: Record<string, string> = {
              'born': 'birthDate', 'birth date': 'birthDate', 'date of birth': 'birthDate',
              'birthplace': 'birthPlace', 'place of birth': 'birthPlace',
              'height': 'height',
              'spouse': 'spouse', 'spouses': 'spouse', 'partner': 'spouse',
              'children': 'children',
              'parents': 'parents', 'father': 'parents', 'mother': 'parents',
              'nationality': 'nationality', 'citizenship': 'nationality',
              'profession': 'profession', 'occupation': 'profession',
              'full name': 'fullName', 'name': 'fullName',
            };
            const items = data?.Infobox?.content || [];
            for (const it of items) {
              const label = String(it.label || '').toLowerCase().trim();
              const field = labelMap[label];
              if (!field || out[field]) continue;
              const value = String(it.value || '').trim();
              if (!value) continue;
              if (field === 'birthDate') {
                const dm = value.match(/([A-Z][a-z]+\s+\d{1,2},\s*\d{4}|\d{4})/);
                out.birthDate = dm ? dm[1] : value;
              } else if (field === 'height') {
                out.height = normalizeHeight(value);
              } else {
                out[field] = value.length < 300 ? value : value.slice(0, 300);
              }
            }
            // AbstractText sometimes has "X (born Month Day, Year, Place)..."
            const abs: string = data?.AbstractText || '';
            if (abs && !out.birthDate) {
              const m = abs.match(/born\s+([A-Z][a-z]+\s+\d{1,2},\s*\d{4})/);
              if (m) out.birthDate = m[1];
            }
            if (abs && !out.birthPlace) {
              const m = abs.match(/born[^,]*,\s*\d{4}[^,]*,\s*([A-Z][A-Za-z\s,.]{3,80}?)(?:\.|\)|\s+(?:and|is|was))/);
              if (m) out.birthPlace = m[1].trim();
            }
            // Social URLs anywhere in the IA response
            const socialDomains: Array<[RegExp, string]> = [
              [/(?:https?:\/\/)?(?:www\.)?instagram\.com\/[A-Za-z0-9_.]+\/?/i, 'instagram'],
              [/(?:https?:\/\/)?(?:www\.)?facebook\.com\/[A-Za-z0-9_.\-]+\/?/i, 'facebook'],
              [/(?:https?:\/\/)?(?:www\.)?(?:twitter|x)\.com\/[A-Za-z0-9_]+\/?/i, 'twitter'],
              [/(?:https?:\/\/)?(?:www\.)?youtube\.com\/(?:channel\/|user\/|@)[A-Za-z0-9_\-]+\/?/i, 'youtube'],
              [/(?:https?:\/\/)?(?:www\.)?tiktok\.com\/@[A-Za-z0-9_.]+\/?/i, 'tiktok'],
            ];
            const blob = JSON.stringify(data);
            for (const [re, key] of socialDomains) {
              if (out[key]) continue;
              const m = blob.match(re);
              if (m) out[key] = m[0].startsWith('http') ? m[0] : `https://${m[0]}`;
            }
          }
        } catch (e) {
          console.log('DDG IA failed:', e instanceof Error ? e.message : e);
        }
        console.log(`DDG: parsedFields=[${Object.keys(out).join(',')}]`);
        return Object.keys(out).length > 0 ? out : null;
      }

      // ========== 3b. YAHOO SEARCH (best-effort HTML scrape) ==========
      async function fetchYahooSearch(name: string): Promise<Record<string, string> | null> {
        const out: Record<string, string> = {};
        try {
          const url = `https://search.yahoo.com/search?p=${encodeURIComponent(name + ' biography')}`;
          const resp = await timedFetch(url, 8000, {
            'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml',
            'Accept-Language': 'en-US,en;q=0.9',
          });
          if (!resp || !resp.ok) {
            console.log(`Yahoo: status=${resp?.status ?? 'fail'} — skipping`);
            return null;
          }
          const html = await resp.text();
          if (!html || html.length < 500) {
            console.log(`Yahoo: empty (${html.length} bytes)`);
            return null;
          }
          // Strip tags to plain text for snippet/regex extraction
          const text = html
            .replace(/<script[\s\S]*?<\/script>/gi, ' ')
            .replace(/<style[\s\S]*?<\/style>/gi, ' ')
            .replace(/<[^>]+>/g, ' ')
            .replace(/&nbsp;/g, ' ')
            .replace(/&amp;/g, '&')
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, "'")
            .replace(/\s+/g, ' ');

          // birthDate
          const bdFull = text.match(/\bborn\s+(?:on\s+)?((?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+\d{4})\b/i);
          if (bdFull) out.birthDate = bdFull[1];
          else {
            const bdYear = text.match(/\bborn\s+(?:in\s+)?(\d{4})\b/i);
            if (bdYear) out.birthDate = bdYear[1];
          }
          // birthPlace
          const bp = text.match(/\bborn\s+(?:on\s+)?(?:[A-Z][a-z]+\s+\d{1,2},?\s+\d{4}|\d{4})\s+in\s+([A-Z][A-Za-z\s,.'-]{3,80}?)(?:\.|,\s+(?:and|is|was|she|he))/);
          if (bp) out.birthPlace = bp[1].trim();
          // height — look in a window around the word "height"/"tall"
          const htCtx = text.match(/\b(?:height|tall)\b[^.]{0,80}/i);
          const htExtracted = htCtx ? extractHeight(htCtx[0]) : null;
          if (htExtracted) {
            out.height = htExtracted;
            console.log(`Bio height: source=wikipedia value="${htExtracted}"`);
          } else if (htCtx) {
            console.log(`Bio height: wikipedia matched 'height' context but no pattern, raw="${htCtx[0].slice(0, 120)}"`);
          }

          // spouse
          const sp = text.match(/\b(?:spouse|wife|husband|married to)\s*[:\-]?\s*([A-Z][A-Za-z'’\-]+(?:\s+[A-Z][A-Za-z'’\-]+){1,3})\b/);
          if (sp) out.spouse = sp[1].trim();
          // profession
          const prof = text.match(/\b(actor|actress|musician|singer|rapper|songwriter|comedian|author|writer|director|producer|entrepreneur|businessman|businesswoman|politician|athlete|model|youtuber|streamer|chef|journalist)\b/i);
          if (prof) out.profession = prof[1].toLowerCase();

          // Social URLs in raw HTML
          const socialDomains: Array<[RegExp, string]> = [
            [/(?:https?:\/\/)?(?:www\.)?instagram\.com\/[A-Za-z0-9_.]+\/?/i, 'instagram'],
            [/(?:https?:\/\/)?(?:www\.)?facebook\.com\/[A-Za-z0-9_.\-]+\/?/i, 'facebook'],
            [/(?:https?:\/\/)?(?:www\.)?(?:twitter|x)\.com\/[A-Za-z0-9_]+\/?/i, 'twitter'],
            [/(?:https?:\/\/)?(?:www\.)?youtube\.com\/(?:channel\/|user\/|@)[A-Za-z0-9_\-]+\/?/i, 'youtube'],
            [/(?:https?:\/\/)?(?:www\.)?tiktok\.com\/@[A-Za-z0-9_.]+\/?/i, 'tiktok'],
          ];
          for (const [re, key] of socialDomains) {
            if (out[key]) continue;
            const m = html.match(re);
            if (m) out[key] = m[0].startsWith('http') ? m[0] : `https://${m[0]}`;
          }

          console.log(`Yahoo: bytes=${html.length}, parsedFields=[${Object.keys(out).join(',')}]`);
        } catch (e) {
          console.log('Yahoo failed:', e instanceof Error ? e.message : e);
        }
        return Object.keys(out).length > 0 ? out : null;
      }

      // Detect non-Latin script in a string. Allows basic Latin + extended Latin
      // (Latin-1 Supplement, Latin Extended A/B), common punctuation, spaces,
      // hyphens, apostrophes and dots. Rejects CJK, Cyrillic, Arabic, Devanagari,
      // Hebrew, Thai, Korean, etc.
      const containsNonLatin = (s: string): boolean => {
        if (!s) return false;
        return /[^\u0000-\u024F\u1E00-\u1EFF\s.,'’\-()]/.test(s);
      };

      // ========== 4. WIKIPEDIA / WIKIDATA ==========
      async function fetchWikipedia(name: string): Promise<Record<string, string> | null> {

        const out: Record<string, string> = {};

        // Stage 1: Wikidata entity lookup — verified against the topic name so we
        // never inherit a different person's (empty) family data, which is what
        // happened when "DC Curry" matched the entity labelled "Don Curry".
        let qid: string | null = null;
        {
          const sUrl = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(name)}&language=en&format=json&limit=5&origin=*`;
          const sData = await wikiJson(sUrl, 8000, 3, 'wd-search');
          const hits: any[] = Array.isArray(sData?.search) ? sData.search : [];
          const norm = (s: string) => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
          const topicTokens = norm(name).split(' ').filter(t => t.length >= 2);
          const matches = (h: any): boolean => {
            const hay = norm([h?.label, h?.match?.text, ...(Array.isArray(h?.aliases) ? h.aliases : [])].filter(Boolean).join(' '));
            const hayTokens = new Set(hay.split(' ').filter(Boolean));
            return topicTokens.every(t => hayTokens.has(t));
          };
          // Among name-matching hits, prefer the one that is actually a person:
          // "Rihanna" also matches the entity for the female given name, which
          // carries no family claims at all.
          const NON_PERSON = /(given name|surname|family name|disambiguation|song|album|single|film|movie|tv series|episode|track|video game|band|character|genus|village|city|company|book)/i;
          const PERSON_HINT = /(born\s+\d{3,4}|actor|actress|singer|rapper|comedian|musician|player|politician|model|director|producer|writer|businessperson|entrepreneur|athlete|dancer|presenter|american|british|indian|canadian)/i;
          const scoreHit = (h: any): number => {
            const desc = String(h?.description || '');
            let s = 0;
            if (PERSON_HINT.test(desc)) s += 3;
            if (NON_PERSON.test(desc)) s -= 5;
            if (!desc) s -= 1;
            return s;
          };
          const candidates = hits.filter(matches);
          const verified = candidates.length
            ? [...candidates].sort((a, b) => scoreHit(b) - scoreHit(a))[0]
            : null;
          if (verified && scoreHit(verified) > -5) {
            qid = verified.id || null;
            console.log(`Bio: wikidata entity ${qid} ("${verified.label}" — ${verified.description || 'no description'}) for "${name}"`);
          } else if (hits.length) {
            noteBioReason('entity', 'no_record');
            console.log(`Bio: wikidata entity rejected as mismatch for "${name}" (top="${hits[0]?.label}") — falling back to infobox/free sources`);
          } else {
            noteBioReason('entity', 'no_wikidata');
          }

          if (!qid) console.log(`Bio: wikidata entity search found no verified match for "${name}"`);
        }


        if (qid) {
          try {
            const eUrl = `https://www.wikidata.org/wiki/Special:EntityData/${qid}.json`;
            const eData = await wikiJson(eUrl, 12000, 3, 'wd-entity');
            if (eData) {
              const claims = eData?.entities?.[qid]?.claims || {};
              const labels = eData?.entities?.[qid]?.labels?.en?.value;
              if (labels && !containsNonLatin(labels)) out.fullName = labels;


              const getMain = (p: string) => claims[p]?.[0]?.mainsnak?.datavalue?.value;
              const getAll = (p: string) => (claims[p] || []).map((c: any) => c?.mainsnak?.datavalue?.value).filter(Boolean);

              // P569 birth date
              const bd = getMain('P569');
              if (bd?.time) {
                // Format "+1935-08-20T00:00:00Z" → "August 20, 1935"
                const m = bd.time.match(/^[+-]?(\d{4})-(\d{2})-(\d{2})/);
                if (m) {
                  const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
                  const y = m[1], mo = parseInt(m[2], 10), d = parseInt(m[3], 10);
                  out.birthDate = (mo > 0 && d > 0) ? `${months[mo - 1]} ${d}, ${y}` : y;
                }
              }
              // P2048 height (quantity). Unit may be metre (Q11573), centimetre (Q174728),
              // or inch (Q218593). We must inspect the unit URI — Tom Cruise is stored as
              // "+170" with unit centimetre, which silently failed the old meters-only check.
              const ht = getMain('P2048');
              if (ht?.amount) {
                const amt = parseFloat(String(ht.amount).replace('+', ''));
                const unitUri = String(ht.unit || '');
                let cm: number | null = null;
                if (/Q11573\b/.test(unitUri)) {            // metre
                  if (amt > 0.5 && amt < 3) cm = Math.round(amt * 100);
                } else if (/Q174728\b/.test(unitUri)) {    // centimetre
                  if (amt > 50 && amt < 300) cm = Math.round(amt);
                } else if (/Q218593\b/.test(unitUri)) {    // inch
                  if (amt > 20 && amt < 120) cm = Math.round(amt * 2.54);
                } else {
                  // Unknown/unspecified unit — heuristic on magnitude.
                  if (amt > 0.5 && amt < 3) cm = Math.round(amt * 100);
                  else if (amt > 50 && amt < 300) cm = Math.round(amt);
                }
                if (cm) {
                  const totalIn = Math.round(cm / 2.54);
                  const ft = Math.floor(totalIn / 12), inch = totalIn % 12;
                  out.height = `${ft}'${inch}" (${cm} cm)`;
                  console.log(`Bio height: source=wikidata unit=${unitUri.split('/').pop() || '?'} amount=${amt} -> ${out.height}`);
                } else {
                  console.log(`Bio height: wikidata rejected amount=${amt} unit=${unitUri}`);
                }
              }

              // P21 sex/gender — fast path for common QIDs, otherwise resolved via batch label lookup below
              const genderId = getMain('P21')?.id;
              const genderFastMap: Record<string, string> = {
                Q6581097: 'Male', Q6581072: 'Female',
                Q1052281: 'Female', Q2449503: 'Male',
                Q1097630: 'Intersex', Q48270: 'Non-binary',
              };
              if (genderId && genderFastMap[genderId]) out.gender = genderFastMap[genderId];

              // P1477 (birth name) — prefer the legal full name over the page label,
              // but ONLY if it's in Latin script. Many Wikidata P1477 values are
              // stored in the subject's native script (e.g. Jackie Chan → "陳港生",
              // K-pop / J-pop / Bollywood subjects). Reject non-Latin so the
              // English page label (or downstream Latin source) wins.
              const birthNameRaw = getMain('P1477');
              const birthNameText = (typeof birthNameRaw === 'string') ? birthNameRaw : (birthNameRaw?.text || '');
              let p1477NonLatin = false;
              if (birthNameText && birthNameText.trim()) {
                const v = birthNameText.trim();
                if (containsNonLatin(v)) {
                  p1477NonLatin = true;
                  console.log(`Bio fullName: rejected P1477="${v}" (non-Latin script), trying romanized fallbacks`);
                } else {
                  out.fullName = v;
                }
              }

              // Romanized fallback when P1477 was non-Latin (or absent and only the
              // English page label exists): scan Wikidata entity aliases.en for a
              // multi-word Latin name that is NOT just the page label.
              if ((p1477NonLatin || !out.fullName || out.fullName === labels) && labels) {
                const aliasesEn: string[] = (eData?.entities?.[qid]?.aliases?.en || [])
                  .map((a: any) => (a?.value || '').trim())
                  .filter(Boolean);
                const labelLc = String(labels).toLowerCase();
                const labelTokens = labelLc.split(/\s+/);
                const labelTokenSet = new Set(labelTokens);
                const labelLastToken = labelTokens[labelTokens.length - 1] || '';
                const qualified = aliasesEn.filter((a) => {
                  if (containsNonLatin(a)) return false;
                  const tokens = a.split(/\s+/);
                  if (tokens.length < 2) return false;
                  if (a.toLowerCase() === labelLc) return false;
                  // Must contain at least one token outside the page label, so we
                  // promote "Chan Kong-sang" over re-capturing "Jackie Chan".
                  return tokens.some(t => !labelTokenSet.has(t.toLowerCase()));
                });
                // Rank: prefer aliases that share the page-label surname (last token),
                // then more tokens, then longer string. Surname match picks
                // "Chan Kong-sang" over "Cheng Lung" for page label "Jackie Chan".
                qualified.sort((a, b) => {
                  const at = a.split(/\s+/).map(t => t.toLowerCase());
                  const bt = b.split(/\s+/).map(t => t.toLowerCase());
                  const aShares = labelLastToken && at.includes(labelLastToken) ? 1 : 0;
                  const bShares = labelLastToken && bt.includes(labelLastToken) ? 1 : 0;
                  if (aShares !== bShares) return bShares - aShares;
                  if (at.length !== bt.length) return bt.length - at.length;
                  return b.length - a.length;
                });
                const cand = qualified[0];
                if (cand) {
                  out.fullName = cand;
                  (out as any).__fullNameSource = 'wikidata-alias';
                  const others = qualified.slice(1, 3).join('", "');
                  console.log(`Bio fullName: alias picker chose "${cand}"${others ? ` over "${others}"` : ''} (surname-match ranked) for page label "${labels}"`);
                }
              }


              // P26 spouse claims with P580 (start) / P582 (end) qualifiers — capture
              // marriage years so we can render "Name (m. YYYY–YYYY)" like Google's KP.
              const spouseClaims = (claims['P26'] || []).slice(0, 5);
              const marriages: Array<{ id: string; start?: string; end?: string }> = [];
              for (const c of spouseClaims) {
                const id = c?.mainsnak?.datavalue?.value?.id;
                if (!id) continue;
                const startTime: string | undefined = c?.qualifiers?.P580?.[0]?.datavalue?.value?.time;
                const endTime:   string | undefined = c?.qualifiers?.P582?.[0]?.datavalue?.value?.time;
                marriages.push({
                  id,
                  start: startTime?.match(/^[+\-]?(\d{4})/)?.[1],
                  end:   endTime?.match(/^[+\-]?(\d{4})/)?.[1],
                });
              }

              // P451 unmarried partner — used as a fallback when there is no
              // P26 spouse, so long-term partners (e.g. Shakira → Gerard Piqué,
              // Rihanna → A$AP Rocky) render instead of "Not publicly disclosed".
              // Capture P580 (start) and P582 (end) qualifiers so each partner
              // can render with its own date range like marriages do.
              const partnerClaims = (claims['P451'] || []).slice(0, 6);
              const partnerships: Array<{ id: string; start?: string; end?: string }> = [];
              for (const c of partnerClaims) {
                const id = c?.mainsnak?.datavalue?.value?.id;
                if (!id) continue;
                const startTime: string | undefined = c?.qualifiers?.P580?.[0]?.datavalue?.value?.time;
                const endTime:   string | undefined = c?.qualifiers?.P582?.[0]?.datavalue?.value?.time;
                partnerships.push({
                  id,
                  start: startTime?.match(/^[+\-]?(\d{4})/)?.[1],
                  end:   endTime?.match(/^[+\-]?(\d{4})/)?.[1],
                });
              }
              const partnerIds: string[] = partnerships.map(p => p.id);

              const fatherId = getMain('P22')?.id || null;
              const motherId = getMain('P25')?.id || null;

              // Resolve referenced Q-ids (place of birth, citizenship, spouse, parents, children, occupation, gender) in one batch
              const refs: Record<string, string[]> = {
                birthPlace: [getMain('P19')?.id].filter(Boolean) as string[],
                nationality: getAll('P27').map((v: any) => v?.id).filter(Boolean),
                spouse: marriages.map(m => m.id),
                partner: partnerIds,
                father: fatherId ? [fatherId] : [],
                mother: motherId ? [motherId] : [],
                children: getAll('P40').map((v: any) => v?.id).filter(Boolean).slice(0, 6),
                profession: getAll('P106').map((v: any) => v?.id).filter(Boolean).slice(0, 3),
                gender: (!out.gender && genderId) ? [genderId] : [],
              };

              const allIds = Array.from(new Set(Object.values(refs).flat()));
              if (allIds.length > 0) {
                try {
                  // Family Q-ids get their OWN label call with retries — losing this
                  // response is what silently produced "Not publicly disclosed" for
                  // well-documented parents/spouses/children.
                  const familyIds = Array.from(new Set([...refs.spouse, ...refs.partner, ...refs.father, ...refs.mother, ...refs.children]));
                  const otherIds = allIds.filter(id => !familyIds.includes(id));
                  const labelMap: Record<string, string> = {};
                  // Multi-language labels: several partner/child entities carry no
                  // English label (e.g. Shakira's partners are labelled in Spanish),
                  // and an en-only request silently dropped those names.
                  const LABEL_LANGS = ['en', 'es', 'pt', 'fr', 'it', 'de', 'ca'];
                  const labelUrl = (ids: string[]) => `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${ids.join('|')}&props=labels&languages=${LABEL_LANGS.join('|')}&format=json&origin=*`;
                  const collect = (d: any) => {
                    const ents = d?.entities || {};
                    for (const id of Object.keys(ents)) {
                      const labels = ents[id]?.labels || {};
                      for (const lang of LABEL_LANGS) {
                        const v = labels?.[lang]?.value;
                        if (v && !containsNonLatin(v)) { labelMap[id] = v; break; }
                      }
                    }
                  };

                  let familyOk = true;
                  if (familyIds.length) {
                    const fData = await wikiJson(labelUrl(familyIds), 12000, 3, 'wd-family-labels');
                    if (fData) collect(fData);
                    else { familyOk = false; wdFamilyLookupFailed = true; }
                    console.log(`Bio: wikidata family labels ok=${familyOk} ids=${familyIds.length} resolved=${familyIds.filter(id => labelMap[id]).length}`);
                  }
                  if (otherIds.length) {
                    const oData = await wikiJson(labelUrl(otherIds), 10000, 2, 'wd-other-labels');
                    if (oData) collect(oData);
                  }
                  if (Object.keys(labelMap).length > 0 || allIds.length === 0) {
                    const labelOf = (id: string): string | null => labelMap[id] || null;
                    const join = (ids: string[]) => ids.map(labelOf).filter(Boolean).join(', ');

                    if (refs.birthPlace.length) {
                      const cityLabel = join(refs.birthPlace);
                      if (cityLabel) {
                        // Enrich the city Q-id with its admin region (P131) and
                        // country (P17) so we render "City, State, Country" the
                        // way Google's Knowledge Panel does (e.g. Tom Cruise →
                        // "Syracuse, New York, USA"). Falls back to the bare
                        // city label if the enrichment call fails.
                        out.birthPlace = cityLabel;
                        try {
                          const cityQid = refs.birthPlace[0];
                          const eUrl2 = `https://www.wikidata.org/wiki/Special:EntityData/${cityQid}.json`;
                          const eResp2 = await timedFetch(eUrl2, 6000, { 'Accept': 'application/json' });
                          if (eResp2 && eResp2.ok) {
                            const eData2 = await eResp2.json();
                            const cClaims = eData2?.entities?.[cityQid]?.claims || {};
                            // First admin entity (state / region) — use the
                            // top-level value, do not walk recursively.
                            const adminId: string | null = cClaims?.P131?.[0]?.mainsnak?.datavalue?.value?.id || null;
                            const countryId: string | null = cClaims?.P17?.[0]?.mainsnak?.datavalue?.value?.id || null;
                            const enrichIds = [adminId, countryId].filter(Boolean) as string[];
                            if (enrichIds.length > 0) {
                              const lUrl2 = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${enrichIds.join('|')}&props=labels&languages=en&format=json&origin=*`;
                              const lResp2 = await timedFetch(lUrl2, 6000, { 'Accept': 'application/json' });
                              if (lResp2 && lResp2.ok) {
                                const lData2 = await lResp2.json();
                                const adminLabel = adminId ? (lData2?.entities?.[adminId]?.labels?.en?.value || '') : '';
                                let countryLabel = countryId ? (lData2?.entities?.[countryId]?.labels?.en?.value || '') : '';
                                // Normalize common country names.
                                if (/^United States of America$/i.test(countryLabel)) countryLabel = 'USA';
                                if (/^United Kingdom$/i.test(countryLabel)) countryLabel = 'UK';
                                const parts = [cityLabel, adminLabel, countryLabel]
                                  .map(s => (s || '').trim())
                                  .filter(s => s.length > 0);
                                // Dedupe (case-insensitive) preserving order.
                                const seen = new Set<string>();
                                const finalParts = parts.filter(p => {
                                  const k = p.toLowerCase();
                                  if (seen.has(k)) return false;
                                  seen.add(k);
                                  return true;
                                });
                                if (finalParts.length > 1) {
                                  out.birthPlace = finalParts.join(', ');
                                  console.log(`Bio birthPlace enriched: "${out.birthPlace}"`);
                                }
                              }
                            }
                          }
                        } catch (e) {
                          console.log('Bio birthPlace enrichment failed:', e instanceof Error ? e.message : e);
                        }
                      }
                    }
                    if (refs.nationality.length) { const v = join(refs.nationality); if (v) out.nationality = v; }
                    if (marriages.length) {
                      // Build "Name (m. YYYY–YYYY)" / "Name (m. YYYY–present)" / "Name"
                      const parts: string[] = [];
                      for (const m of marriages) {
                        const nm = labelOf(m.id);
                        if (!nm || isSelfName(nm, name)) continue;
                        if (m.start && m.end)      parts.push(`${nm} (m. ${m.start}–${m.end})`);
                        else if (m.start)          parts.push(`${nm} (m. ${m.start}–present)`);
                        else                       parts.push(nm);
                      }
                      const formatted = parts.join(', ');
                      if (formatted) out.spouse = formatted;
                      else if (refs.spouse.length) console.log(`Bio: rejected wikidata spouse (self-only) subject="${name}"`);
                    }
                    // Fallback to unmarried partner (P451) if no spouse was set.
                    if (!out.spouse && partnerships.length) {
                      const entries = partnerships
                        .map(p => ({ name: labelOf(p.id) || '', start: p.start, end: p.end }))
                        .filter(e => e.name && !isSelfName(e.name, name));
                      if (entries.length) {
                        const formatted = formatPartnersDisplay(entries);
                        if (formatted) {
                          out.spouse = formatted;
                          console.log(`Bio: used wikidata P451 partner subject="${name}" -> "${out.spouse}"`);
                        }
                      } else {
                        noteBioReason('spouse', 'label_unresolved');
                        console.log(`Bio: wikidata partner labels unresolved subject="${name}" ids=${partnerships.map(p => p.id).join(',')}`);
                      }

                    }
                    // Parents: resolve P22 (father) + P25 (mother) separately so
                    // each gets a labeled "(Father)" / "(Mother)" tag in the output.
                    {
                      const fatherName = refs.father.length ? (labelOf(refs.father[0]) || '') : '';
                      const motherName = refs.mother.length ? (labelOf(refs.mother[0]) || '') : '';
                      const f = fatherName && !isSelfName(fatherName, name) ? fatherName : '';
                      const m = motherName && !isSelfName(motherName, name) ? motherName : '';
                      const formatted = formatParentsDisplay({ father: f, mother: m });
                      if (formatted) {
                        out.parents = formatted;
                        console.log(`Bio: wikidata parents P22/P25 subject="${name}" father="${f}" mother="${m}"`);
                      } else if (refs.father.length || refs.mother.length) {
                        console.log(`Bio: wikidata parents resolved to empty labels subject="${name}" father=${refs.father[0] || '-'} mother=${refs.mother[0] || '-'}`);
                      } else {
                        console.log(`Bio: wikidata returned no P22/P25 claims for subject="${name}"`);
                      }
                    }

                    if (refs.children.length) {
                      // Resolve gender per child via P21 (Q6581097 = male / Son, Q6581072 = female / Daughter).
                      const genderByQid: Record<string, ChildGender> = {};
                      try {
                        const gUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${refs.children.join('|')}&props=claims&format=json&origin=*`;
                        const gData = await wikiJson(gUrl, 10000, 3, 'wd-child-gender');
                        if (gData) {
                          for (const cid of refs.children) {
                            const gid = gData?.entities?.[cid]?.claims?.P21?.[0]?.mainsnak?.datavalue?.value?.id;
                            if (gid === 'Q6581097') genderByQid[cid] = 'Son';
                            else if (gid === 'Q6581072') genderByQid[cid] = 'Daughter';
                            else genderByQid[cid] = 'Child';
                          }
                        }
                      } catch (e) {
                        console.log(`Bio: wikidata child-gender batch threw: ${e instanceof Error ? e.message : String(e)}`);
                      }

                      const entries = refs.children
                        .map(cid => ({ id: cid, name: labelOf(cid) || '', gender: (genderByQid[cid] || 'Child') as ChildGender }))
                        .filter(e => e.name && !isSelfName(e.name, name))
                        .map(({ name: n, gender }) => ({ name: n, gender }));
                      const formatted = formatChildrenDisplay(entries);
                      if (formatted) {
                        out.children = formatted;
                        console.log(`Bio: wikidata P40 children resolved subject="${name}" -> "${formatted}"`);
                      } else {
                        noteBioReason('children', 'label_unresolved');
                        console.log(`Bio: wikidata children labels empty subject="${name}" ids=${refs.children.join(',')}`);
                      }
                    } else {
                      noteBioReason('children', 'no_record');
                      console.log(`Bio: wikidata returned no P40 claims for subject="${name}"`);

                    }

                    if (refs.profession.length) { const v = join(refs.profession); if (v) out.profession = v; }
                    if (refs.gender.length && !out.gender) {
                      const g = (join(refs.gender) || '').toLowerCase();
                      if (/female|woman|girl/.test(g)) out.gender = 'Female';
                      else if (/male|man|boy/.test(g)) out.gender = 'Male';
                      else if (g) out.gender = join(refs.gender);
                    }
                  } else {
                    wdFamilyLookupFailed = true;
                    console.log(`Bio: wikidata label batch returned no labels ids=${allIds.length}`);
                  }
                } catch (e) {
                  // Previously swallowed silently — this was the main reason
                  // children/parents quietly disappeared for some celebrities.
                  wdFamilyLookupFailed = true;
                  console.log(`Bio: wikidata label batch threw subject="${name}" err=${e instanceof Error ? e.message : String(e)}`);
                }

              }

              // Social handles (string-valued claims)
              const socialProps: Array<[string, string, (v: string) => string]> = [
                ['P2003', 'instagram', (v) => `https://www.instagram.com/${v.replace(/^@/, '')}/`],
                ['P2002', 'twitter',   (v) => `https://x.com/${v.replace(/^@/, '')}`],
                ['P2013', 'facebook',  (v) => `https://www.facebook.com/${v.replace(/^@/, '')}`],
                ['P2397', 'youtube',   (v) => `https://www.youtube.com/channel/${v}`],
                ['P7085', 'tiktok',    (v) => `https://www.tiktok.com/@${v.replace(/^@/, '')}`],
              ];
              for (const [prop, key, build] of socialProps) {
                const raw = getMain(prop);
                const val = typeof raw === 'string' ? raw : (raw?.text || '');
                if (val && !out[key]) out[key] = build(String(val).trim());
              }
            } else {
              wdFamilyLookupFailed = true;
              console.log(`Bio: wikidata entity fetch returned nothing qid=${qid} subject="${name}"`);
            }
          } catch (e) {
            wdFamilyLookupFailed = true;
            console.log('Wikidata entity fetch failed:', e instanceof Error ? e.message : e);
          }

        }

        // Stage 2: Wikipedia REST summary as backup for fields still missing.
        // Also runs when we need a romanized birth name (fullName missing or equal
        // to the English page label) so we can promote forms like "Chan Kong-sang".
        const needSummaryName = !out.fullName || (typeof name === 'string' && out.fullName.toLowerCase() === name.toLowerCase());
        if (!out.birthDate || !out.birthPlace || !out.profession || needSummaryName) {
          try {
            const wUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(name.replace(/\s+/g, '_'))}`;
            const wData = await wikiJson(wUrl, 9000, 3, 'wp-summary');
            if (wData) {

              const extract: string = wData?.extract || '';
              if (extract) {
                if (!out.birthDate) {
                  const m = extract.match(/born\s+([A-Z][a-z]+\s+\d{1,2},?\s+\d{4})/) || extract.match(/\(born\s+(\d{4})/);
                  if (m) out.birthDate = m[1];
                }
                if (!out.birthPlace) {
                  const m = extract.match(/born[^.]*?in\s+([A-Z][A-Za-z\s,.]{3,80}?)(?:\.|,\s*(?:is|was|and))/);
                  if (m) out.birthPlace = m[1].trim();
                }
                // Romanized birth-name harvest: "X (born <Romanized Name>; …)" or
                // "X (born <Romanized Name> on …)" or "born <Name>," patterns.
                // Accept only Latin-script multi-token names that introduce at least
                // one token not present in the current fullName (so we promote birth
                // names over re-capturing the page label).
                if (needSummaryName) {
                  const patterns: RegExp[] = [
                    /\(born\s+([A-Z][A-Za-z'’\-]+(?:\s+[A-Z][A-Za-z'’\-]+){1,4})\s*[;,]/,
                    /\(born\s+([A-Z][A-Za-z'’\-]+(?:\s+[A-Z][A-Za-z'’\-]+){1,4})\s+on\s+[A-Z]/,
                    /\bborn\s+([A-Z][A-Za-z'’\-]+(?:\s+[A-Z][A-Za-z'’\-]+){1,4})\s*[;,]/,
                  ];
                  const currentTokens = new Set((out.fullName || '').toLowerCase().split(/\s+/).filter(Boolean));
                  for (const re of patterns) {
                    const m = extract.match(re);
                    if (!m) continue;
                    const cand = m[1].trim();
                    if (containsNonLatin(cand)) continue;
                    const tokens = cand.split(/\s+/);
                    const hasNew = tokens.some(t => !currentTokens.has(t.toLowerCase()));
                    if (!hasNew) continue;
                    out.fullName = cand;
                    console.log(`Bio fullName: romanized from Wikipedia extract="${cand}"`);
                    break;
                  }
                }
              }
            }
          } catch { /* ignore */ }
        }


        console.log(`Wikipedia/Wikidata: qid=${qid || 'none'}, parsedFields=[${Object.keys(out).join(',')}]`);
        return Object.keys(out).length > 0 ? out : null;
      }

      // ========== 4b. WIKIPEDIA INFOBOX (HTML scrape via Parse API) ==========
      async function fetchWikipediaInfobox(name: string): Promise<Record<string, string> | null> {
        const out: Record<string, string> = {};
        try {
          const pageTitle = name.replace(/\s+/g, '_');
          const url = `https://en.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(pageTitle)}&prop=text&section=0&format=json&origin=*`;
          const data = await wikiJson(url, 12000, 3, 'wp-infobox');
          if (!data) return null;

          const html: string = data?.parse?.text?.['*'] || '';
          if (!html) return null;
          const tableMatch = html.match(/<table[^>]*class="[^"]*infobox[^"]*"[\s\S]*?<\/table>/i);
          if (!tableMatch) return null;
          const table = tableMatch[0];
          const stripHtml = (s: string, keepParens = true) => {
            let t = s.replace(/<style[\s\S]*?<\/style>/gi, '')
              .replace(/<sup[\s\S]*?<\/sup>/gi, '')
              .replace(/<br\s*\/?>/gi, ', ')
              .replace(/<li[^>]*>/gi, '• ')
              .replace(/<\/li>/gi, ' ')
              .replace(/<[^>]+>/g, '')
              .replace(/&nbsp;/g, ' ')
              .replace(/&amp;/g, '&')
              .replace(/&#39;|&apos;/g, "'")
              .replace(/&quot;/g, '"')
              .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
              .replace(/\[\d+\]/g, '')
              .replace(/\s+/g, ' ')
              .replace(/^[•,\s]+|[•,\s]+$/g, '')
              .trim();
            if (!keepParens) t = t.replace(/\s*\([^)]*\)/g, '').trim();
            return t;
          };
          // Walk every <tr ...>...</tr> and pull the FIRST direct <th> + <td> pair.
          // Use a depth-aware scan so nested tables inside cells don't pollute the match.
          const rows: Array<[string, string, string]> = [];
          const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
          let trM: RegExpExecArray | null;
          while ((trM = trRe.exec(table)) !== null) {
            const inner = trM[1];
            // Skip <tr>s that begin a nested table (no <th>/<td> at top level)
            const thM = inner.match(/<th\b[^>]*>([\s\S]*?)<\/th>/i);
            const tdM = inner.match(/<td\b[^>]*>([\s\S]*?)<\/td>/i);
            if (!thM || !tdM) continue;
            const label = stripHtml(thM[1]).toLowerCase();
            const value = stripHtml(tdM[1]);
            if (label && value && label.length < 60) rows.push([label, value, tdM[1]]);
          }
          let father = '', mother = '';
          const unmatched: string[] = [];
          for (const [label, value, rawCell] of rows) {
            if (/^height\b/.test(label) && !out.height) {
              const cm = value.match(/(\d{2,3})\s*cm/i);
              const ftin = value.match(/(\d)\s*ft\s*(\d{1,2})\s*in/i) || value.match(/(\d)['′]\s*(\d{1,2})/);
              if (ftin) {
                const ft = parseInt(ftin[1], 10), inch = parseInt(ftin[2], 10);
                const cmCalc = cm ? cm[1] : Math.round((ft * 12 + inch) * 2.54);
                out.height = `${ft}'${inch}" (${cmCalc} cm)`;
              } else if (cm) {
                const totalIn = Math.round(parseInt(cm[1], 10) / 2.54);
                out.height = `${Math.floor(totalIn / 12)}'${totalIn % 12}" (${cm[1]} cm)`;
              } else {
                out.height = value;
              }
            } else if (/spouse|partner/.test(label) && !out.spouse) {
              // Preserve Wikipedia's "<small>(m. YYYY–YYYY)</small>" spans before
              // stripHtml drops them. Match each <a>Name</a> ... (m. YYYY[–YYYY])
              // pair in the raw cell HTML for "Name (m. YYYY–YYYY)" rendering.
              const spouseParts: string[] = [];
              const aWithDateRe = /<a\b[^>]*>([^<]+)<\/a>[^<]*(?:<small>)?\s*\(\s*m\.?\s*([0-9]{4})\s*[–\-—]\s*(present|[0-9]{4})\s*\)/gi;
              let am: RegExpExecArray | null;
              while ((am = aWithDateRe.exec(rawCell)) !== null) {
                const nm = am[1].trim();
                if (nm) spouseParts.push(`${nm} (m. ${am[2]}–${am[3].toLowerCase() === 'present' ? 'present' : am[3]})`);
              }
              if (spouseParts.length) out.spouse = spouseParts.join(', ');
              else out.spouse = value;
            } else if (/^children\b/.test(label) && !out.children) {
              out.children = value;
            } else if (/^(parents?|family|relatives?)\b/.test(label) && !out.parents) {
              out.parents = value;
            } else if (/^father\b/.test(label)) {
              father = value;
            } else if (/^mother\b/.test(label)) {
              mother = value;
            } else if (/born/.test(label)) {
              if (!out.birthDate) {
                const d = value.match(/([A-Z][a-z]+\s+\d{1,2},?\s+\d{4})/) || value.match(/(\d{1,2}\s+[A-Z][a-z]+\s+\d{4})/) || value.match(/(\d{4})/);
                if (d) out.birthDate = d[1];
              }
              if (!out.birthPlace) {
                // (a) "...<year>, <Place>" or (b) tail after the year without a comma
                // (e.g. "...1954 Victoria Peak, British Hong Kong").
                const a = value.match(/\d{4}\s*\(?[^)]*\)?\s*[,\)]\s*(.+)$/);
                const b = value.match(/\d{4}\s*(?:\(.*?\)\s*)?[,\s]+([A-Z][^,]+(?:,\s*[A-Z][^,]+){0,3})\s*$/);
                const place = (a?.[1] || b?.[1] || '').trim();
                if (place && place.length >= 3) out.birthPlace = place;
              }
              {
                // Romanized name often leads the Born cell (e.g. "Chan Kong-sang 7 April 1954 ...")
                // Override Wikidata-alias-sourced fullName since the infobox Born line
                // is the canonical romanized birth name on Wikipedia.
                const aliasSourced = (out as any).__fullNameSource === 'wikidata-alias';
                if (!out.fullName || aliasSourced) {
                  const fn = value.match(/^([A-Z][A-Za-z\u2019\u2018\-]+(?:\s+[A-Z][A-Za-z\u2019\u2018\-]+){1,4})\s+(?:\d{1,2}\s+[A-Z][a-z]+\s+\d{4}|[A-Z][a-z]+\s+\d{1,2},?\s+\d{4})/);
                  if (fn && !/[^\u0000-\u024F\u1E00-\u1EFF\s.,\u2019\u2018\-()]/.test(fn[1])) {
                    const newName = fn[1].trim();
                    if (aliasSourced && out.fullName && newName.toLowerCase() !== out.fullName.toLowerCase()) {
                      console.log(`Bio fullName: Wikipedia infobox "${newName}" overrides Wikidata-alias "${out.fullName}"`);
                    }
                    out.fullName = newName;
                    (out as any).__fullNameSource = 'wikipedia-infobox';
                  }
                }
              }
            } else {
              if (unmatched.length < 8) unmatched.push(label);
            }
          }
          if (!out.parents && (father || mother)) {
            const formatted = formatParentsDisplay({ father, mother });
            if (formatted) out.parents = formatted;
          }

          if (unmatched.length) console.log(`Wikipedia infobox: unmatched labels=[${unmatched.join('|')}]`);
        } catch (e) {
          console.log('Wikipedia infobox failed:', e instanceof Error ? e.message : e);
        }
        console.log(`Wikipedia infobox: rows scanned, parsedFields=[${Object.keys(out).join(',')}]`);
        return Object.keys(out).length > 0 ? out : null;
      }

      // ========== 5. SEARLO.TECH (gated by SEARLO_API_KEY) ==========
      const SEARLO_API_KEY = Deno.env.get('SEARLO_API_KEY');
      let searloCallCount = 0;
      // Bio-cascade share of the global Searlo. Kept below the global
      // budget so data-critical net-worth/research queries always keep room; the
      // free cascade (Wikipedia/Wikidata/IMDb/FamousBirthdays/Bing/DDG) runs first.
      const SEARLO_MAX_CALLS = 4;


      // Normalize Searlo response into a common items[] shape, regardless of which
      // key the API uses (items / results / organic / data.results / web.results / etc).
      function pickSearloItems(j: any): Array<{ title: string; link: string; snippet: string }> {
        if (!j || typeof j !== 'object') return [];
        const candidates: any[] = [
          j.items, j.results, j.organic, j.organic_results,
          j?.data?.items, j?.data?.results, j?.data?.organic,
          j?.web?.results, j?.web?.items, j?.search?.results,
        ];
        let raw: any[] | null = null;
        for (const c of candidates) {
          if (Array.isArray(c) && c.length > 0) { raw = c; break; }
        }
        if (!raw) return [];
        return raw.map((r: any) => ({
          title: String(r?.title || r?.name || r?.heading || ''),
          link: String(r?.link || r?.url || r?.href || r?.displayed_link || ''),
          snippet: String(r?.snippet || r?.description || r?.text || r?.excerpt || ''),
        })).filter(r => r.link || r.snippet || r.title);
      }

      let lastSearloAt = 0;
      // Global Searlo in-flight throttle. Cap concurrent calls at 2 to stop the
      // bio/socials/family/research subsystems from self-DDOSing into 429 storms,
      // which both wastes wall time and bloats memory with buffered retries.
      let searloInFlight = 0;
      const searloWaiters: Array<() => void> = [];
      async function acquireSearloSlot(): Promise<void> {
        if (searloInFlight < 2) { searloInFlight++; return; }
        await new Promise<void>(resolve => searloWaiters.push(resolve));
        searloInFlight++;
      }
      function releaseSearloSlot(): void {
        searloInFlight--;
        const next = searloWaiters.shift();
        if (next) next();
      }
      // Bio-cascade search read. Buys nothing of its own: it serves the single
      // shared paid query for this post, ranked for the caller's field.
      async function fetchSearloWeb(query: string, _opts: { timeoutMs?: number; retries?: number } = {}): Promise<any | null> {
        if (!useResearch) return null;
        if (!SEARLO_API_KEY) return null;
        const pool = await ensureEvidencePool(subjectHintFromQuery(query));
        if (!pool) return null;
        const items = evidenceItemsFor(query, 12).map(it => ({ title: it.title, link: it.link, snippet: it.snippet }));
        if (items.length === 0) return null;
        const j: any = { ...(pool.json && typeof pool.json === 'object' ? pool.json : {}) };
        j.__items = items;
        console.log(`Evidence read (0 credits): bio query "${query.substring(0, 70)}" → ${items.length} pooled results`);
        return j;
      }

      // Walk an arbitrary object to find the first nested object whose keys look like a knowledge block
      function findKnowledgeBlock(obj: any): any | null {
        const targetKeys = ['knowledge_graph','knowledgeGraph','entity','entity_card','entityCard','infobox','answer_box','answerBox'];
        const seen = new Set<any>();
        const walk = (n: any): any | null => {
          if (!n || typeof n !== 'object' || seen.has(n)) return null;
          seen.add(n);
          for (const k of targetKeys) {
            if (n[k] && typeof n[k] === 'object') return n[k];
          }
          if (Array.isArray(n)) {
            for (const it of n) { const r = walk(it); if (r) return r; }
          } else {
            for (const v of Object.values(n)) { const r = walk(v); if (r) return r; }
          }
          return null;
        };
        return walk(obj);
      }

      function flattenKB(block: any): Record<string, string> {
        // Normalize KB into label→value pairs (case-insensitive label keys)
        const out: Record<string, string> = {};
        const cleanVal = (v: any): string => {
          if (v == null) return '';
          if (typeof v === 'string') return v.replace(/\[\d+\]/g, '').replace(/\s+/g, ' ').trim();
          if (Array.isArray(v)) return v.map(cleanVal).filter(Boolean).join(', ');
          if (typeof v === 'object') {
            if ('value' in v) return cleanVal(v.value);
            if ('text' in v) return cleanVal(v.text);
            if ('name' in v) return cleanVal(v.name);
            return '';
          }
          return String(v);
        };
        const setLbl = (lbl: string, val: string) => {
          const k = lbl.toLowerCase().trim();
          if (k && val && !out[k]) out[k] = val;
        };
        // Direct key map
        for (const [k, v] of Object.entries(block || {})) {
          const cv = cleanVal(v);
          if (cv) setLbl(k, cv);
        }
        // Common nested arrays of {label/title, value}
        for (const arrKey of ['attributes','facts','rows','items','properties']) {
          const arr = (block as any)?.[arrKey];
          if (Array.isArray(arr)) {
            for (const r of arr) {
              const lbl = r?.label || r?.title || r?.name || r?.key;
              const val = cleanVal(r?.value ?? r?.text ?? r?.content);
              if (lbl && val) setLbl(String(lbl), val);
            }
          }
        }
        return out;
      }

      function extractSearloKnowledge(json: any): Record<string, string> | null {
        if (!json) return null;
        const block = findKnowledgeBlock(json);
        if (!block) return null;
        const kv = flattenKB(block);
        const out: Record<string, string> = {};
        const get = (...labels: string[]): string => {
          for (const l of labels) { if (kv[l]) return kv[l]; }
          return '';
        };
        const spouse = get('spouse','spouse(s)','spouses','partner');
        if (spouse) out.spouse = spouse;
        const children = get('children');
        if (children) out.children = children;
        const father = get('father'); const mother = get('mother');
        const parents = get('parents','parent(s)') || [father, mother].filter(Boolean).join(', ');
        if (parents) out.parents = parents;
        const height = get('height');
        if (height) out.height = height;
        const gender = get('gender','sex');
        if (gender) out.gender = /female|woman/i.test(gender) ? 'Female' : /male|man/i.test(gender) ? 'Male' : gender;
        const nat = get('nationality');
        if (nat) out.nationality = nat;
        const occ = get('occupation','occupations','profession');
        if (occ) out.profession = occ;
        const born = get('born','date of birth','birthdate','birthday');
        if (born) {
          const d = born.match(/([A-Z][a-z]+\s+\d{1,2},?\s+\d{4})/) || born.match(/(\d{4})/);
          if (d) out.birthDate = d[1];
          const p = born.match(/\d{4}\s*\(?[^)]*\)?\s*[,\)]\s*(.+)$/);
          if (p) out.birthPlace = p[1].trim();
        }
        const bp = get('place of birth','birthplace');
        if (bp && !out.birthPlace) out.birthPlace = bp;
        const name = get('full name','name');
        if (name) out.fullName = name;
        return Object.keys(out).length > 0 ? out : null;
      }

      // ===== Self-name guards (prevent "Spouse: Dreka Gates" when subject IS Dreka Gates) =====
      function normalizeNameForSelf(s: string): string {
        return String(s || '')
          .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .replace(/[^a-z0-9\s]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
      }
      function isSelfName(value: string, subject: string): boolean {
        const v = normalizeNameForSelf(value);
        const s = normalizeNameForSelf(subject);
        if (!v || !s) return false;
        if (v === s) return true;
        if (v.length >= 4 && (s === v || s.split(' ').join('') === v.split(' ').join(''))) return true;
        const vt = v.split(' ').filter(Boolean);
        const st = new Set(s.split(' ').filter(Boolean));
        if (vt.length === 0 || st.size === 0) return false;
        const overlap = vt.filter(t => st.has(t)).length;
        return overlap >= 2 && overlap / vt.length >= 0.8;
      }
      function filterSelfFromList(value: string, subject: string): string {
        if (!value) return value;
        const parts = value.split(/\s*(?:,|\band\b)\s*/i).map(p => p.trim()).filter(Boolean);
        const kept = parts.filter(p => !isSelfName(p, subject));
        return kept.join(', ');
      }

      // NOTE: Subject-specific hardcoded partner overrides were intentionally removed.
      // Partner/spouse resolution is fully driven by the general pipeline:
      //   Wikidata P26 (spouse) -> P451 (unmarried partner)
      //   -> Wikipedia infobox parse -> web snippet extraction with confidence gate.
      // Do NOT re-add per-person `if (/name/.test(...)) return ...` branches here.


      // Status-phrase guard: rejects descriptive values like "Legally Married to Another",
      // "Currently Single", "Undisclosed", etc. that are not actual person names.
      const STATUS_PHRASE_RE = /\b(married|another|separated|divorced|widowed|engaged|dating|single|unmarried|unknown|undisclosed|private|none|n\/a|legally|currently|reportedly|allegedly|relationship|partnered|status|not\s+disclosed|prefer(s)?\s+not)\b/i;
      function looksLikeStatusPhrase(value: string): boolean {
        if (!value) return false;
        return STATUS_PHRASE_RE.test(value);
      }
      // Cross-field contamination guard: returns true if the value for `field` matches
      // (by isSelfName-style overlap) any value already stored in another family field.
      function crossContaminates(field: 'spouse' | 'parents' | 'children', value: string, bio: Record<string, string>): string | null {
        if (!value) return null;
        const others: Array<'spouse' | 'parents' | 'children'> =
          field === 'parents' ? ['spouse', 'children'] :
          field === 'children' ? ['spouse', 'parents'] :
          ['parents', 'children'];
        const parts = value.split(/\s*(?:,|\band\b|\/|;)\s*/i).map(s => s.trim()).filter(Boolean);
        for (const o of others) {
          const otherVal = (bio?.[o] || '').trim();
          if (!otherVal || /^unknown$/i.test(otherVal)) continue;
          const otherParts = otherVal.split(/\s*(?:,|\band\b|\/|;)\s*/i).map(s => s.trim()).filter(Boolean);
          for (const p of parts) {
            for (const op of otherParts) {
              if (isSelfName(p, op) || isSelfName(op, p)) return o;
            }
          }
        }
        return null;
      }

      // Validates a value is one or more proper-noun person names.
      // Allows parenthetical annotations like "(m. YYYY-YYYY)" and
      // "(Long-Term Relationship, Never Married)" — these are stripped before
      // the name shape check so accented/Unicode names (Piqué) and stage names
      // with $/./- (A$AP Rocky, A.J. McLean) still pass.
      function looksLikePersonName(value: string): boolean {
        if (!value) return false;
        const stripped = value.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
        if (!stripped) return false;
        // STATUS_PHRASE_RE is tested only on the OUTSIDE-of-parentheses portion,
        // so labels like "(Long-Term Relationship, Never Married)" don't trip it.
        if (STATUS_PHRASE_RE.test(stripped)) return false;
        const entries = stripped.split(/\s*(?:,|\band\b|\/|;)\s*/i).map(s => s.trim()).filter(Boolean);
        if (entries.length === 0) return false;
        // Unicode-aware: \p{L} matches letters in any script (é, ñ, ü, etc.).
        // Allow $ and digits to support stage names like A$AP Rocky, will.i.am, 50 Cent.
        const nameRe = /^[\p{L}$][\p{L}\p{M}'’\-.$0-9]+(?:\s+[\p{L}$0-9][\p{L}\p{M}'’\-.$0-9]*){0,4}$/u;
        return entries.every(e => nameRe.test(e));
      }
      // Variant that also strips parentheticals before status-phrase check.
      // Used to validate values that may legitimately carry a "(Long-Term
      // Relationship, Never Married)" or "(m. YYYY)" tail.
      function looksLikeStatusPhraseOuter(value: string): boolean {
        if (!value) return false;
        const outer = value.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
        if (!outer) return false;
        return STATUS_PHRASE_RE.test(outer);
      }

      function extractSearloSnippets(json: any, subject: string = ''): Record<string, string> | null {
        if (!json) return null;
        const items: any[] = (json as any).__items || pickSearloItems(json);
        if (!Array.isArray(items) || items.length === 0) return null;
        const text = items.slice(0, 10)
          .map((r: any) => `${r?.title || ''}. ${r?.snippet || r?.description || ''}`)
          .join('\n');
        // Subject-proximity guard: ensure regex matches for spouse/children/parents
        // come from a snippet that actually mentions the subject. Prevents pulling
        // family values from unrelated search hits (a major source of hallucinations).
        const subjTokens = (subject || '').trim().split(/\s+/).filter(t => t.length >= 3);
        const subjLast = subjTokens[subjTokens.length - 1] || '';
        const matchNearSubject = (matchIndex: number, matchLen: number): boolean => {
          if (!subjLast) return true;
          const winStart = Math.max(0, matchIndex - 250);
          const winEnd = Math.min(text.length, matchIndex + matchLen + 250);
          const win = text.slice(winStart, winEnd);
          const escaped = subjLast.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          return new RegExp(`\\b${escaped}\\b`, 'i').test(win);
        };
        const out: Record<string, string> = {};
        // Page-title / SEO artifact words that frequently get glued to scraped snippets.
        const ARTIFACT_RE = /\b(Biography|Bio|Wiki(?:pedia)?|Net\s*Worth|Networth|Career|Height|Age|Family|Children|Parents|Husband|Wife|Spouse|Profile|IMDb|Fandom|Facts|Lifestyle|Salary|Quotes)\b/i;
        const subjLastLower = subjLast.toLowerCase();
        const containsSubjectLast = (v: string): boolean => {
          if (!subjLastLower) return false;
          const escaped = subjLastLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          return new RegExp(`\\b${escaped}\\b`, 'i').test(v);
        };
        // Spouse: require an explicit label or "(m. YYYY)" proximity to avoid false positives.
        const spouseStop = /\b(where|what|when|shall|will|can|the|a|an|and|or|but|for|with)\b/i;
        const spouseMatch =
          text.match(/\bSpouse(?:\(s\))?\s*[:\-]\s*([A-Z][A-Za-z'’\-.]+(?:\s+[A-Z][A-Za-z'’\-.]+){1,3})(?:\s*\(m\.\s*\d{4}\))?/) ||
          text.match(/\b(?:wife|husband)\s+(?:is|was)\s+([A-Z][A-Za-z'’\-.]+(?:\s+[A-Z][A-Za-z'’\-.]+){1,3})/i) ||
          text.match(/\b(?:and his|and her)\s+(?:wife|husband|spouse)\s+([A-Z][A-Za-z'’\-.]+(?:\s+[A-Z][A-Za-z'’\-.]+){1,3})/i) ||
          text.match(/\bmarried\s+to\s+([A-Z][A-Za-z'’\-.]+(?:\s+[A-Z][A-Za-z'’\-.]+){1,3})/i) ||
          text.match(/([A-Z][A-Za-z'’\-.]+(?:\s+[A-Z][A-Za-z'’\-.]+){1,3})\s*\(m\.\s*\d{4}\)/);
        if (spouseMatch && !spouseStop.test(spouseMatch[1])) {
          let sv = spouseMatch[1].trim().replace(/^(?:to|the|a|an|his|her)\s+/i, '').trim();
          const commonNoun = /^(husband|wife|spouse|partner|boyfriend|girlfriend|ex|fiance|fiancee)$/i;
          const hasCapName = /\b[A-Z][a-z]+\b/.test(sv);
          const nearSubj = matchNearSubject(spouseMatch.index ?? 0, spouseMatch[0]?.length || 0);
          if (sv && isSelfName(sv, subject)) {
            console.log(`Bio: rejected self-as-spouse value="${sv}" subject="${subject}" (snippets)`);
          } else if (!nearSubj) {
            console.log(`Bio: rejected spouse "${sv}" — snippet does not mention subject "${subject}"`);
          } else if (ARTIFACT_RE.test(sv)) {
            console.log(`Bio: rejected spouse "${sv}" — page-title artifact word`);
          } else if (sv && !commonNoun.test(sv) && hasCapName) {
            // Note: do NOT reject just because spouse's last name == subject's
            // last name — spouses commonly share a surname. `isSelfName` above
            // already rejects the subject's own full name.
            out.spouse = sv;
          }
        }
        // Children
        const childrenM =
          text.match(/\bChildren\s*[:\-]?\s*(\d+(?:\s*,?\s*including\s+[A-Z][A-Za-z'’\-.\s,]+)?)/) ||
          text.match(/\bchildren\s*(?:are|include|:)?\s*([A-Z][A-Za-z'’\-]+(?:(?:,\s*|\s+and\s+)[A-Z][A-Za-z'’\-]+){0,5})/i) ||
          text.match(/\b(?:father|mother)\s+of\s+([A-Z][A-Za-z'’\-]+(?:(?:,\s*|\s+and\s+)[A-Z][A-Za-z'’\-]+){0,4})/i) ||
          text.match(/\bhas\s+(\d+)\s+(?:children|kids|daughters?|sons?)\b/i);
        if (childrenM) {
          let cv = childrenM[1].trim();
          const pureInt = /^\d+$/.test(cv);
          const intWithNames = /^\d+\s*\([A-Z][^)]+\)$/.test(cv);
          const nameList = /^[A-Z][A-Za-z'’\-]+(?:(?:,\s*|\s+and\s+)[A-Z][A-Za-z'’\-]+){0,5}$/.test(cv);
          const intIncluding = /^\d+\s*,?\s*including\s+[A-Z]/i.test(cv);
          const nearSubjC = matchNearSubject(childrenM.index ?? 0, childrenM[0]?.length || 0);
          if (!nearSubjC) {
            console.log(`Bio: rejected children "${cv}" — snippet does not mention subject "${subject}"`);
          } else if (!pureInt && ARTIFACT_RE.test(cv)) {
            console.log(`Bio: rejected children "${cv}" — page-title artifact word`);
          } else {
            // Note: children commonly share the subject's surname — don't reject
            // the entire list for that reason. filterSelfFromList below handles
            // the case where the subject's own name is mistakenly included.
            if (!pureInt) {
              const filtered = filterSelfFromList(cv, subject);
              if (filtered !== cv) console.log(`Bio: stripped self from children list "${cv}" -> "${filtered}" subject="${subject}"`);
              cv = filtered;
            }
            if (cv && (pureInt || intWithNames || nameList || intIncluding)) out.children = cv;
          }
        }
        // Parents — broadened to catch more public-bio phrasings:
        //   "Parents: X and Y"
        //   "his/her parents are X and Y"
        //   "son/daughter of X and Y"
        //   "born to X and Y"
        //   "father is X, mother is Y"  (composed below)
        //   "His father, X, ..." / "Her mother, Y, ..."
        const parents =
          text.match(/\bParents?\s*[:\-]\s*([A-Z][A-Za-z'’\-.\s,&]+?)(?=\s{2,}|\.|$)/) ||
          text.match(/\b(?:his|her|their)?\s*parents?\s+(?:are|were|include|named)\s+([^.;\n]{4,120})/i) ||
          text.match(/\b(?:son|daughter|child)\s+of\s+([A-Z][A-Za-z'’\-.]+(?:\s+[A-Z][A-Za-z'’\-.]+)?(?:\s+and\s+[A-Z][A-Za-z'’\-.]+(?:\s+[A-Z][A-Za-z'’\-.]+)?)?)/i) ||
          text.match(/\bborn\s+to\s+([A-Z][A-Za-z'’\-.]+(?:\s+[A-Z][A-Za-z'’\-.]+)?\s+and\s+[A-Z][A-Za-z'’\-.]+(?:\s+[A-Z][A-Za-z'’\-.]+)?)/i) ||
          text.match(/\b(?:his|her)\s+father,?\s+([A-Z][A-Za-z'’\-.]+(?:\s+[A-Z][A-Za-z'’\-.]+){0,2}),?\s+and\s+(?:his|her)?\s*mother,?\s+([A-Z][A-Za-z'’\-.]+(?:\s+[A-Z][A-Za-z'’\-.]+){0,2})/i) ||
          text.match(/\bfather(?:'s name)?\s+(?:is|was)\s+([A-Z][A-Za-z'’\-.]+(?:\s+[A-Z][A-Za-z'’\-.]+){0,2})[^.\n]{0,80}?\bmother(?:'s name)?\s+(?:is|was)\s+([A-Z][A-Za-z'’\-.]+(?:\s+[A-Z][A-Za-z'’\-.]+){0,2})/i);
        // If we caught the dual-capture "father ... mother" pattern, combine.
        if (parents && parents[2] && !/^[A-Z][A-Za-z'’\-.]+(?:\s+|,|and)/i.test(parents[1] + ' ' + parents[2])) {
          // no-op; combination handled below via parents[1] only
        }
        if (parents && parents[2] && !(parents[0] || '').toLowerCase().includes('parents')) {
          // father+mother dual capture — concatenate
          (parents as any)[1] = `${parents[1].trim()}, ${parents[2].trim()}`;
        }
        if (parents) {
          let pv = parents[1].trim().replace(/\s+/g, ' ');
          // Reject if surrounding context (±50 chars) suggests spouse/marriage rather than parentage.
          const idx = parents.index ?? -1;
          if (idx >= 0) {
            const ctx = text.slice(Math.max(0, idx - 50), idx + (parents[0]?.length || 0) + 50);
            if (/\b(wife|husband|spouse|married|partner|fianc[eé]e?)\b/i.test(ctx) && !/\b(son|daughter|born to|child of|parents?\s*[:\-])/i.test(parents[0] || '')) {
              console.log(`Bio: rejected parents from-context "${pv}" subject="${subject}" (spouse-context)`);
              pv = '';
            }
          }
          if (pv && !matchNearSubject(parents.index ?? 0, parents[0]?.length || 0)) {
            console.log(`Bio: rejected parents "${pv}" — snippet does not mention subject "${subject}"`);
            pv = '';
          }
          if (pv && ARTIFACT_RE.test(pv)) {
            console.log(`Bio: rejected parents "${pv}" — page-title artifact word`);
            pv = '';
          }
          // Note: parents commonly share the subject's surname (e.g. "Lacy Kirk
          // Curry, Dorothy Davis Curry" for Dell Curry). Rejecting on surname
          // overlap discards valid data. filterSelfFromList below removes any
          // segment that equals the subject's own full name.
          if (pv) {
          const filteredP = filterSelfFromList(pv, subject);
          if (filteredP !== pv) console.log(`Bio: stripped self from parents "${pv}" -> "${filteredP}" subject="${subject}"`);
          pv = filteredP;
          const proseWords = /\b(both|highly|political|activists?|professors?|teachers?|was|were|is|are|became|raised|known|famous|prominent|popular)\b/i;
          const startsCapital = /^[A-Z]/.test(pv);
          const hasUnknown = /\bunknown\b/i.test(pv);
          if (pv.length >= 6 && startsCapital && !proseWords.test(pv) && !hasUnknown && !/\b(and|or|the|of|with|but|for)$/i.test(pv)) {
            if (/\sand\s/i.test(pv) || /,/.test(pv)) {
              const segs = pv.split(/\sand\s|,/i).map(s => s.trim()).filter(Boolean);
              const ok = (s: string) => s && s.trim().split(/\s+/).length >= 2;
              if (segs.every(ok)) out.parents = pv;
            } else {
              out.parents = pv;
            }
          }
          }
        }
        // Height
        const ftin = text.match(/\b(\d)\s*(?:ft|feet|')\s*(\d{1,2})\s*(?:in|inches|"|″)?/i);
        const cm = text.match(/\b(\d{2,3})\s*cm\b/);
        if (ftin) {
          const ft = parseInt(ftin[1], 10), inch = parseInt(ftin[2], 10);
          const cmCalc = cm ? cm[1] : Math.round((ft * 12 + inch) * 2.54);
          out.height = `${ft}'${inch}" (${cmCalc} cm)`;
        } else if (cm) {
          const totalIn = Math.round(parseInt(cm[1], 10) / 2.54);
          out.height = `${Math.floor(totalIn / 12)}'${totalIn % 12}" (${cm[1]} cm)`;
        }

        // Full name
        const fullName =
          text.match(/\bFull\s+name\s*[:\-]\s*([A-Z][A-Za-z'’\-.]+(?:\s+[A-Z][A-Za-z'’\-.]+){1,4})/i) ||
          text.match(/\bborn\s+([A-Z][A-Za-z'’\-.]+(?:\s+[A-Z][A-Za-z'’\-.]+){1,4})\s+on\s+[A-Z]/);
        if (fullName) out.fullName = fullName[1].trim();

        // Birth date
        const birthDate =
          text.match(/\bborn\s+(?:on\s+)?([A-Z][a-z]+\s+\d{1,2},?\s+\d{4})/) ||
          text.match(/\b(?:DOB|Date of Birth|Birthday)\s*[:\-]\s*([A-Z][a-z]+\s+\d{1,2},?\s+\d{4})/i) ||
          text.match(/\(\s*b\.\s*([A-Z][a-z]+\s+\d{1,2},?\s+\d{4})\s*\)/) ||
          text.match(/\bborn\s+(?:on\s+)?(\d{1,2}\s+[A-Z][a-z]+\s+\d{4})/);
        if (birthDate) out.birthDate = birthDate[1].trim();

        // Birth place
        const birthPlace =
          text.match(/\bborn\s+(?:[^.;\n]{0,40}?)\s+in\s+([A-Z][A-Za-z'’\-.\s]+(?:,\s*[A-Z][A-Za-z'’\-.\s]+){0,2})/) ||
          text.match(/\b(?:Birthplace|Place of Birth)\s*[:\-]\s*([A-Z][A-Za-z'’\-.\s]+(?:,\s*[A-Z][A-Za-z'’\-.\s]+){0,2})/i);
        if (birthPlace) {
          const v = birthPlace[1].trim().replace(/\s{2,}.*$/, '').replace(/\.$/, '');
          if (v.length >= 3 && v.length <= 80) out.birthPlace = v;
        }

        // Nationality
        const natLabel = text.match(/\bNationality\s*[:\-]\s*([A-Z][A-Za-z\-]+)/i);
        if (natLabel) out.nationality = natLabel[1].trim();
        else {
          const demonyms = ['American','British','English','Scottish','Irish','Welsh','Canadian','Australian','Indian','Pakistani','Chinese','Japanese','Korean','Filipino','Vietnamese','Thai','Indonesian','Malaysian','Singaporean','French','German','Italian','Spanish','Portuguese','Brazilian','Mexican','Argentine','Argentinian','Chilean','Colombian','Peruvian','Venezuelan','Cuban','Jamaican','Russian','Ukrainian','Polish','Czech','Hungarian','Romanian','Greek','Turkish','Israeli','Lebanese','Iranian','Saudi','Egyptian','Moroccan','Nigerian','Ghanaian','Kenyan','Ethiopian','South African','Dutch','Belgian','Swiss','Austrian','Swedish','Norwegian','Danish','Finnish','Icelandic'];
          const reNat = new RegExp(`\\b(${demonyms.join('|')})\\b`, 'i');
          const m = text.match(reNat);
          if (m) out.nationality = m[1];
        }

        // Profession
        const profession =
          text.match(/\b(?:Occupation|Profession)\s*[:\-]\s*([A-Za-z][A-Za-z,\s\-/]{3,80})/i) ||
          text.match(/\bis\s+(?:an?\s+)?(?:American|British|Canadian|Australian|Indian|French|German|Italian|Spanish|Brazilian|Mexican|Russian|Chinese|Japanese|Korean|Nigerian|South African)?\s*((?:rapper|singer|songwriter|actor|actress|musician|comedian|YouTuber|TikToker|streamer|content creator|entrepreneur|businessman|businesswoman|politician|athlete|basketball player|football player|soccer player|baseball player|director|film director|producer|writer|author|journalist|model|chef|designer|DJ)(?:\s+and\s+(?:rapper|singer|songwriter|actor|actress|musician|comedian|YouTuber|TikToker|streamer|entrepreneur|director|producer|writer|model|DJ))?)/i);
        if (profession) {
          const v = profession[1].trim().replace(/[.,;].*$/, '');
          if (v.length >= 3 && v.length <= 80) out.profession = v.toLowerCase();
        }

        // Gender via pronoun frequency
        const malePronouns = (text.match(/\b(?:he|his|him|himself)\b/gi) || []).length;
        const femalePronouns = (text.match(/\b(?:she|her|hers|herself)\b/gi) || []).length;
        if (malePronouns >= 3 && malePronouns > femalePronouns * 2) out.gender = 'Male';
        else if (femalePronouns >= 3 && femalePronouns > malePronouns * 2) out.gender = 'Female';

        return Object.keys(out).length > 0 ? out : null;
      }

      function extractSearloSocials(json: any): Record<string, string> | null {
        if (!json) return null;
        const blob = JSON.stringify(json);
        const out: Record<string, string> = {};
        const patterns: Array<[string, RegExp, (h: string) => string]> = [
          ['instagram', /https?:\/\/(?:www\.)?instagram\.com\/([A-Za-z0-9_.]{2,30})\/?/i, h => `https://www.instagram.com/${h}/`],
          ['facebook',  /https?:\/\/(?:www\.|m\.)?facebook\.com\/([A-Za-z0-9.]{2,40})\/?/i, h => `https://www.facebook.com/${h}`],
          ['twitter',   /https?:\/\/(?:www\.)?(?:twitter|x)\.com\/([A-Za-z0-9_]{2,20})\/?/i, h => `https://x.com/${h}`],
          ['youtube',   /https?:\/\/(?:www\.|m\.)?youtube\.com\/(@[A-Za-z0-9_.\-]{2,40}|channel\/[A-Za-z0-9_\-]{2,40}|user\/[A-Za-z0-9_\-]{2,40}|c\/[A-Za-z0-9_\-]{2,40})\/?/i, h => `https://www.youtube.com/${h}`],
          ['tiktok',    /https?:\/\/(?:www\.)?tiktok\.com\/(@[A-Za-z0-9_.]{2,30})\/?/i, h => `https://www.tiktok.com/${h}`],
        ];
        const reserved = new Set(['share','explore','reel','reels','p','tv','stories','watch','sharer','intent','home','about','help','privacy','terms','login','signup','search','hashtag','tag','channel','user','c','embed','feed']);
        for (const [key, re, build] of patterns) {
          const m = blob.match(re);
          if (m) {
            const handle = m[1].replace(/^@/, '').toLowerCase();
            if (!reserved.has(handle) && handle.length >= 2) out[key] = build(m[1]);
          }
        }
        return Object.keys(out).length > 0 ? out : null;
      }

      // ========== IMDb BIO PAGE ==========
      async function fetchImdbBio(name: string): Promise<Record<string, string> | null> {
        try {
          // Step A: locate name id (nm\d+). FREE FIRST — IMDb's own suggestion
          // endpoint resolves a name to an nm id at no cost; paid search is only a
          // fallback when that returns nothing.
          let nmId: string | null = null;
          try {
            const slug = name.toLowerCase().replace(/[^a-z0-9 ]+/g, '').trim().replace(/\s+/g, '_');
            const first = slug.charAt(0) || 'a';
            const sugUrl = `https://v3.sg.media-imdb.com/suggestion/x/${encodeURIComponent(slug)}.json?includeVideos=0`;
            const sr = await timedFetch(sugUrl, 7000, { 'Accept': 'application/json' });
            if (sr && sr.ok) {
              const sj: any = await sr.json();
              const hit = (Array.isArray(sj?.d) ? sj.d : []).find((d: any) => typeof d?.id === 'string' && /^nm\d+$/.test(d.id));
              if (hit) { nmId = hit.id; console.log(`[${name}] IMDb: nmId ${nmId} from free suggestion API`); }
            } else {
              console.log(`[${name}] IMDb suggestion (${first}): status=${sr?.status ?? 'fail'}`);
            }
          } catch (e) {
            console.log(`[${name}] IMDb suggestion failed:`, e instanceof Error ? e.message : e);
          }
          if (!nmId && SEARLO_API_KEY && searloCallCount < SEARLO_MAX_CALLS) {
            const j = await fetchSearloWeb(`"${name}" site:imdb.com/name`, { timeoutMs: 8000, retries: 0 });
            const items = (j as any)?.__items || pickSearloItems(j || {});
            for (const it of items) {
              const link: string = it?.link || it?.url || '';
              const m = link.match(/imdb\.com\/name\/(nm\d+)/i);
              if (m) { nmId = m[1]; break; }
            }
          }
          if (!nmId) { console.log(`[${name}] IMDb: no nmId found`); return null; }

          const url = `https://www.imdb.com/name/${nmId}/bio/`;
          const resp = await timedFetch(url, 9000, { 'Accept-Language': 'en-US,en;q=0.9' });
          if (!resp || !resp.ok) { console.log(`[${name}] IMDb: status=${resp?.status ?? 'fail'}`); return null; }
          const html = await resp.text();
          if (html.length < 2000) { console.log(`[${name}] IMDb: empty body`); return null; }

          const out: Record<string, string> = {};
          const text = stripHtml(html);

          // Born: "Born July 31, 1986 in Baton Rouge, Louisiana, USA"
          const bornM = text.match(/Born\s+([A-Z][a-z]+\s+\d{1,2},\s*\d{4})(?:\s+in\s+([A-Z][^.\n]{3,120}?))?(?=\s{2,}|\n|\.|Died|Birth)/);
          if (bornM) {
            out.birthDate = bornM[1].trim();
            if (bornM[2]) out.birthPlace = bornM[2].replace(/\s+/g, ' ').trim();
          }
          // Birth Name
          const fullM = text.match(/Birth Name\s+([A-Z][A-Za-z'’\-]+(?:\s+[A-Z][A-Za-z'’\-]+){1,4})/);
          if (fullM) out.fullName = fullM[1].trim();
          // Height: "Height 5′ 5″ (1.65 m)"
          const heightM = text.match(/Height\s+([0-9'′\"\u2032\u2033\.\s]+(?:\(([\d.]+)\s*m\))?)/);
          if (heightM) out.height = normalizeHeight(heightM[1]);
          // Spouse: extract first spouse name (block can list multiple with dates)
          const spouseM = text.match(/Spouse(?:\s*\(\d+\))?\s+([A-Z][A-Za-z'’\-]+(?:\s+[A-Z][A-Za-z'’\-]+){0,3})(?:\s*\(|\s+\d{1,2}\s+[A-Z])/);
          if (spouseM) out.spouse = spouseM[1].trim();
          // Children: try "Children" label, or "X children" mention
          const childM = text.match(/Children\s+([A-Z][A-Za-z'’\-]+(?:[,\s]+(?:and\s+)?[A-Z][A-Za-z'’\-]+){0,4})/)
            || text.match(/(?:has|have)\s+(\d+)\s+children?/i);
          if (childM) out.children = childM[1].trim();
          // Parents: rare but sometimes present
          const parentsM = text.match(/Parents?\s+([A-Z][A-Za-z'’\-]+(?:\s+[A-Z][A-Za-z'’\-]+)*(?:\s*,\s*[A-Z][A-Za-z'’\-]+(?:\s+[A-Z][A-Za-z'’\-]+)*)?)/);
          if (parentsM) out.parents = parentsM[1].trim();
          // Nicknames
          const nickM = text.match(/Nicknames?\s+([A-Z][^\n]{1,60})/);
          if (nickM && !out.fullName) {/* ignore */}

          console.log(`[${name}] IMDb (${nmId}): parsedFields=[${Object.keys(out).join(',')}]`);
          return Object.keys(out).length > 0 ? out : null;
        } catch (e) {
          console.log(`[${name}] IMDb error:`, e instanceof Error ? e.message : e);
          return null;
        }
      }

      // ========== FAMOUSBIRTHDAYS ==========
      async function fetchFamousBirthdays(name: string): Promise<Record<string, string> | null> {
        try {
          const slug = name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
          let url = `https://www.famousbirthdays.com/people/${slug}.html`;
          let resp = await timedFetch(url, 8000);

          // Fallback 1 (FREE): FamousBirthdays' own search page returns the
          // canonical /people/<slug>.html link without spending a credit.
          if (!resp || resp.status === 404) {
            try {
              const sr = await timedFetch(`https://www.famousbirthdays.com/search?q=${encodeURIComponent(name)}`, 8000);
              if (sr && sr.ok) {
                const shtml = await sr.text();
                const m = shtml.match(/famousbirthdays\.com\/people\/[a-z0-9\-]+\.html/i)
                  || shtml.match(/href=["']\/people\/([a-z0-9\-]+)\.html["']/i);
                const found = m ? (m[0].startsWith('famousbirthdays') ? `https://www.${m[0]}` : `https://www.famousbirthdays.com/people/${m[1]}.html`) : '';
                if (found) {
                  url = found;
                  resp = await timedFetch(url, 8000);
                  console.log(`[${name}] FamousBirthdays: resolved via free site search (0 credits)`);
                }
              }
            } catch { /* ignore */ }
          }

          // Fallback 2 (PAID): locate canonical URL via Searlo
          if ((!resp || resp.status === 404) && SEARLO_API_KEY && searloCallCount < SEARLO_MAX_CALLS) {
            const j = await fetchSearloWeb(`"${name}" site:famousbirthdays.com`, { timeoutMs: 8000, retries: 0 });
            const items = (j as any)?.__items || pickSearloItems(j || {});
            for (const it of items) {
              const link: string = it?.link || it?.url || '';
              const m = link.match(/famousbirthdays\.com\/people\/[a-z0-9\-]+\.html/i);
              if (m) { url = `https://www.${m[0]}`; resp = await timedFetch(url, 8000); break; }
            }
          }
          if (!resp || !resp.ok) { console.log(`[${name}] FamousBirthdays: status=${resp?.status ?? 'fail'}`); return null; }
          const html = await resp.text();
          if (html.length < 2000) return null;
          const out: Record<string, string> = {};

          // Birthday block
          const birthM = html.match(/<a[^>]+href=["'][^"']*\/(?:january|february|march|april|may|june|july|august|september|october|november|december)\d+\.html["'][^>]*>([^<]+)<\/a>[^<]*<a[^>]+>(\d{4})<\/a>/i);
          if (birthM) out.birthDate = `${birthM[1].trim()}, ${birthM[2]}`;

          // Birthplace
          const bpM = html.match(/Birthplace[\s\S]{0,200}?<a[^>]*>([^<]+)<\/a>/i);
          if (bpM) out.birthPlace = bpM[1].trim();

          // About / Family Life paragraph
          const familyBlockM = html.match(/Family Life[\s\S]{0,1500}?<\/p>/i)
            || html.match(/<div[^>]+class=["'][^"']*bio[^"']*["'][\s\S]{0,3000}?<\/div>/i);
          const familyText = familyBlockM ? stripHtml(familyBlockM[0]) : '';
          if (familyText) {
            const sM = familyText.match(/married\s+(?:to\s+)?([A-Z][A-Za-z'’\-]+(?:\s+[A-Z][A-Za-z'’\-]+){0,2})/i);
            if (sM) out.spouse = sM[1].trim();
            const kidsM = familyText.match(/(?:has|have)\s+(?:a\s+)?(?:son|daughter|child|kids?|children)s?\s+(?:named\s+)?([A-Z][A-Za-z'’\-]+(?:[,\s]+(?:and\s+)?[A-Z][A-Za-z'’\-]+){0,4})/i)
              || familyText.match(/(?:son|daughter)s?\s+named\s+([A-Z][A-Za-z'’\-]+(?:[,\s]+(?:and\s+)?[A-Z][A-Za-z'’\-]+){0,4})/i);
            if (kidsM) out.children = kidsM[1].trim();
            const fM = familyText.match(/(?:father|dad)(?:'s name)?(?:\s+is)?\s+([A-Z][A-Za-z'’\-]+(?:\s+[A-Z][A-Za-z'’\-]+)?)/i);
            const mM = familyText.match(/(?:mother|mom)(?:'s name)?(?:\s+is)?\s+([A-Z][A-Za-z'’\-]+(?:\s+[A-Z][A-Za-z'’\-]+)?)/i);
            if (fM && mM) out.parents = `${fM[1].trim()}, ${mM[1].trim()}`;
            else if (fM) out.parents = fM[1].trim();
            else if (mM) out.parents = mM[1].trim();
          }

          console.log(`[${name}] FamousBirthdays: parsedFields=[${Object.keys(out).join(',')}]`);
          return Object.keys(out).length > 0 ? out : null;
        } catch (e) {
          console.log(`[${name}] FamousBirthdays error:`, e instanceof Error ? e.message : e);
          return null;
        }
      }

      // ========== Free targeted family probe (no paid credits) ==========
      // The generic name-only free scrapes miss recent marriages/births because
      // the family words never appear in a bare-name SERP. This runs explicit
      // family queries against Bing + DuckDuckGo HTML and reuses the existing
      // snippet extractor (with its subject-proximity + anti-hallucination rules).
      async function fetchFreeFamilyProbe(name: string, missing: string[]): Promise<Record<string, string> | null> {
        const queries: string[] = [];
        if (missing.includes('spouse')) queries.push(`"${name}" husband wife spouse married`);
        if (missing.includes('children')) queries.push(`"${name}" children son daughter`);
        if (missing.includes('parents')) queries.push(`"${name}" parents father mother`);
        if (!queries.length) return null;
        const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
        const toText = (html: string) => html
          .replace(/<script[\s\S]*?<\/script>/gi, ' ')
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .replace(/<[^>]+>/g, ' ')
          .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
          .replace(/\s+/g, ' ')
          .slice(0, 20000);
        const grab = async (url: string): Promise<string> => {
          try {
            const resp = await timedFetch(url, 8000, {
              'User-Agent': UA,
              'Accept': 'text/html,application/xhtml+xml',
              'Accept-Language': 'en-US,en;q=0.9',
            });
            if (!resp || !resp.ok) return '';
            const html = await resp.text();
            return html && html.length > 500 ? toText(html) : '';
          } catch { return ''; }
        };
        const urls: string[] = [];
        for (const q of queries) {
          urls.push(`https://www.bing.com/search?q=${encodeURIComponent(q)}&setlang=en-US&cc=US`);
          urls.push(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`);
        }
        const texts = (await Promise.allSettled(urls.map(grab)))
          .map(r => (r.status === 'fulfilled' ? r.value : ''))
          .filter(Boolean);
        if (!texts.length) {
          console.log(`[${name}] free family probe: no usable results`);
          return null;
        }
        const items = texts.map(t => ({ title: '', snippet: t }));
        const extracted = extractSearloSnippets({ __items: items }, name) || {};
        const out: Record<string, string> = {};
        for (const k of ['spouse', 'partner', 'children', 'parents']) {
          if (missing.includes(k === 'partner' ? 'spouse' : k) && extracted[k]) out[k] = extracted[k];
        }
        console.log(`[${name}] free family probe: queries=${queries.length} pages=${texts.length} filled=[${Object.keys(out).join(',')}]`);
        return Object.keys(out).length ? out : null;
      }

      // ========== Cascade runner ==========

      async function runBioCascade(name: string): Promise<{ data: Record<string, string>; sources: Record<string, string>; sufficient: boolean; diag: Record<string, unknown> }> {
        if (batchMode === 'assemble' && batchPrepared.bioCascade) {
          console.log('Batch assemble: reusing cached bio cascade result');
          return { ...batchPrepared.bioCascade, sufficient: true };
        }
        const sources: Record<string, string> = {};
        const merged: Record<string, string> = {};
        for (const k of Object.keys(bioFieldReasons)) delete bioFieldReasons[k];
        wdFamilyLookupFailed = false;


        // Remembered facts for this subject from previous runs. Used only as a
        // LAST-RESORT fallback so a transient lookup failure can't regress the
        // At-a-Glance family rows back to "Not publicly disclosed".
        const cachedFacts = await loadBioFacts(name);
        const FAMILY_FIELDS = ['spouse', 'children', 'parents'];
        const hasVal = (k: string) => !!(merged[k] || '').trim();
        // "Settled" = the family rows are not silently missing because a lookup
        // failed. Cached values count, so a known subject doesn't re-probe.
        const familySettled = () => {
          if (wdFamilyLookupFailed) return false;
          return FAMILY_FIELDS.every(k => hasVal(k) || !!cachedFacts[k]);
        };


        const merge = (src: Record<string, string> | null, label: string) => {
          if (!src) return;
          for (const [k, v] of Object.entries(src)) {
            if (v && v.trim() && !/^unknown$/i.test(v.trim()) && !merged[k]) {
              // Never let a non-Latin fullName win — keep waiting for a Latin source.
              if (k === 'fullName' && containsNonLatin(v.trim())) {
                console.log(`Bio merge: skipped non-Latin fullName="${v.trim()}" from ${label}`);
                continue;
              }
              // Central junk guard: a work's title as a Full Name ("Tom Cruise: All
              // the World's A Stage") or a scraped sentence fragment as a spouse
              // ("Mimi Rogers From") never enters the fact box.
              if (isJunkBioFact(k, v.trim())) {
                console.log(`Bio merge: rejected junk ${k}="${v.trim()}" from ${label}`);
                continue;
              }
              merged[k] = v.trim();
              sources[k] = label;
            }
          }
        };



        // Step 1: Wikipedia (Wikidata + REST summary + Infobox) — PRIMARY authoritative source
        const [wiki, wikiInfo] = await Promise.allSettled([
          fetchWikipedia(name),
          fetchWikipediaInfobox(name),
        ]);
        if (wiki.status === 'fulfilled') merge(wiki.value, 'wikidata');
        if (wikiInfo.status === 'fulfilled') merge(wikiInfo.value, 'wiki-infobox');

        // Birth-place reconciliation: when Wikidata's P19 → P131/P17 enrichment
        // and Wikipedia's hand-written infobox disagree, trust whichever is MORE
        // specific. The infobox usually has the full "City, Region, Country" form
        // (e.g. Jackie Chan → infobox "Victoria Peak, British Hong Kong" vs.
        // wikidata bare "Hong Kong"); prefer it when it has more comma segments
        // OR contains the wikidata value as a tail substring.
        try {
          const wikiBP   = (wiki.status === 'fulfilled' && wiki.value && (wiki.value as Record<string, string>).birthPlace) || '';
          const infoBP   = (wikiInfo.status === 'fulfilled' && wikiInfo.value && (wikiInfo.value as Record<string, string>).birthPlace) || '';
          if (wikiBP && infoBP && wikiBP !== infoBP) {
            const wikiCommas = (wikiBP.match(/,/g) || []).length;
            const infoCommas = (infoBP.match(/,/g) || []).length;
            const infoContainsWiki = infoBP.toLowerCase().includes(wikiBP.toLowerCase());
            if (infoCommas > wikiCommas || infoContainsWiki) {
              console.log(`Bio birthPlace reconcile: wikidata="${wikiBP}" → infobox="${infoBP}" (more specific)`);
              merged.birthPlace = infoBP;
              sources.birthPlace = 'wiki-infobox';
            } else {
              // Last-token country mismatch still wins for infobox (original rule).
              const lastTok = (s: string) => (s.split(',').pop() || '').trim().toLowerCase().replace(/[.\s]+$/, '');
              const wc = lastTok(wikiBP), ic = lastTok(infoBP);
              const matches = wc === ic || wc.includes(ic) || ic.includes(wc);
              if (!matches) {
                console.log(`Bio birthPlace conflict: wikidata="${wikiBP}" vs infobox="${infoBP}" → using infobox`);
                merged.birthPlace = infoBP;
                sources.birthPlace = 'wiki-infobox';
              }
            }
          } else if (!wikiBP && infoBP) {
            merged.birthPlace = infoBP;
            sources.birthPlace = 'wiki-infobox';
          }
        } catch (e) {
          console.log('Bio birthPlace reconciliation error:', e instanceof Error ? e.message : e);
        }

        // Full-name guard: if the cascade landed on a non-Latin fullName (e.g.
        // a Wikidata label fallback in CJK script), prefer the Wikipedia infobox
        // fullName if it's Latin, otherwise clear it so downstream sources or the
        // topic-derived English name win.
        if (merged.fullName && containsNonLatin(merged.fullName)) {
          const infoFN = (wikiInfo.status === 'fulfilled' && wikiInfo.value && (wikiInfo.value as Record<string, string>).fullName) || '';
          if (infoFN && !containsNonLatin(infoFN)) {
            console.log(`Bio fullName: replaced non-Latin "${merged.fullName}" with infobox "${infoFN}"`);
            merged.fullName = infoFN;
            sources.fullName = 'wiki-infobox';
          } else {
            console.log(`Bio fullName: clearing non-Latin "${merged.fullName}" (no Latin alternative yet)`);
            delete merged.fullName;
            delete sources.fullName;
          }
        }

        // Page-label override: if merged.fullName is just the page label (e.g.
        // "Jackie Chan") AND wiki-infobox has a longer Latin name with at least
        // one new token (e.g. "Chan Kong-sang"), promote the infobox form.
        try {
          const labelLc = String(name || '').trim().toLowerCase();
          const currentFn = (merged.fullName || '').trim();
          const isJustLabel = currentFn && currentFn.toLowerCase() === labelLc;
          if (isJustLabel || !currentFn) {
            const infoFN = (wikiInfo.status === 'fulfilled' && wikiInfo.value && (wikiInfo.value as Record<string, string>).fullName) || '';
            if (infoFN && !containsNonLatin(infoFN) && infoFN.toLowerCase() !== labelLc) {
              const curTokens = new Set(currentFn.toLowerCase().split(/\s+/).filter(Boolean));
              const hasNew = infoFN.split(/\s+/).some(t => !curTokens.has(t.toLowerCase()));
              if (hasNew) {
                console.log(`Bio fullName: page-label override "${currentFn || '(empty)'}" → infobox "${infoFN}"`);
                merged.fullName = infoFN;
                sources.fullName = 'wiki-infobox';
              }
            }
          }
        } catch (e) {
          console.log('Bio fullName page-label override error:', e instanceof Error ? e.message : e);
        }

        const wikiKeyCount = ['birthDate','birthPlace','spouse','children','parents','height']
          .filter(k => merged[k]).length;
        console.log(`[${name}] Bio source wikipedia: filled=[${Object.keys(merged).join(',')}] keyFields=${wikiKeyCount}`);


        // Step 2: IMDb bio — secondary
        const imdbNeeded = ['fullName','birthDate','birthPlace','height','spouse','children','parents']
          .some(k => !merged[k]);
        if (imdbNeeded) {
          const imdb = await fetchImdbBio(name);
          if (imdb) {
            const before = Object.keys(merged).length;
            merge(imdb, 'imdb');
            console.log(`[${name}] Bio source imdb: added=${Object.keys(merged).length - before} fields`);
          }
        }

        // Step 3: FamousBirthdays — tertiary
        const fbNeeded = ['birthDate','birthPlace','spouse','children','parents','height']
          .some(k => !merged[k]);
        if (fbNeeded) {
          const fb = await fetchFamousBirthdays(name);
          if (fb) {
            const before = Object.keys(merged).length;
            merge(fb, 'famousbirthdays');
            console.log(`[${name}] Bio source famousbirthdays: added=${Object.keys(merged).length - before} fields`);
          }
        }

        // Focused height-only repair: famous figures often have everything filled EXCEPT
        // height, then short-circuit past the Searlo height probe. Run one targeted query
        // up-front so the sufficiency shortcut can still apply without losing height.
        const runHeightProbe = async (label: string) => {
          if (merged.height) return;
          if (!SEARLO_API_KEY || searloCallCount >= SEARLO_MAX_CALLS) return;
          try {
            const j = await fetchSearloWeb(`${name} height feet inches site:wikipedia.org OR site:imdb.com OR site:famousbirthdays.com OR site:celebheights.com`, { timeoutMs: 9000, retries: 1 });
            const items: any[] = (j as any)?.__items || pickSearloItems(j || {});
            const blob = items.slice(0, 10).map(r => `${r?.title || ''}. ${r?.snippet || r?.description || ''}`).join('\n');
            const h = extractHeight(blob);
            if (h) {
              merged.height = h;
              sources.height = `searlo-height-probe:${label}`;
              console.log(`Bio height: source=searlo-height-probe(${label}) value="${h}"`);
            } else {
              console.log(`Bio height: searlo-height-probe(${label}) found no parsable height`);
            }
          } catch (e) {
            console.log(`Bio height probe error:`, e instanceof Error ? e.message : e);
          }
        };

        // Single exit point: apply the remembered-facts fallback, persist newly
        // confirmed facts, and emit per-field diagnostics.
        const finish = async (sufficient: boolean, stage: string) => {
          // Birth-place hygiene: some Wikipedia infoboxes put the birth date and an
          // "(age NN)" fragment in the same cell, which leaked into the row
          // (e.g. "February 20, 1988 (age&#160;38), Saint Michael, Barbados").
          if (merged.birthPlace) {
            const before = merged.birthPlace;
            let bp = before
              .replace(/&#160;|&nbsp;/g, ' ')
              .replace(/\(\s*age[^)]*\)/gi, '')
              .replace(/^[^A-Za-z]*(?:[A-Z][a-z]+\s+\d{1,2},?\s*)?\d{4}\s*[,;)\s]*/, '')
              .replace(/^\d{1,2}\s+[A-Z][a-z]+\s+\d{4}\s*[,;)\s]*/, '')
              .replace(/\s{2,}/g, ' ')
              .replace(/^[,\s]+|[,\s]+$/g, '');
            if (bp.length >= 3) {
              if (bp !== before) console.log(`Bio birthPlace cleanup: "${before}" → "${bp}"`);
              merged.birthPlace = bp;
            }
          }
          // Namesake protection: when no structured entity backs this subject, an
          // AI-supplied full name whose given name contradicts the topic (e.g.
          // "DC Curry" -> "Donald Lamont Curry", the boxer) means the family facts
          // belong to someone else. Drop them rather than publish a wrong name.
          const nameTokens = (s: string) => String(s || '').toLowerCase().normalize('NFKD')
            .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
          const fullNameConflicts = (): boolean => {
            const fnSrc = sources['fullName'] || '';
            if (!merged.fullName || /^(wikidata|wikipedia|imdb|famousbirthdays)/i.test(fnSrc)) return false;
            const topic = nameTokens(name);
            const full = nameTokens(merged.fullName);
            if (!topic.length || !full.length) return false;
            return topic.some(t => !full.some(f => f === t || f.startsWith(t) || t.startsWith(f)));
          };
          const entityReason = bioFieldReasons['entity'];
          const subjectUnverified = entityReason === 'no_record'
            || (entityReason === 'no_wikidata' && fullNameConflicts());
          const GUARDED_FIELDS = ['fullName', 'spouse', 'partner', 'children', 'parents'];
          const structuredSrc = /^(wikidata|wikipedia|imdb|famousbirthdays)/i;
          if (subjectUnverified) {
            for (const k of GUARDED_FIELDS) {
              const src = sources[k] || '';
              if (merged[k] && !structuredSrc.test(src)) {
                console.log(`Bio: dropped unverified ${k}="${merged[k]}" (source=${src}) for "${name}" — no verified entity`);
                merged[k] = '';
                delete sources[k];
                noteBioReason(k, 'unverified_subject');
              }
            }
            // Keep a usable display name: the public topic name is always correct.
            if (!merged.fullName) { merged.fullName = name; sources.fullName = 'topic-name'; }
          }

          const diag: Record<string, unknown> = { stage, wdFamilyLookupFailed, fields: {} as Record<string, unknown> };

          for (const k of BIO_CACHE_FIELDS) {

            const live = (merged[k] || '').trim();
            const unverifiedSubject = subjectUnverified
              && GUARDED_FIELDS.includes(k)
              && !structuredSrc.test(cachedFacts[k]?.source || '');
            if (!live && cachedFacts[k] && !unverifiedSubject) {
              merged[k] = cachedFacts[k].value;
              sources[k] = `bio-cache(${cachedFacts[k].source})`;
              console.log(`Bio cache restore: ${k}="${cachedFacts[k].value}" subject="${name}"`);
            }


            (diag.fields as Record<string, unknown>)[k] = {
              value: merged[k] || '',
              source: sources[k] || (merged[k] ? 'unknown' : 'missing'),
              ...(merged[k] ? {} : bioFieldReasons[k] ? { reason: bioFieldReasons[k] } : { reason: 'no_record' }),
            };

          }
          await saveBioFacts(name, merged, sources);
          return { data: merged, sources, sufficient, diag };
        };

        // Sufficiency short-circuit: if we have core facts + at least 2 socials, skip everything below.
        // But first ensure height is filled — otherwise famous figures end up with height=Unknown.
        // Family fields must also be settled: skipping ahead while parents/children
        // are missing is exactly what produced "Not publicly disclosed" for
        // well-documented families.
        const coreOk = !!merged.birthDate && !!merged.birthPlace && (!!merged.spouse || !!merged.partner);
        const socialsCount = ['instagram','facebook','twitter','youtube','tiktok'].filter(k => merged[k]).length;
        if (coreOk && socialsCount >= 2 && familySettled()) {
          if (!merged.height) await runHeightProbe('pre-shortcut-1');
          console.log(`[${name}] Bio cascade: wiki+imdb+fb sufficient (core+${socialsCount} socials, height=${merged.height ? 'ok' : 'still-missing'}), skipping Bing/DDG/Yahoo/Searlo`);
          return await finish(true, 'wiki-imdb-fb');
        }
        if (coreOk && socialsCount >= 2) {
          console.log(`[${name}] Bio cascade: core ok but family unsettled (wdFail=${wdFamilyLookupFailed} parents=${hasVal('parents')} children=${hasVal('children')} spouse=${hasVal('spouse')}) → continuing to free scrapes`);
        }


        // Step 4: Bing + DDG + Yahoo (free scrape gap-fill, in parallel)
        const [bing, ddg, yahoo] = await Promise.allSettled([
          fetchBingKnowledge(name),
          fetchDuckDuckGo(name),
          fetchYahooSearch(name),
        ]);
        if (bing.status === 'fulfilled') merge(bing.value, 'bing');
        if (ddg.status === 'fulfilled') merge(ddg.value, 'ddg');
        if (yahoo.status === 'fulfilled') merge(yahoo.value, 'yahoo');
        console.log(`[${name}] cascade after bing/ddg/yahoo: filled=[${Object.keys(merged).join(',')}]`);

        // Free second attempt at Wikidata/Wikipedia when the first family lookup
        // was lost to throttling — cheaper and more accurate than any paid probe.
        if (wdFamilyLookupFailed) {
          console.log(`[${name}] Bio cascade: retrying wikidata/wikipedia after family lookup failure`);
          wdFamilyLookupFailed = false;
          const [wiki2, info2] = await Promise.allSettled([fetchWikipedia(name), fetchWikipediaInfobox(name)]);
          if (wiki2.status === 'fulfilled') merge(wiki2.value, 'wikidata-retry');
          if (info2.status === 'fulfilled') merge(info2.value, 'wiki-infobox-retry');
          console.log(`[${name}] wikidata retry: parents=${hasVal('parents')} children=${hasVal('children')} spouse=${hasVal('spouse')} failed=${wdFamilyLookupFailed}`);
        }

        // Free targeted family probe — runs whenever a family row is still empty,
        // even when the structured entity was found. Costs no paid credits.
        {
          const stillMissingFamily = FAMILY_FIELDS.filter(k => !hasVal(k) && !(k === 'spouse' && hasVal('partner')));
          if (stillMissingFamily.length) {
            const fam = await fetchFreeFamilyProbe(name, stillMissingFamily);
            if (fam) merge(fam, 'free-family-probe');
            for (const k of stillMissingFamily) {
              if (!hasVal(k) && !(k === 'spouse' && hasVal('partner'))) noteBioReason(k, 'no_record');
            }
          }
        }

        // Re-check sufficiency before paying for Searlo

        const coreOk2 = !!merged.birthDate && !!merged.birthPlace && (!!merged.spouse || !!merged.partner);
        const socialsCount2 = ['instagram','facebook','twitter','youtube','tiktok'].filter(k => merged[k]).length;
        if (coreOk2 && socialsCount2 >= 2 && familySettled()) {
          if (!merged.height) await runHeightProbe('pre-shortcut-2');
          console.log(`[${name}] Bio cascade: sufficient after free scrape (core+${socialsCount2} socials, height=${merged.height ? 'ok' : 'still-missing'}), skipping Searlo`);
          return await finish(true, 'free-scrape');
        }


        // Step 5: Searlo (Google KP + snippets + socials) — paid, gated
        if (SEARLO_API_KEY) {
          const j = await fetchSearloWeb(name);
          if (j) {
            const kp = extractSearloKnowledge(j);
            if (kp) merge(kp, 'searlo-primary');
            const sn = extractSearloSnippets(j, name);
            if (sn) merge(sn, 'searlo-primary');
            const so = extractSearloSocials(j);
            if (so) merge(so, 'searlo-primary');
            // Cache citation URLs so gatherArticleResearch can reuse them and skip its broad query.
            try {
              const items: any[] = (j as any)?.__items || [];
              pushCachedCitations(items.map((r: any) => r?.url || r?.link).filter(Boolean));
            } catch { /* ignore */ }
            console.log(`[${name}] searlo-primary (gap-fill): filled [${Object.keys(merged).join(', ')}]`);
          }
        }


        // Step 5: Searlo fallback (gated). Only call if key bio facts or socials are still missing.
        if (SEARLO_API_KEY) {
          const factKeys = ['spouse','children','parents','height','gender'];
          const missingFacts = factKeys.filter(k => !merged[k]);
          const missingSocials = ['instagram','facebook','twitter','youtube','tiktok'].filter(k => !merged[k]);
          // Core facts still empty after every free source: this is a lesser-known
          // real subject, so allow the extra targeted paid searches.
          const coreEmpty = ['birthDate','profession','birthPlace'].filter(k => !merged[k]).length >= 2;
          if (!subjectClass.isFictional && (coreEmpty || missingFacts.length >= 4)) {
            unlockThinSubjectBudget('core bio fields still empty after free sources');
          }

          // Accumulate raw snippet text across every Searlo call so we can do
          // an LLM extraction pass at the end for fields the regex missed.
          const searloRawSnippets: string[] = [];
          // Line-level dedupe: consecutive Searlo probes return heavily overlapping
          // result sets, so the same snippet text was previously sent to the LLM
          // several times. Keeping one copy of each line loses no facts.
          const seenSnippetLines = new Set<string>();
          // Two snippets that differ only in punctuation, word order or a trailing
          // "... - Wikipedia" carry the same facts. A sorted-word fingerprint of the
          // longest words catches those near-duplicates, not just exact repeats.
          const snippetFingerprint = (line: string): string => {
            const words = line.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(w => w.length > 3);
            return Array.from(new Set(words)).sort().slice(0, 18).join(' ');
          };
          const collectSnippets = (j: any, label: string) => {
            try {
              const items: any[] = (j as any)?.__items || [];
              if (!items.length) return;
              const lines = items.slice(0, 10)
                .map((r: any) => `${r?.title || ''}. ${r?.snippet || r?.description || ''}`.trim())
                .filter(Boolean)
                .filter((line: string) => {
                  const exact = line.toLowerCase().replace(/\s+/g, ' ').slice(0, 180);
                  const fp = snippetFingerprint(line);
                  if (seenSnippetLines.has(exact) || (fp.length > 30 && seenSnippetLines.has(fp))) return false;
                  seenSnippetLines.add(exact);
                  if (fp.length > 30) seenSnippetLines.add(fp);
                  return true;
                });
              const block = lines.join('\n');
              if (block) searloRawSnippets.push(`[${label}]\n${block}`);
            } catch { /* ignore */ }
          };



          // Step 5a: Dedicated socials probe FIRST (Step 1 already used the bare-name call).
          const initialMissingSocials = ['instagram','facebook','twitter','youtube','tiktok'].filter(k => !merged[k]);
          if (initialMissingSocials.length >= 2 && searloCallCount < SEARLO_MAX_CALLS) {
            const siteQuery = `${name} (site:instagram.com OR site:tiktok.com OR site:youtube.com OR site:x.com OR site:twitter.com OR site:facebook.com)`;
            const j2 = await fetchSearloWeb(siteQuery, { timeoutMs: 12000, retries: 1 });
            if (j2) {
              collectSnippets(j2, 'socials');
              // Share the harvested links so the later social scrape doesn't pay
              // for the same search again.
              putSocialLinks(name, pickSearloItems(j2).map(i => i.link).filter(Boolean));
              const so = extractSearloSocials(j2);
              if (so) {
                merge(so, 'searlo-socials');
                console.log(`searlo-socials probe: filled [${Object.keys(so).join(', ')}]`);
              }
            }
          }

          // Step 5b: Combined socials+bio probe — only when 5a didn't already
          // yield enough socials. If we already have ≥3 social handles, this probe
          // is almost always redundant (and costs a credit).
          const socialsCountAfter5a = ['instagram','facebook','twitter','youtube','tiktok'].filter(k => merged[k]).length;
          if (searloCallCount < SEARLO_MAX_CALLS && socialsCountAfter5a < 2) {
            const stillMissingAny = ['instagram','facebook','twitter','youtube','tiktok','birthDate','height','spouse']
              .some(k => !merged[k]);
            if (stillMissingAny) {
              const j3 = await fetchSearloWeb(`"${name}" official instagram facebook twitter youtube tiktok`, { timeoutMs: 10000, retries: 1 });
              if (j3) {
                collectSnippets(j3, 'official-socials');
                const so = extractSearloSocials(j3);
                if (so) merge(so, 'searlo-socials-card');
                const sn = extractSearloSnippets(j3, name);
                if (sn) merge(sn, 'searlo-card');
              }
            }
          } else if (socialsCountAfter5a >= 3) {
            console.log(`[${name}] Step 5b skipped: already have ${socialsCountAfter5a} socials`);
          }

          // Step 5c: Targeted, per-field Searlo probes for any remaining bio gaps.
          // Family keys (spouse/children/parents) are merged into ONE probe since they
          // share evidence pages. Gender probe removed — gender is inferred from spouse/
          // parents wording and KP pronouns in earlier sources.
          const probes: Array<{ keys: string[]; query: string }> = [
            { keys: ['fullName'],                              query: `${name} real name full name` },
            { keys: ['birthDate','birthPlace','nationality'],  query: `${name} date of birth and birthplace` },
            { keys: ['height'],                                query: `${name} height feet tall` },
            { keys: ['profession'],                            query: `${name} profession occupation career` },
            { keys: ['spouse','children','parents'],           query: `${name} wife husband children parents family` },
          ];
          for (const probe of probes) {
            if (searloCallCount >= SEARLO_MAX_CALLS) break;
            const stillNeeded = probe.keys.some(k => !merged[k]);
            if (!stillNeeded) continue;
            const j = await fetchSearloWeb(probe.query, { timeoutMs: 10000, retries: 1 });
            if (!j) continue;
            collectSnippets(j, probe.keys.join(','));
            const sn = extractSearloSnippets(j, name);
            if (sn) merge(sn, `searlo-bio:${probe.keys[0]}`);
          }

          // LLM extraction pass over the accumulated Searlo snippets — recovers
          // free-form text the regex layer can't match (most niche figures).
          const bioKeys = ['fullName','birthDate','birthPlace','nationality','height','profession','spouse','children','parents','gender'];
          const stillMissingBio = bioKeys.filter(k => !merged[k]);
          const MISTRAL_API_KEY = Deno.env.get('MISTRAL_API_KEY');
          if (stillMissingBio.length > 0 && searloRawSnippets.length > 0 && MISTRAL_API_KEY) {
            // Keep only bio-relevant, de-duplicated snippet sentences. Same signal,
            // roughly half the input tokens.
            const rawBlob = searloRawSnippets.join('\n\n');
            const trimmedBlob = trimEvidenceForFacts(rawBlob, name, 4000);
            const blob = trimmedBlob.length >= 400 ? trimmedBlob : rawBlob.slice(0, 4000);

            const sys = `You extract biographical facts about a public figure. Reply with ONLY a JSON object. Use ONLY what the provided snippets explicitly state about THIS subject. Do NOT use training-memory or guesses for ANY field, especially spouse, children, or parents — hallucinating family is the #1 failure mode. If a snippet mentions a name but does not clearly tie it to this subject as their spouse/child/parent, return "Unknown" for that field. CRITICAL: "spouse", "children", and "parents" must NEVER equal or contain the subject's own name. If the only candidate is the subject themselves, return "Unknown". CRITICAL: "spouse", "parents", and "children" must be PROPER-NOUN PERSON NAMES ONLY. NEVER return status descriptions like "Legally Married to Another", "Separated", "Currently Single", "Undisclosed", "Reportedly Married", "Not Disclosed", "Private", or generic words. If snippets are about a different person with a similar name, return "Unknown" for everything. When in doubt, return "Unknown".`;
            // Only the still-missing fields get a spec line. Asking for all ten
            // every time paid for instructions (and returned JSON) we discard.
            const BIO_FIELD_SPECS: Record<string, string> = {
              fullName: `- fullName: legal/full name (snippets only)`,
              birthDate: `- birthDate: "Month DD, YYYY" (snippets only)`,
              birthPlace: `- birthPlace: "City, Region/Country" (snippets only)`,
              nationality: `- nationality: demonym (e.g. "American", "British"). If snippets state a country/region/state, infer the demonym. Use "Unknown" only if no country/region is mentioned.`,
              height: `- height: "X'Y\\" (Z cm)" (snippets only)`,
              profession: `- profession: short comma list, lowercase (snippets only)`,
              spouse: `- spouse: ONLY if the snippets explicitly identify a spouse of THIS subject by name. Otherwise "Unknown". No training memory.`,
              children: `- children: ONLY if the snippets explicitly identify children of THIS subject (number or names). Otherwise "Unknown". No training memory.`,
              parents: `- parents: ONLY if the snippets explicitly identify a parent of THIS subject by name. Otherwise "Unknown". No training memory.`,
              gender: `- gender: "Male" or "Female" (snippets or obvious from context)`,
            };
            const specLines = stillMissingBio.map(k => BIO_FIELD_SPECS[k]).filter(Boolean).join('\n');
            const usr = `Subject: ${name}\n\nReturn JSON with exactly these keys:\n${specLines}\n\nSnippets:\n${blob}`;
            try {
              const parsed = await factsJsonCall({
                label: 'bio-extract',
                apiKey: MISTRAL_API_KEY,
                system: sys,
                user: usr,
                timeoutMs: 12000,
              });
              if (parsed) {
                const cleaned: Record<string, string> = {};
                for (const k of stillMissingBio) {
                  const v = parsed?.[k];
                  if (typeof v === 'string' && v.trim() && !/^unknown$/i.test(v.trim())) {
                    cleaned[k] = v.trim();
                  }
                }
                if (Object.keys(cleaned).length > 0) {
                  merge(cleaned, 'searlo-mistral');
                  console.log('Bio fill:', Object.keys(cleaned).join(','));
                } else {
                  console.log('Bio fill: no new fields extracted');
                }
              }
            } catch (e) {
              console.log('Bio fill (mistral) error:', e instanceof Error ? e.message : e);
            }
          }

          // Pre-refinement scrub: drop garbage values so refinement treats them as missing.
          {
            const proseWordsScrub = /\b(both|highly|political|activists?|professors?|teachers?|was|were|became|raised|known|famous|prominent|popular)\b/i;
            const cleared: string[] = [];
            const sv = (merged.spouse || '').trim();
            // Values this pipeline formatted itself (partner lists with date
            // ranges, "N - Name (Son)", "X (Father) & Y (Mother)") are canonical
            // and must bypass the free-text validators below.
            const svCanonical = isCanonicalFamilyValue('spouse', sv);
            if (sv && isSelfName(sv, name)) {
              console.log(`Bio: rejected self-as-spouse value="${sv}" subject="${name}" (step5)`);
              merged.spouse = ''; cleared.push('spouse'); noteBioReason('spouse', 'rejected_by_validator');
            } else if (sv && !svCanonical && (looksLikeStatusPhraseOuter(sv) || !looksLikePersonName(sv))) {
              console.log(`Bio: rejected non-name spouse value="${sv}" subject="${name}" (step5)`);
              merged.spouse = ''; cleared.push('spouse'); noteBioReason('spouse', 'rejected_by_validator');
            } else if (sv && !svCanonical && (/^(husband|wife|spouse|partner|boyfriend|girlfriend|ex|fiance|fiancee)$/i.test(sv) || !/[\p{L}]/u.test(sv) || /\bunknown\b/i.test(sv))) {
              merged.spouse = ''; cleared.push('spouse'); noteBioReason('spouse', 'rejected_by_validator');
            }
            let cv = (merged.children || '').trim();
            const cvCanonical = isCanonicalFamilyValue('children', cv);
            if (cv && !cvCanonical && !/^\d+$/.test(cv)) {
              const filtered = filterSelfFromList(cv, name);
              if (filtered !== cv) console.log(`Bio: stripped self from children "${cv}" -> "${filtered}" subject="${name}" (step5)`);
              cv = filtered;
              merged.children = cv;
            }
            if (cv && !cvCanonical) {
              const okPureInt = /^\d+$/.test(cv);
              const okIntNames = /^\d+\s*\([A-Z][^)]+\)$/.test(cv);
              const okIntIncl = /^\d+\s*,?\s*including\s+[A-Z]/i.test(cv);
              const okNameList = /^[A-Z][A-Za-z'’\-]+(?:(?:,\s*|\s+and\s+)[A-Z][A-Za-z'’\-]+){0,5}$/.test(cv);
              if (!(okPureInt || okIntNames || okIntIncl || okNameList) || /\bunknown\b/i.test(cv)) {
                console.log(`Bio: rejected children value="${cv}" subject="${name}" (step5)`);
                merged.children = ''; cleared.push('children'); noteBioReason('children', 'rejected_by_validator');
              }
            } else if (merged.children !== undefined && merged.children === '') {
              cleared.push('children');
            }
            let pv = (merged.parents || '').trim();
            const pvCanonical = isCanonicalFamilyValue('parents', pv);
            if (pv && !pvCanonical) {
              const filteredP = filterSelfFromList(pv, name);
              if (filteredP !== pv) console.log(`Bio: stripped self from parents "${pv}" -> "${filteredP}" subject="${name}" (step5)`);
              pv = filteredP;
              merged.parents = pv;
            }
            // A single-token parents value ("YouTube", "Wikipedia") is never a real
            // parent name — a parents row needs at least a first and last name.
            const pvTooShort = !!pv && !/[\s&]/.test(pv);
            if (pv && !pvCanonical && (pvTooShort || proseWordsScrub.test(pv) || /\bunknown\b/i.test(pv) || !/^[\p{L}]/u.test(pv) || looksLikeStatusPhraseOuter(pv) || !looksLikePersonName(pv))) {

              console.log(`Bio: rejected non-name parents value="${pv}" subject="${name}" (step5)`);
              merged.parents = ''; cleared.push('parents'); noteBioReason('parents', 'rejected_by_validator');
            } else if (!pv && merged.parents === '') {
              cleared.push('parents');
            }

            if (cleared.length) console.log('Bio scrub: cleared', cleared.join(','));
          }

          // Always-on REFINEMENT pass for public figures: upgrade partial values
          // (e.g. "Ron Paul" -> "Ronald Ernest Paul", "Pittsburgh" -> "Pittsburgh, Pennsylvania",
          // "Carol" -> "Carol Wells", "5" -> "5 (Ronald, Lori, Rand, Robert, Joy)").
          const isPublicFigure = !!(merged.birthDate || merged.nationality || merged.profession);
          // Nothing to refine = no call. A field only needs the pass when it is
          // missing or still in a partial/unformatted shape.
          const needsRefinement = (() => {
            const fn = (merged.fullName || '').trim();
            if (!fn || fn.split(/\s+/).length < 2) return true;
            const bp = (merged.birthPlace || '').trim();
            if (!bp || !bp.includes(',')) return true;
            const ht = (merged.height || '').trim();
            if (!ht || !/\d\s*cm/i.test(ht)) return true;
            for (const k of ['spouse', 'children', 'parents'] as const) {
              const v = (merged[k] || '').trim();
              if (!v) return true;
              if (k === 'children' && /^\d+\s*\(/.test(v)) continue;
              if (!isCanonicalFamilyValue(k, v)) return true;
            }
            return false;
          })();
          if (isPublicFigure && MISTRAL_API_KEY && needsRefinement) {

            try {
              // Only the fields that are missing or still unformatted go to the
              // model. Fields already in final shape cost tokens to send and are
              // never upgraded anyway.
              const REFINE_SPECS: Record<string, string> = {
                fullName: `- fullName: full legal name (First Middle Last). Upgrade if you know the middle name(s).`,
                birthPlace: `- birthPlace: "City, State/Region, Country" (e.g. "Pittsburgh, Pennsylvania, United States").`,
                height: `- height: "X'Y\\" (Z cm)" (e.g. "6'1\\" (185 cm)").`,
                spouse: `- spouse: full name(s) of all spouses, comma-separated (e.g. "Carol Wells").`,
                children: `- children: "<count> (Name1, Name2, ...)" if names are publicly known, else just "<count>", else "Unknown".`,
                parents: `- parents: "Father Full Name, Mother Full Name" if widely known, else "Unknown". Never return prose like "both were activists".`,
              };
              const fieldNeedsRefine = (k: string): boolean => {
                const v = (merged[k] || '').trim();
                if (!v) return true;
                if (k === 'fullName') return v.split(/\s+/).length < 2;
                if (k === 'birthPlace') return !v.includes(',');
                if (k === 'height') return !/\d\s*cm/i.test(v);
                if (k === 'children' && /^\d+\s*\(/.test(v)) return false;
                return !isCanonicalFamilyValue(k as 'spouse' | 'children' | 'parents', v);
              };
              const refineFields = Object.keys(REFINE_SPECS).filter(fieldNeedsRefine);
              const current: Record<string, string> = {};
              for (const k of refineFields) current[k] = merged[k] || 'Unknown';
              const sysR = `You refine biographical fields for a notable public figure using widely-reported public information. Reply with ONLY a JSON object. Do not invent obscure facts, but for famous figures (musicians, actors, athletes, politicians, well-known personalities) you may use widely-reported public knowledge from your training even if not present in the current values. If a current value looks like a sentence fragment or prose rather than a clean fact, replace it with the correct value or "Unknown". Format strictly as requested.`;
              const usrR = `Subject: ${name}${merged.profession ? ` (${merged.profession})` : ''}${merged.birthDate ? `, born ${merged.birthDate}` : ''}.

Current values (some may be partial, wrong, or contain prose fragments):
${JSON.stringify(current, null, 2)}

Return JSON with these EXACT keys, refined to the format below.

${refineFields.map(k => REFINE_SPECS[k]).join('\n')}

Return JSON only.`;
              const parsedR = (await factsJsonCall({
                label: 'bio-refine',
                apiKey: MISTRAL_API_KEY,
                system: sysR,
                user: usrR,
                timeoutMs: 12000,
              })) || {};
              {
                const upgrades: Record<string, string> = {};
                const refineKeys = refineFields;
                const proseWords = /\b(both|highly|political|activists?|professors?|teachers?|was|were|became|raised|known|famous|prominent|popular)\b/i;
                const isInvalid = (k: string, v: string): boolean => {
                  if (!v) return true;
                  // Canonical pipeline-formatted values are always valid.
                  if ((k === 'spouse' || k === 'children' || k === 'parents') && isCanonicalFamilyValue(k as 'spouse' | 'children' | 'parents', v)) return false;
                  if (/\bunknown\b/i.test(v)) return true;
                  if ((k === 'parents' || k === 'spouse') && (proseWords.test(v) || !/^[\p{L}]/u.test(v))) return true;
                  if ((k === 'parents' || k === 'spouse') && (looksLikeStatusPhraseOuter(v) || !looksLikePersonName(v))) return true;
                  if (k === 'spouse' && /^(husband|wife|spouse|partner|boyfriend|girlfriend|ex|fiance|fiancee)$/i.test(v)) return true;
                  if (k === 'children') {
                    const okPureInt = /^\d+$/.test(v);
                    const okIntNames = /^\d+\s*\([A-Z][^)]+\)$/.test(v);
                    const okIntIncl = /^\d+\s*,?\s*including\s+[A-Z]/i.test(v);
                    const okNameList = /^[A-Z][A-Za-z'’\-]+(?:(?:,\s*|\s+and\s+)[A-Z][A-Za-z'’\-]+){0,5}$/.test(v);
                    if (!(okPureInt || okIntNames || okIntIncl || okNameList)) return true;
                  }
                  return false;
                };
                const entityMismatch = bioFieldReasons['entity'] === 'no_record';
                for (const k of refineKeys) {
                  const nv = parsedR?.[k];
                  if (typeof nv !== 'string') continue;
                  const newV = nv.trim();
                  const oldV = (merged[k] || '').trim();
                  // When no structured entity could be verified for this subject, the
                  // AI has nothing to anchor family facts to (e.g. "DC Curry" the
                  // comedian vs "Donald Curry" the boxer). Leave them undisclosed.
                  if (entityMismatch && (k === 'spouse' || k === 'children' || k === 'parents' || k === 'fullName')) {
                    console.log(`Bio refine: skipped ${k} — no verified entity for "${name}"`);
                    noteBioReason(k, 'unverified_subject');
                    continue;
                  }

                  // Never downgrade a canonical structured value to the AI's plainer form.
                  if ((k === 'spouse' || k === 'children' || k === 'parents')
                      && isCanonicalFamilyValue(k as 'spouse' | 'children' | 'parents', oldV)
                      && !isCanonicalFamilyValue(k as 'spouse' | 'children' | 'parents', newV)) {
                    console.log(`Bio refine: kept canonical ${k}="${oldV}", ignored "${newV}"`);
                    continue;
                  }
                  // If Mistral returns "Unknown" but old value is invalid garbage, clear the field.
                  if (!newV || /^unknown$/i.test(newV)) {
                    if (oldV && isInvalid(k, oldV)) {
                      merged[k] = '';
                      sources[k] = 'searlo-mistral-refine:cleared';
                    }
                    continue;
                  }
                  if (isInvalid(k, newV)) continue;

                  if (!oldV) {
                    upgrades[k] = newV;
                  } else if (isInvalid(k, oldV)) {
                    upgrades[k] = newV;
                  } else if (newV.length > oldV.length + 1) {
                    const oldLow = oldV.toLowerCase();
                    const newLow = newV.toLowerCase();
                    const containsOld = newLow.includes(oldLow);
                    const addsToken = newV.includes(',') || newV.split(/\s+/).length > oldV.split(/\s+/).length;
                    // For spouse/parents, NEVER swap to a different name even if it's "more complete" — likely
                    // the legal/birth name (e.g. "Kevin Gates" -> "Kentrell DeSean Gaulden") which is correct
                    // but breaks reader expectations. Require token overlap with the existing public name.
                    if (k === 'spouse' || k === 'parents') {
                      if (containsOld) upgrades[k] = newV;
                      else console.log(`Bio refine: kept public ${k}="${oldV}", rejected legal-name swap to "${newV}"`);
                    } else if (containsOld || addsToken) {
                      upgrades[k] = newV;
                    }
                  }
                }
                if (Object.keys(upgrades).length > 0) {
                  for (const [k, v] of Object.entries(upgrades)) {
                    merged[k] = v;
                    sources[k] = 'searlo-mistral-refine';
                  }
                  console.log('Bio refinement upgraded:', Object.keys(upgrades).join(','));
                } else {
                  console.log('Bio refinement: no upgrades applied');
                }
              }
            } catch (e) {
              console.log('Bio refinement (mistral) error:', e instanceof Error ? e.message : e);
            }
          }

          console.log('Searlo bio-fill: calls=', searloCallCount, 'filled=', Object.keys(merged).join(','));
        }

        const finalCore = !!merged.birthDate && !!merged.birthPlace && (!!merged.spouse || !!merged.partner);
        const finalSocials = ['instagram','facebook','twitter','youtube','tiktok'].filter(k => merged[k]).length;
        const sufficient = finalCore && finalSocials >= 2;
        console.log(`[${name}] cascade final: sufficient=${sufficient} fields=[${Object.keys(merged).join(',')}]`);
        return await finish(sufficient, 'full-cascade');

      }

      // Run cascade + AI + youtube + image in parallel. Searlo bio queries are deferred
      // until after cascade resolves so we can skip/trim them based on what's already filled.
      const bioCascadePromise = runBioCascade(bioSearchName);

      // Tell the image pipeline when the subject is a fictional character, so
      // stills / promo art / character artwork are accepted instead of rejected
      // and the identity check asks about the character (or the actor in role).
      FICTIONAL_IMAGE_CTX = subjectClass.isFictional
        ? {
          name: bioSearchNameTitleCased || subjectName || classifyName,
          franchise: subjectClass.franchise,
          portrayedBy: subjectClass.portrayedBy,
          medium: subjectClass.medium,
        }
        : null;


      console.log(`PHASE 2: Running ${aiCalls.length} AI calls + YouTube + Image + Bio cascade in parallel...`);
      const [aiResults, youtubeContent, rawArticleImageUrl, bioCascadeResult] = await Promise.all([
        Promise.all(aiCalls),
        youtubePromise,
        // Image search/validation must use the PUBLIC name from the topic, never a
        // Wikipedia-normalized alias: "DC Curry" was resolved to "Don Curry", which
        // made the searches and the identity check run against a different person.
        searchFeaturedImage(bioSearchNameTitleCased || subjectName || topic, bioSearchNameTitleCased || subjectName || topic),

        bioCascadePromise,
      ]);
      FICTIONAL_IMAGE_CTX = null; // per-request flag; never leak into the next topic
      const googleKpData = bioCascadeResult.data;
      const bioCascadeSources = bioCascadeResult.sources;
      const bioCascadeDiag = bioCascadeResult.diag || null;

      if (batchMode === 'prepare') {
        batchPrepared.bioCascade = bioCascadeResult;
        batchPrepared.youtube = typeof youtubeContent === 'string' ? youtubeContent : '';
        batchPrepared.image = {
          url: rawArticleImageUrl || '',
          alternates: Array.isArray((searchFeaturedImage as any)._lastAlternates) ? (searchFeaturedImage as any)._lastAlternates.slice(0, 6) : [],
          diag: (searchFeaturedImage as any)._lastImageDiag || null,
        };
      }

      // Spouse/partner now comes exclusively from the general bio cascade
      // (Wikidata P26 -> P451 -> Wikipedia infobox -> validated snippets).
      // No subject-specific overrides are applied here.


      // searchFeaturedImage already prefers on-subject URLs and falls back
      // to the best-effort top result, so we accept whatever it returned.
      const articleImageUrl = rawArticleImageUrl;

      let articleContent = cleanAIContent(aiResults[0]);
      // Strip echoed outline blocks + convert any markdown # headings to <h2>,
      // and inject H2s from the outline if the model omitted them.
      {
        const outlineFromPrompt = parseOutlineFromPrompt(filledArticlePrompt);
        articleContent = normalizeArticleHeadings(articleContent, outlineFromPrompt);
      }

      // Auto-split: ensure each <h2> body section has at least 2 paragraphs.
      // Strict mode: if a section body is a single paragraph with >=2 sentences
      // and >=30 words, split at the sentence boundary closest to the middle.
      // Skip protected markup (tables, lists, nested headings, iframes, wrappers).
      try {
        const splitSection = (block: string): { out: string; status: 'split' | 'multi' | 'short' | 'protected' | 'no-h2' } => {
          const h2m = block.match(/^(\s*<h2[\s\S]*?<\/h2>)([\s\S]*)$/i);
          if (!h2m) return { out: block, status: 'no-h2' };
          const head = h2m[1];
          const body = h2m[2].replace(/^\s+/, '').replace(/\s+$/, '');
          if (!body) return { out: block, status: 'short' };
          if (/\n\s*\n/.test(body)) return { out: block, status: 'multi' };
          if (/<(ul|ol|li|table|tr|td|h[1-6]|iframe|div|figure)\b/i.test(body)) return { out: block, status: 'protected' };
          const sentences = body.match(/[^.!?]+[.!?]+["')\]]?\s*/g);
          if (!sentences || sentences.length < 2) return { out: block, status: 'short' };
          const totalWords = body.split(/\s+/).filter(Boolean).length;
          if (totalWords < 30) return { out: block, status: 'short' };
          const cutIdx = Math.max(1, Math.min(sentences.length - 1, Math.ceil(sentences.length / 2)));
          const p1 = sentences.slice(0, cutIdx).join('').trim();
          const p2 = sentences.slice(cutIdx).join('').trim();
          if (!p1 || !p2) return { out: block, status: 'short' };
          return { out: `${head}\n\n${p1}\n\n${p2}`, status: 'split' };
        };
        const parts = articleContent.split(/(?=<h2[\s>])/i);
        const stats = { sections: 0, split: 0, multi: 0, short: 0, protected: 0 };
        for (let i = 0; i < parts.length; i++) {
          const r = splitSection(parts[i]);
          if (r.status === 'no-h2') continue;
          stats.sections++;
          if (r.status === 'split') { stats.split++; parts[i] = r.out; }
          else if (r.status === 'multi') stats.multi++;
          else if (r.status === 'protected') stats.protected++;
          else stats.short++;
        }
        console.log(`Section auto-split: sections=${stats.sections} split=${stats.split} alreadyMulti=${stats.multi} tooShort=${stats.short} protected=${stats.protected}`);
        if (stats.split > 0) articleContent = parts.join('\n\n');
      } catch (e) {
        console.log('Section auto-split error:', e instanceof Error ? e.message : e);
      }
      let introSectionContent = introCallIndex >= 0 ? cleanAIContent(aiResults[introCallIndex] || '') : '';
      let section2Content = section2CallIndex >= 0 ? cleanAIContent(aiResults[section2CallIndex] || '') : '';

      // Formatting-only: split long prose paragraphs into chunks of 3 sentences so
      // each becomes its own <p> (1em spacing applied at block emission). Headings,
      // lists, tables, media and any other markup blocks are left untouched.
      const splitProsePer3Sentences = (html: string): string => {
        if (!html) return html;
        try {
          // Abbreviation-aware sentence scanner: a period only ends a sentence
          // when the preceding token is not a known abbreviation/initial AND the
          // next non-space character starts a new sentence.
          const ABBREVIATIONS = new Set([
            'mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'rev', 'hon',
            'gen', 'sgt', 'lt', 'col', 'capt', 'gov', 'sen', 'rep', 'pres',
            'eg', 'ie', 'etc', 'vs', 'approx', 'est', 'inc', 'ltd', 'co',
            'corp', 'dept', 'univ', 'ave', 'blvd', 'rd', 'ft', 'lbs', 'al',
            'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sept', 'sep',
            'oct', 'nov', 'dec', 'mon', 'tue', 'tues', 'wed', 'thu', 'thur',
            'thurs', 'fri', 'sat', 'sun', 'u.s', 'u.k', 'a.m', 'p.m', 'ph.d',
            // abbreviations that typically precede a number ("Vol. 53", "No. 7")
            'vol', 'vols', 'no', 'nos', 'pp', 'ch', 'chap', 'fig', 'figs',
            'sec', 'secs', 'art', 'para', 'ed', 'eds', 'ver', 'ep', 'eps',
          ]);
          const sentenceParts = (text: string): string[] => {
            const parts: string[] = [];
            let start = 0;
            for (let i = 0; i < text.length; i++) {
              const ch = text[i];
              if (ch !== '.' && ch !== '!' && ch !== '?') continue;
              // consume run of terminators plus an optional closing quote/bracket
              let end = i;
              while (end + 1 < text.length && '.!?'.includes(text[end + 1])) end++;
              if (end + 1 < text.length && '"\')]”’'.includes(text[end + 1])) end++;

              if (ch === '.') {
                const before = text.slice(start, i);
                const token = (before.match(/([A-Za-z][A-Za-z.]*)$/)?.[1] || '').toLowerCase().replace(/\.$/, '');
                // single-letter initial ("J. K. Rowling") or known abbreviation
                if (token.length === 1 || ABBREVIATIONS.has(token)) { i = end; continue; }
              }

              const rest = text.slice(end + 1);
              const nextChar = rest.replace(/^\s+/, '')[0];
              const hadSpace = /^\s/.test(rest) || rest.length === 0;
              // A digit never opens a new sentence: "Vol. 53", "$1. 5 million", "p. 14".
              if (rest.trim().length > 0 && (!hadSpace || !nextChar || !/[A-Z"'“‘(]/.test(nextChar))) {

                i = end;
                continue;
              }

              const piece = text.slice(start, end + 1).trim();
              if (piece) parts.push(piece);
              start = end + 1;
              i = end;
            }
            const tail = text.slice(start).trim();
            if (tail) parts.push(tail);
            return parts;
          };
          const blocks = html.replace(/(<\/h[1-6]>)\s*(?=\S)/gi, '$1\n\n').split(/\n\s*\n/);
          const out: string[] = [];
          for (const raw of blocks) {
            const block = raw.trim();
            if (!block) continue;
            if (/^<(h[1-6]|ul|ol|li|table|tr|td|iframe|div|figure|img|blockquote|link|style|script)\b/i.test(block)
                || /<(ul|ol|li|table|tr|td|h[1-6]|iframe|div|figure)\b/i.test(block)) {
              out.push(block);
              continue;
            }
            const sentences = sentenceParts(block);
            if (!sentences || sentences.length < 4) { out.push(block); continue; }
            for (let i = 0; i < sentences.length; i += 3) {
              const chunk = sentences.slice(i, i + 3).join(' ').trim();
              if (chunk) out.push(chunk);
            }
          }

          // Avoid visually short, one-line orphan paragraphs without changing any
          // wording. Balance only neighboring plain-prose chunks and never cross
          // a heading or protected markup boundary.
          for (let i = 0; i < out.length; i++) {
            if (/<[^>]+>/.test(out[i])) continue;
            const current = sentenceParts(out[i]);
            if (current.length !== 1) continue;

            const next = i + 1 < out.length && !/<[^>]+>/.test(out[i + 1])
              ? sentenceParts(out[i + 1]) : [];
            if (next.length > 0 && next.length <= 2) {
              out[i] = [...current, ...next].join(' ');
              out.splice(i + 1, 1);
              continue;
            }

            const previous = i > 0 && !/<[^>]+>/.test(out[i - 1])
              ? sentenceParts(out[i - 1]) : [];
            if (previous.length > 0 && previous.length <= 2) {
              out[i - 1] = [...previous, ...current].join(' ');
              out.splice(i, 1);
              i--;
            } else if (previous.length === 3) {
              const moved = previous.pop();
              if (moved) {
                out[i - 1] = previous.join(' ');
                out[i] = [moved, ...current].join(' ');
              }
            }
          }
          // Rejoin guard: a chunk that STARTS with a digit and follows a chunk
          // ending in a number-plus-full-stop is a split number ("...grossed over
          // $13." + "3 billion worldwide."). Merge it back, wording untouched.
          for (let i = 1; i < out.length; i++) {
            if (!/^\d/.test(out[i].trim())) continue;
            const prev = out[i - 1];
            if (/<(h[1-6]|ul|ol|li|table|tr|td|iframe|div|figure)\b/i.test(prev)) continue;
            if (!/[\d.,]\.$/.test(prev.trim())) continue;
            out[i - 1] = `${prev.trim().replace(/\.$/, '')}.${out[i].trim()}`;
            out.splice(i, 1);
            i--;
          }
          return out.join('\n\n');
        } catch (e) {
          console.log('splitProsePer3Sentences error:', e instanceof Error ? e.message : e);
          return html;
        }
      };

      // Formatting-only FAQ repair: the writer often returns FAQ questions as plain
      // numbered prose ("1. How much is X worth? X is worth $Y."). Turn every
      // question into its own <h3> heading and keep the answer as prose paragraphs.
      // No wording is changed and nothing is dropped; unrecognised text passes through.
      const formatFaqProse = (text: string): string => {
        if (!text) return text;
        try {
          const NUM_RE = /^\s*(?:\*\*\s*)?(?:Q\s*[.:]?\s*)?(\d{1,2})\s*[.):]\s*/i;
          const out: string[] = [];
          let answer: string[] = [];
          const flush = () => {
            const a = answer.join(' ').trim();
            if (a) out.push(a);
            answer = [];
          };
          const lines = text.split(/\r?\n/);
          let sawQuestion = false;
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line) continue;
            // Existing markup (headings, tables, media) passes through untouched.
            if (/^<(h[1-6]|ul|ol|li|table|tr|td|div|figure|img|iframe|blockquote|link|style|script)\b/i.test(line)) {
              flush();
              out.push(line);
              continue;
            }
            const numbered = NUM_RE.test(line);
            const stripped = line.replace(NUM_RE, '').replace(/\*\*/g, '').trim();
            const qMark = stripped.indexOf('?');
            const isQuestion = qMark > 0 && (numbered || stripped.endsWith('?') || qMark < 160);
            if (!isQuestion) {
              answer.push(line.replace(/\*\*/g, '').trim());
              continue;
            }
            flush();
            const question = stripped.slice(0, qMark + 1).trim();
            const rest = stripped.slice(qMark + 1).trim();
            out.push(`<h3 style="color: #1a202c; margin: 28px 0 10px 0;">${question}</h3>`);
            if (rest) answer.push(rest);
            sawQuestion = true;
          }
          flush();
          if (!sawQuestion) return text;
          return out.join('\n\n');
        } catch (e) {
          console.log('formatFaqProse error:', e instanceof Error ? e.message : e);
          return text;
        }
      };

      introSectionContent = splitProsePer3Sentences(introSectionContent);
      section2Content = splitProsePer3Sentences(formatFaqProse(section2Content));

      articleContent = splitProsePer3Sentences(articleContent);


      // Step A: Build Searlo bio queries ONLY for fields the cascade couldn't fill.
      const has = (k: string) => {
        const v = (googleKpData as Record<string, string>)?.[k];
        return !!(v && v.trim() && !/^unknown$/i.test(v.trim()));
      };
      const socialsFilled = ['instagram','facebook','twitter','youtube','tiktok'].filter(has).length;
      const bioQueries: string[] = [];
      if (bioCascadeResult.sufficient) {
        console.log('Bio search skipped: cascade sufficient');
      } else {
        if (!has('birthDate'))                    bioQueries.push(`${bioSearchName} date of birth born birthday year`);
        if (!has('birthPlace') || !has('nationality')) bioQueries.push(`${bioSearchName} birthplace hometown where from nationality`);
        if (!has('profession'))                   bioQueries.push(`${bioSearchName} biography profession career`);
        if (!has('height'))                       bioQueries.push(`${bioSearchName} height how tall feet inches cm`);
        if (!has('spouse') || !has('children') || !has('parents')) bioQueries.push(`${bioSearchName} spouse wife husband children parents family`);
        if (socialsFilled < 2)                    bioQueries.push(`${bioSearchName} official Instagram Facebook Twitter X YouTube TikTok account profile username`);
        console.log(`Bio search gate: sufficient=false, queries=${bioQueries.length} [${bioQueries.join(' | ')}]`);
      }

      let bioSearchResults: Array<{ content: string; citations: string[] }> = [];
      if (bioQueries.length > 0) {
        bioSearchResults = await Promise.all(bioQueries.map(q => searloSearch(q)));
      }

      // Combine all search snippets for bio extraction
      const allSnippets = bioSearchResults.map((r, i) => `[Query: ${bioQueries[i]}]\n${r.content}`).join('\n\n---\n\n');
      const allCitations = bioSearchResults.flatMap(r => r.citations);
      console.log('Bio search: collected', allSnippets.length, 'chars of snippets from', allCitations.length, 'citations');
      if (allSnippets) console.log('Bio search: snippet preview:', allSnippets.substring(0, 500));
      console.log(`Bio cost: searlo=${bioQueries.length}${bioQueries.length > 0 ? '+1(extract)' : ''}`);

      // Step B: Pass collected Searlo evidence to the main provider for structured extraction (only if we ran queries)
      let bioData: { fullName?: string; birthDate?: string; birthPlace?: string; nationality?: string; height?: string; profession?: string; gender?: string; spouse?: string; children?: string; parents?: string; instagram?: string; facebook?: string; twitter?: string; youtube?: string; tiktok?: string } = {};
      if (bioQueries.length > 0 && allSnippets) {
        try {
          const extractionPrompt = `Based ONLY on the following web search evidence about "${bioSearchName}", extract biographical facts into a JSON object.

SEARCH EVIDENCE:
${allSnippets}

Extract these fields from the evidence above. Use ONLY information explicitly stated in the evidence.

RULES:
- fullName: Use the LONGEST, most complete version of the person's name found anywhere in the evidence. For example prefer "James Joseph Zenni Jr." over "James J. Zenni Jr." or "James Zenni".
- birthDate: Use the MOST SPECIFIC date found. If evidence says "born in January 1955", return "January 1955". If it says "January 22, 1955", return "January 22, 1955". If only a year like "1955" is found, return "1955". NEVER return just a year if a month or full date is available in the evidence.
- birthPlace: Return the city, state, and/or country where the person was born OR grew up OR resides. Check for "born in", "from", "resides in", "lives in", "hometown", "based in" patterns. For example "resides in Wellington, FL" means birthPlace could be "Wellington, Florida".
- nationality: Use the nationality explicitly stated or inferred from citizenship/country of origin.
- height: Look for measurements in feet/inches (e.g. 5'7", 5 feet 7 inches, 5ft 7in) OR metric (170 cm, 1.70 m). Convert metric to feet and inches format like 5'7" (170 cm). Height is commonly listed on Google Knowledge Panels, Wikipedia infoboxes, and celebrity profile sites.
- spouse: Full name(s) of spouse(s). If multiple/former spouses found, list them comma-separated and include marriage years if available, e.g. "Katie Holmes (m. 2006–2012), Nicole Kidman (m. 1990–2001)". MUST be a proper-noun person name. NEVER return status descriptions like "Legally Married to Another", "Separated", "Undisclosed", "Currently Single". If unknown, return "Unknown".
- children: Comma-separated full names of children if found.
- parents: Comma-separated names of parents (father, mother) if found.
- instagram/facebook/twitter/youtube/tiktok: Return ONLY the FULL profile URL exactly as it appears in the evidence (e.g. "https://www.instagram.com/eyeofjackiechan/"). DO NOT return bare usernames, handles, or guess URLs from a name. If the evidence does not contain an explicit, full URL to the platform domain, return "Unknown". Better to return "Unknown" than guess.
- Only return "Unknown" if the field is truly absent from ALL evidence above.

Return ONLY a valid JSON object:
{
  "fullName": "longest most complete name from evidence",
  "birthDate": "most specific date found, e.g. 'January 22, 1955' or 'January 1955' or '1955'",
  "birthPlace": "city, state/country from evidence",
  "nationality": "nationality from evidence",
  "height": "height in feet and inches format, e.g. 5'7\" (170 cm)",
  "profession": "profession(s) from evidence",
  "gender": "Male or Female",
  "spouse": "spouse name(s) with marriage years if available, or Unknown",
  "children": "comma-separated children names, or Unknown",
  "parents": "comma-separated parent names, or Unknown",
  "instagram": "full Instagram profile URL or Unknown",
  "facebook": "full Facebook profile URL or Unknown",
  "twitter": "full Twitter/X profile URL or Unknown",
  "youtube": "full YouTube channel URL or Unknown",
  "tiktok": "full TikTok profile URL or Unknown"
}

CRITICAL: Prefer ANY partial truthful value over "Unknown".`;

          // Bio extraction: snippets already collected via Searlo above — just structure them with the main provider.
          const extractionResult = await generateWithAI(extractionPrompt, true, undefined, undefined, false, 'bio-extract');
          const cleanedExtraction = cleanAIContent(extractionResult);
          const jsonMatch = cleanedExtraction.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            bioData = JSON.parse(jsonMatch[0]);
            console.log('Bio extraction (step B) parsed:', JSON.stringify(bioData));
          }
        } catch (e) {
          console.error('Bio extraction (step B) failed:', e);
        }
      } else {
        console.log('Bio extraction (step B) skipped: cascade sufficient or no Searlo snippets');
      }

      // PRIORITY MERGE: Bio cascade (Google → Bing → DDG → Wiki) overrides Searlo for any field it found.
      const mergeSources: Record<string, string> = {};
      const kpFields = ['fullName', 'birthDate', 'birthPlace', 'nationality', 'height', 'gender', 'spouse', 'children', 'parents', 'profession', 'instagram', 'facebook', 'twitter', 'youtube', 'tiktok'] as const;
      for (const k of kpFields) {
        const v = googleKpData?.[k];
        if (v && v.trim() && !/^unknown$/i.test(v.trim())) {
          (bioData as Record<string, string>)[k] = v.trim();
          mergeSources[k] = bioCascadeSources[k] || 'cascade';
        } else if (bioData[k] && bioData[k] !== 'Unknown') {
          mergeSources[k] = 'searlo';
        }
      }
      console.log('Bio source map:', JSON.stringify(mergeSources));
      const socialMapLog = ['instagram','facebook','twitter','youtube','tiktok']
        .map(k => `${k}=${mergeSources[k] || 'Unknown'}`).join(', ');
      console.log('Bio socials cascade:', socialMapLog);

      // Step C: Deterministic regex fallback on raw snippets for Unknown fields
      // Strip query headers from snippets before regex fallback to avoid matching query text
      const cleanedSnippets = allSnippets.replace(/\[Query:[^\]]*\]/g, '').replace(/---/g, '');
      
      if (!bioData.birthDate || bioData.birthDate === 'Unknown') {
        // Try full date patterns first (most specific), then year-only
        const fullDatePatterns = [
          /\bborn\s+(?:on\s+)?(?:in\s+)?((?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+\d{4})\b/i,
          /\bdate\s+of\s+birth[:\s]+[^A-Z]*((?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+\d{4})\b/i,
          /\bborn\s+(?:on\s+)?(?:in\s+)?((?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4})\b/i,
          /\bdate\s+of\s+birth[:\s]+[^A-Z]*((?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4})\b/i,
          /\bborn\s+(?:in\s+)?(\d{4})\b/i,
          /\bdate\s+of\s+birth[:\s]+[^0-9]*(\d{4})\b/i,
          /\((\d{4})\s*[–-]/,
          /\bb\.\s*(\d{4})\b/i,
        ];
        for (const pat of fullDatePatterns) {
          const m = cleanedSnippets.match(pat);
          if (m) {
            bioData.birthDate = m[1].trim();
            console.log('Bio fallback: extracted birthDate =', bioData.birthDate, 'via regex');
            break;
          }
        }
      }

      if (!bioData.birthPlace || bioData.birthPlace === 'Unknown') {
        const placePatterns = [
          /\bborn\s+in\s+([A-Z][a-zA-Z\s,]+?)(?:\s+(?:on|in)\s+(?:January|February|March|April|May|June|July|August|September|October|November|December|\d))/i,
          /\bborn\s+in\s+([A-Z][a-zA-Z\s,]{2,40}?)(?:\.|,\s*(?:he|she|they|is|was|and)\b)/,
          /\bbirthplace\s*(?:is|was|:)\s*([A-Z][a-zA-Z\s,]{2,40}?)(?:\.|$)/im,
          /\bhometown\s*(?:is|was|of|:)\s*([A-Z][a-zA-Z\s,]{2,40}?)(?:\.|$)/im,
          /\bgrew\s+up\s+in\s+([A-Z][a-zA-Z\s,]{2,40}?)(?:\.|,\s*(?:he|she|they|is|was)\b)/,
          /\braised\s+in\s+([A-Z][a-zA-Z\s,]{2,40}?)(?:\.|,)/,
          /\bresides?\s+in\s+(?:areas?\s+like\s+)?([A-Z][a-zA-Z\s]{1,30},\s*[A-Z]{2})\b/,
          /\blives?\s+in\s+([A-Z][a-zA-Z\s]{1,30},\s*[A-Z]{2,20})\b/,
          /\bfrom\s+([A-Z][a-zA-Z\s]{1,30},\s*[A-Z][a-zA-Z\s]{1,20})\b/,
          /\bbased\s+in\s+([A-Z][a-zA-Z\s]{1,30},\s*[A-Z][a-zA-Z\s]{1,20})\b/,
        ];
        for (const pat of placePatterns) {
          const m = cleanedSnippets.match(pat);
          if (m && m[1].trim().length > 2) {
            const place = m[1].trim();
            const invalidWords = ['search', 'results', 'query', 'available', 'hometown appears', 'evidence', 'unknown', 'http', 'www'];
            if (!invalidWords.some(w => place.toLowerCase().includes(w))) {
              bioData.birthPlace = place;
              console.log('Bio fallback: extracted birthPlace =', bioData.birthPlace, 'via regex');
              break;
            }
          }
        }
      }

      if (!bioData.nationality || bioData.nationality === 'Unknown') {
        const natPatterns = [
          /\b(American|British|Canadian|Australian|Indian|Chinese|Japanese|French|German|Italian|Spanish|Brazilian|Mexican|Russian|Korean|Nigerian|South African|Israeli|Turkish|Swedish|Dutch|Swiss|Irish|Scottish|Welsh|Norwegian|Danish|Finnish|Belgian|Austrian|Polish|Czech|Hungarian|Romanian|Greek|Portuguese|Argentine|Chilean|Colombian|Venezuelan|Peruvian|Cuban|Egyptian|Emirati|Saudi|Kuwaiti|Qatari|Bahraini|Omani|Jordanian|Lebanese|Iraqi|Iranian|Pakistani|Bangladeshi|Sri Lankan|Nepalese|Thai|Vietnamese|Indonesian|Malaysian|Filipino|Singaporean|New Zealand|Taiwanese|Hong Kong Chinese)\b/i,
        ];
        for (const pat of natPatterns) {
          const m = allSnippets.match(pat);
          if (m) {
            bioData.nationality = m[1];
            console.log('Bio fallback: extracted nationality =', bioData.nationality, 'via regex');
            break;
          }
        }
      }

      // Height regex fallback — uses centralized extractHeight()
      if (!bioData.height || bioData.height === 'Unknown') {
        const extracted = extractHeight(cleanedSnippets);
        if (extracted) {
          bioData.height = extracted;
          console.log('Bio fallback: extracted height =', bioData.height, 'via extractHeight');
        } else {
          console.log('Bio fallback: extractHeight found no height in snippets');
        }
      }


      // Clean birthPlace tail (cut at sentence boundaries / trailing junk)
      if (bioData.birthPlace && bioData.birthPlace !== 'Unknown') {
        let bp = bioData.birthPlace;
        // Cut at first ". " (sentence end) or ".X" where X is uppercase
        const dotIdx = bp.search(/\.\s+[A-Z]|\.\s*$/);
        if (dotIdx > 3) bp = bp.slice(0, dotIdx);
        // Strip trailing connectors
        bp = bp.replace(/[\s,.;:-]+(?:and|in|where|known|who|is|was|he|she|they)\b.*$/i, '');
        bp = bp.replace(/[\s,.;:-]+$/, '').trim();
        if (bp.length > 80) bp = bp.slice(0, 80).replace(/[\s,.;:-]+\S*$/, '');
        if (bp && bp !== bioData.birthPlace) {
          console.log('Bio cleanup: birthPlace', JSON.stringify(bioData.birthPlace), '->', JSON.stringify(bp));
          bioData.birthPlace = bp;
        }
      }

      // Derive nationality from birthPlace country/state if still unknown
      if ((!bioData.nationality || bioData.nationality === 'Unknown') && bioData.birthPlace && bioData.birthPlace !== 'Unknown') {
        const bp = bioData.birthPlace;
        const usStates = ['Alabama','Alaska','Arizona','Arkansas','California','Colorado','Connecticut','Delaware','Florida','Georgia','Hawaii','Idaho','Illinois','Indiana','Iowa','Kansas','Kentucky','Louisiana','Maine','Maryland','Massachusetts','Michigan','Minnesota','Mississippi','Missouri','Montana','Nebraska','Nevada','New Hampshire','New Jersey','New Mexico','New York','North Carolina','North Dakota','Ohio','Oklahoma','Oregon','Pennsylvania','Rhode Island','South Carolina','South Dakota','Tennessee','Texas','Utah','Vermont','Virginia','Washington','West Virginia','Wisconsin','Wyoming'];
        const ukRegions = ['England','Scotland','Wales','Northern Ireland','London','Manchester','Liverpool','Birmingham','Glasgow','Edinburgh'];
        const countryMap: Array<[RegExp, string]> = [
          [/\b(?:United States|U\.?S\.?A?\.?|America)\b/i, 'American'],
          [new RegExp(`\\b(?:${usStates.join('|')})\\b`, 'i'), 'American'],
          [/\b(?:United Kingdom|U\.?K\.?|Britain|Great Britain)\b/i, 'British'],
          [new RegExp(`\\b(?:${ukRegions.join('|')})\\b`, 'i'), 'British'],
          [/\bCanad(?:a|ian)\b|\b(?:Ontario|Quebec|Alberta|British Columbia|Manitoba|Saskatchewan|Nova Scotia)\b/i, 'Canadian'],
          [/\bAustralia\b|\b(?:Sydney|Melbourne|Brisbane|Perth|Queensland|Victoria|New South Wales)\b/i, 'Australian'],
          [/\bNew Zealand\b|\bAuckland\b|\bWellington\b/i, 'New Zealand'],
          [/\bIndia\b|\b(?:Mumbai|Delhi|Bangalore|Chennai|Kolkata|Hyderabad)\b/i, 'Indian'],
          [/\bChina\b|\b(?:Beijing|Shanghai|Guangzhou)\b/i, 'Chinese'],
          [/\bJapan\b|\bTokyo\b|\bOsaka\b/i, 'Japanese'],
          [/\bFrance\b|\bParis\b/i, 'French'],
          [/\bGermany\b|\bBerlin\b|\bMunich\b/i, 'German'],
          [/\bItaly\b|\bRome\b|\bMilan\b/i, 'Italian'],
          [/\bSpain\b|\bMadrid\b|\bBarcelona\b/i, 'Spanish'],
          [/\bBrazil\b|\b(?:Rio de Janeiro|S[ãa]o Paulo)\b/i, 'Brazilian'],
          [/\bMexico\b/i, 'Mexican'],
          [/\bRussia\b|\bMoscow\b/i, 'Russian'],
          [/\b(?:South )?Korea\b|\bSeoul\b/i, 'Korean'],
          [/\bNigeria\b|\bLagos\b/i, 'Nigerian'],
          [/\bSouth Africa\b|\bJohannesburg\b|\bCape Town\b/i, 'South African'],
          [/\bIsrael\b|\bTel Aviv\b/i, 'Israeli'],
          [/\bTurkey\b|\bIstanbul\b/i, 'Turkish'],
          [/\bSweden\b|\bStockholm\b/i, 'Swedish'],
          [/\bNetherlands\b|\bAmsterdam\b/i, 'Dutch'],
          [/\bSwitzerland\b/i, 'Swiss'],
          [/\bIreland\b|\bDublin\b/i, 'Irish'],
          [/\bNorway\b|\bOslo\b/i, 'Norwegian'],
          [/\bDenmark\b|\bCopenhagen\b/i, 'Danish'],
          [/\bFinland\b|\bHelsinki\b/i, 'Finnish'],
          [/\bBelgium\b|\bBrussels\b/i, 'Belgian'],
          [/\bAustria\b|\bVienna\b/i, 'Austrian'],
          [/\bPoland\b|\bWarsaw\b/i, 'Polish'],
          [/\bPortugal\b|\bLisbon\b/i, 'Portuguese'],
          [/\bGreece\b|\bAthens\b/i, 'Greek'],
          [/\bArgentina\b|\bBuenos Aires\b/i, 'Argentine'],
          [/\bPakistan\b/i, 'Pakistani'],
          [/\bBangladesh\b/i, 'Bangladeshi'],
          [/\bPhilippines\b|\bManila\b/i, 'Filipino'],
          [/\bIndonesia\b|\bJakarta\b/i, 'Indonesian'],
          [/\bThailand\b|\bBangkok\b/i, 'Thai'],
          [/\bVietnam\b|\bHanoi\b/i, 'Vietnamese'],
          [/\bMalaysia\b/i, 'Malaysian'],
          [/\bSingapore\b/i, 'Singaporean'],
          [/\bEgypt\b|\bCairo\b/i, 'Egyptian'],
        ];
        for (const [re, demonym] of countryMap) {
          if (re.test(bp)) {
            bioData.nationality = demonym;
            console.log('Bio fallback: derived nationality =', demonym, 'from birthPlace =', bp);
            break;
          }
        }
      }

      console.log('Bio final data:', JSON.stringify(bioData));

      // Sanitize bio data: replace any "N/A", "n/a", empty, or whitespace-only values with "Unknown"
      const sanitizeBioField = (val: string | undefined): string => {
        if (!val || val.trim() === '' || /^n\/?a$/i.test(val.trim())) return 'Unknown';
        if (/\[object\s+object\]/i.test(val)) return 'Unknown';
        return val;
      };
      bioData.fullName = sanitizeBioField(bioData.fullName);
      bioData.birthDate = sanitizeBioField(bioData.birthDate);
      bioData.birthPlace = sanitizeBioField(bioData.birthPlace);
      bioData.nationality = sanitizeBioField(bioData.nationality);
      bioData.height = sanitizeBioField(bioData.height);
      bioData.profession = sanitizeBioField(bioData.profession);
      bioData.gender = sanitizeBioField(bioData.gender);
      bioData.spouse = sanitizeBioField(bioData.spouse);
      bioData.children = sanitizeBioField(bioData.children);
      bioData.parents = sanitizeBioField(bioData.parents);
      // Final safety net: reject subject's own name appearing as spouse/children/parents.
      for (const k of ['spouse', 'children', 'parents'] as const) {
        const cur = (bioData as Record<string, string>)[k];
        if (!cur || /^unknown$/i.test(cur)) continue;
        if (k === 'children' && /^\d+$/.test(cur.trim())) continue;
        const cleaned = filterSelfFromList(cur, bioSearchName);
        if (!cleaned || isSelfName(cleaned, bioSearchName)) {
          console.log(`Bio: rejected self-as-${k} value="${cur}" subject="${bioSearchName}" (final)`);
          (bioData as Record<string, string>)[k] = 'Unknown';
        } else if (cleaned !== cur) {
          console.log(`Bio: stripped self from ${k} "${cur}" -> "${cleaned}" (final)`);
          (bioData as Record<string, string>)[k] = cleaned;
        }
        // Reject status-phrases / non-name values for spouse and parents.
        // Values THIS pipeline formatted (partner lists with year spans /
        // "(Never Married)", "Name (Father) & Name (Mother)") are exempt — the
        // free-text tests only apply to raw web/AI text.
        if ((k === 'spouse' || k === 'parents')) {
          const v = (bioData as Record<string, string>)[k];
          if (v && !/^unknown$/i.test(v) && isCanonicalFamilyValue(k, v)) {
            // canonical, keep as-is
          } else if (v && !/^unknown$/i.test(v) && (looksLikeStatusPhraseOuter(v) || !looksLikePersonName(v))) {
            console.log(`Bio: rejected non-name ${k} value="${v}" subject="${bioSearchName}" (final)`);
            noteBioReason(k, 'rejected_by_validator');
            (bioData as Record<string, string>)[k] = 'Unknown';
          }
        }

      }
      bioData.instagram = sanitizeBioField(bioData.instagram);
      bioData.facebook = sanitizeBioField(bioData.facebook);
      bioData.twitter = sanitizeBioField(bioData.twitter);
      bioData.youtube = sanitizeBioField(bioData.youtube);
      bioData.tiktok = sanitizeBioField(bioData.tiktok);

      // Owner note + official website shown in the Profiles box for fictional subjects.
      let profilesOwnerNote = '';
      let profilesWebsite = '';


      // PRIMARY SOURCE: Searlo (structured Google search) → outbound social profile links.
      // Falls back to raw Google HTML scrape if Searlo returns nothing.
      //
      // FICTIONAL SUBJECTS: a character has no accounts, so searching the character
      // name returns strangers' handles (that is how "x.com/popmov_yt" ended up on
      // an Enid Sinclair post). Instead we take the official accounts of the actor
      // who plays them, or — for cartoons/animation, or when the actor has none —
      // the official accounts of the show/franchise. Free Wikidata first, free
      // scrape second, paid search only as a last resort and never on the
      // character's own name.
      try {
        if (subjectClass.isFictional) {
          // Never keep handles harvested for the character itself.
          (['instagram','facebook','twitter','youtube','tiktok'] as const).forEach((k) => { bioData[k] = 'Unknown'; });

          const free = await fictionalProfileLinks(subjectClass);
          const ownerName = (free.ownerName || '').trim();
          const ownerKind = free.ownerKind || (subjectClass.portrayedBy ? 'actor' : 'show');
          profilesWebsite = free.website || '';
          (['instagram','facebook','twitter','youtube','tiktok'] as const).forEach((k) => {
            if (free[k]) bioData[k] = free[k]!;
          });
          let fictionalCount = (['instagram','facebook','twitter','youtube','tiktok'] as const).filter(k => bioData[k] && bioData[k] !== 'Unknown').length;

          // Free scrape, then paid search — both on the OWNER's name only.
          if (fictionalCount === 0 && ownerName && useResearch) {
            const scraped = await searchGoogleSocialProfiles(ownerName).catch(() => ({} as Record<string, string>));
            (['instagram','facebook','twitter','youtube','tiktok'] as const).forEach((k) => {
              const v = (scraped as Record<string, string>)[k];
              if (v && handleMatchesOwner(v, ownerName)) {
                bioData[k] = v;
                console.log(`Fictional profiles: free scrape ${k} = ${v} (owner ${ownerName})`);
              } else if (v) {
                console.log(`Fictional profiles: dropped ${k} = ${v} — does not match owner "${ownerName}"`);
              }
            });
            fictionalCount = (['instagram','facebook','twitter','youtube','tiktok'] as const).filter(k => bioData[k] && bioData[k] !== 'Unknown').length;
          }
          if (fictionalCount === 0 && ownerName && useResearch && !searloCreditsExhausted) {
            const paid = await searchSocialsViaSearlo(ownerName).catch(() => ({} as Record<string, string>));
            (['instagram','facebook','twitter','youtube','tiktok'] as const).forEach((k) => {
              const v = (paid as Record<string, string>)[k];
              if (v && handleMatchesOwner(v, ownerName)) {
                bioData[k] = v;
                console.log(`Fictional profiles: paid search ${k} = ${v} (owner ${ownerName})`);
              } else if (v) {
                console.log(`Fictional profiles: dropped paid ${k} = ${v} — does not match owner "${ownerName}"`);
              }
            });
            fictionalCount = (['instagram','facebook','twitter','youtube','tiktok'] as const).filter(k => bioData[k] && bioData[k] !== 'Unknown').length;
          }

          if (fictionalCount > 0 || profilesWebsite) {
            profilesOwnerNote = ownerKind === 'actor'
              ? `${ownerName} — the actor who plays ${classifyName}`
              : `Official ${ownerName} accounts`;
          }
          console.log(`Fictional profiles: final count=${fictionalCount} owner="${ownerName}" kind=${ownerKind} site=${profilesWebsite || '—'}`);
          throw new Error('__SKIP_SOCIALS__');
        }
        // ---- REAL PERSON: free sources first, paid search only as a last resort ----
        const countReal = () => (['instagram','facebook','twitter','youtube','tiktok'] as const)
          .filter((k) => bioData[k] && bioData[k] !== 'Unknown' && /^https?:\/\//i.test(bioData[k]!)).length;

        // 1) FREE: official handles straight off the subject's own Wikidata record.
        if (subjectClass.subjectQid) {
          const wd = await wikidataSocials(subjectClass.subjectQid).catch(() => ({} as FictionalProfiles));
          (['instagram','facebook','twitter','youtube','tiktok'] as const).forEach((k) => {
            if (wd[k] && (!bioData[k] || bioData[k] === 'Unknown')) {
              bioData[k] = wd[k]!;
              console.log(`Bio: using Wikidata official ${k} =`, bioData[k]);
            }
          });
          if (wd.website && !profilesWebsite) profilesWebsite = wd.website;
          console.log(`Real profiles: Wikidata (${subjectClass.subjectQid}) gave ${countReal()} accounts (0 credits)`);
        }

        // 2) FREE: Bing + DuckDuckGo + Yahoo scrape on the subject's name and
        // verified stage/group aliases. This finds official accounts such as
        // @officiallestwins while retaining strict lookalike protection.
        if (countReal() < 2) {
          const profileNames = [...new Set([
            bioSearchName,
            ...(subjectClass.aliases || []),
            subjectClass.wikiTitle || '',
          ].map(v => v.trim()).filter(Boolean))].slice(0, 3);
          const aliasMatches = (url: string) => profileNames.some(name => handleMatchesRealName(url, name));
          const batches = await Promise.all(profileNames.map(name => freeSocialScrape(name).catch(() => [] as FreeSocialHit[])));
          const merged = new Map<string, FreeSocialHit>();
          for (const hit of batches.flat()) {
            const id = `${hit.key}|${hit.url}`;
            const previous = merged.get(id);
            if (!previous || hit.engines > previous.engines) merged.set(id, hit);
          }
          const freeSoc = [...merged.values()]
            .sort((a, b) => (Number(aliasMatches(b.url)) - Number(aliasMatches(a.url))) || (b.engines - a.engines));
          for (const hit of freeSoc) {
            const k = hit.key;
            if (bioData[k] && bioData[k] !== 'Unknown') continue;
            // Accept when the handle plausibly matches the name, or when two or more
            // independent engines returned the same account for this subject.
            if (aliasMatches(hit.url) || hit.engines >= 2) {
              bioData[k] = hit.url;
              console.log(`Bio: using free-scrape ${k} = ${hit.url} (engines=${hit.engines})`);
            } else {
              console.log(`Bio: dropped free-scrape ${k} = ${hit.url} — no name match, only ${hit.engines} engine`);
            }
          }

        }

        // 3) FREE: raw Google HTML (kept as an extra engine).
        if (countReal() === 0) {
          const googleSocials = await searchGoogleSocialProfiles(bioSearchName).catch(() => ({} as Record<string, string>));
          (['instagram','facebook','twitter','youtube','tiktok'] as const).forEach((k) => {
            const v = (googleSocials as Record<string, string>)[k];
            if (v && (!bioData[k] || bioData[k] === 'Unknown')) {
              bioData[k] = v;
              console.log(`Bio: using Google-sourced ${k} =`, bioData[k]);
            }
          });
        }

        if (!useResearch) {
          console.log(`Socials: useResearch=false — free sources only, ${countReal()} accounts`);
          throw new Error('__SKIP_SOCIALS__');
        }

        // 4) Pooled links (0 credits) and, only if we still have nothing at all,
        // the one allowed paid refine on the subject's name.
        if (countReal() === 0) {
          const fcSocials = await searchSocialsViaSearlo(bioSearchName);
          const fcCount = (['instagram','facebook','twitter','youtube','tiktok'] as const)
            .filter((k) => !!fcSocials[k]).length;
          console.log(`Searlo socials picked: ${fcCount}`);
          (['instagram','facebook','twitter','youtube','tiktok'] as const).forEach((k) => {
            if (fcSocials[k] && (!bioData[k] || bioData[k] === 'Unknown')) {
              bioData[k] = fcSocials[k]!;
              console.log(`Bio: using Searlo-sourced ${k} =`, bioData[k]);
            }
          });
        }
        console.log(`Real profiles: final social count = ${countReal()}`);

      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (msg === '__SKIP_SOCIALS__') console.log('Socials: character-name search skipped by design');
        else console.error('Social profile scrape failed (non-fatal):', e);
      }

      // Strict: only accept full URLs to the actual platform domain. Bare handles are discarded
      // because Searlo can return plausible-but-wrong usernames.
      const socialReserved = new Set(['share','explore','reel','reels','p','tv','stories','watch','sharer','intent','home','about','help','privacy','terms','login','signup','search','hashtag','tag','channel','user','c','embed','feed','unknown','none','n/a','na','null','official']);
      const platformDomains: Record<'instagram'|'facebook'|'twitter'|'youtube'|'tiktok', RegExp> = {
        instagram: /^https?:\/\/(?:www\.)?instagram\.com\/([A-Za-z0-9_.]{2,30})\/?/i,
        facebook: /^https?:\/\/(?:www\.|m\.)?facebook\.com\/([A-Za-z0-9.]{2,40})\/?/i,
        twitter: /^https?:\/\/(?:www\.)?(?:twitter|x)\.com\/([A-Za-z0-9_]{2,20})\/?/i,
        youtube: /^https?:\/\/(?:www\.|m\.)?youtube\.com\/(@[A-Za-z0-9_.-]{2,40}|c\/[A-Za-z0-9_-]{2,40}|channel\/[A-Za-z0-9_-]{2,40}|user\/[A-Za-z0-9_-]{2,40})\/?/i,
        tiktok: /^https?:\/\/(?:www\.)?tiktok\.com\/(@[A-Za-z0-9_.]{2,30})\/?/i,
      };
      const normalizeSocialUrl = (raw: string): string => {
        let v = (raw || '').trim();
        if (!v || v.toLowerCase() === 'unknown') return v;
        // Strip surrounding markdown/parens/quotes/trailing punctuation
        v = v.replace(/^[\(\[<"'`]+|[\)\]>"'`.,;]+$/g, '');
        // Promote protocol-less URLs (www.facebook.com/jackie/, m.instagram.com/x, instagram.com/x)
        if (!/^https?:\/\//i.test(v)) {
          if (/^(?:www\.|m\.)?(instagram|facebook|twitter|x|youtube|tiktok)\.com\//i.test(v)) {
            v = 'https://' + v.replace(/^\/+/, '');
          }
        }
        return v;
      };
      console.log('Bio socials RAW (pre-normalize):', JSON.stringify({
        instagram: bioData.instagram, facebook: bioData.facebook, twitter: bioData.twitter,
        youtube: bioData.youtube, tiktok: bioData.tiktok,
      }));
      (['instagram','facebook','twitter','youtube','tiktok'] as const).forEach((k) => {
        bioData[k] = normalizeSocialUrl(bioData[k] || '');
      });
      console.log('Bio socials NORMALIZED:', JSON.stringify({
        instagram: bioData.instagram, facebook: bioData.facebook, twitter: bioData.twitter,
        youtube: bioData.youtube, tiktok: bioData.tiktok,
      }));
      const validateSocial = (key: 'instagram'|'facebook'|'twitter'|'youtube'|'tiktok') => {
        const v = (bioData[key] || '').trim();
        if (!v || v === 'Unknown') { bioData[key] = 'Unknown'; return; }
        const m = v.match(platformDomains[key]);
        if (!m) { console.log(`Bio social DROPPED ${key} (no domain match):`, v); bioData[key] = 'Unknown'; return; }
        const handle = m[1].replace(/^@/, '').toLowerCase();
        if (socialReserved.has(handle) || handle.length < 2) { console.log(`Bio social DROPPED ${key} (reserved handle):`, v); bioData[key] = 'Unknown'; return; }
        // Normalize to canonical form
        bioData[key] = v;
      };
      (['instagram','facebook','twitter','youtube','tiktok'] as const).forEach(validateSocial);

      // VERIFICATION GATE: a profile is only published when the handle itself
      // points at this subject (shares a name token) or the exact URL appears in
      // the gathered evidence. Search engines and paid lookups sometimes return a
      // plausible-but-wrong account; an unverified link is worse than no link.
      {
        const subjForSocial = (typeof bioSearchName === 'string' && bioSearchName) ? bioSearchName : classifyName;
        const nameTokens = String(subjForSocial || '')
          .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
          .toLowerCase().split(/[^a-z0-9]+/).filter(t => t.length >= 3);
        const evidence = (typeof cleanedSnippets === 'string' ? cleanedSnippets : '').toLowerCase();
        (['instagram','facebook','twitter','youtube','tiktok'] as const).forEach((key) => {
          const v = (bioData[key] || '').trim();
          if (!v || v === 'Unknown') return;
          const m = v.match(platformDomains[key]);
          const handle = (m?.[1] || '').replace(/^@/, '').replace(/^(?:c|user|channel)\//, '').toLowerCase();
          const flat = handle.replace(/[^a-z0-9]/g, '');
          const nameMatch = nameTokens.some(t => flat.includes(t));
          const inEvidence = evidence.includes(v.toLowerCase()) || (flat.length >= 4 && evidence.includes(flat));
          if (!nameMatch && !inEvidence) {
            console.log(`Bio social DROPPED ${key} (unverified — handle "${handle}" does not match "${subjForSocial}" and is absent from evidence):`, v);
            bioData[key] = 'Unknown';
          }
        });
        console.log('Bio socials VERIFIED:', JSON.stringify({
          instagram: bioData.instagram, facebook: bioData.facebook, twitter: bioData.twitter,
          youtube: bioData.youtube, tiktok: bioData.tiktok,
        }));
      }
      console.log('Bio socials FINAL:', JSON.stringify({
        instagram: bioData.instagram, facebook: bioData.facebook, twitter: bioData.twitter,
        youtube: bioData.youtube, tiktok: bioData.tiktok,
      }));

      // Regex fallback: ONLY match real URLs in snippets (no phrase-based handle guessing)
      const socialUrlPatterns: Array<{ key: 'instagram'|'facebook'|'twitter'|'youtube'|'tiktok'; pattern: RegExp; build: (m: RegExpMatchArray) => string }> = [
        { key: 'instagram', pattern: /https?:\/\/(?:www\.)?instagram\.com\/([A-Za-z0-9_.]{2,30})/i, build: (m) => `https://instagram.com/${m[1]}` },
        { key: 'facebook', pattern: /https?:\/\/(?:www\.|m\.)?facebook\.com\/([A-Za-z0-9.]{2,40})/i, build: (m) => `https://facebook.com/${m[1]}` },
        { key: 'twitter', pattern: /https?:\/\/(?:www\.)?(?:twitter|x)\.com\/([A-Za-z0-9_]{2,20})/i, build: (m) => `https://x.com/${m[1]}` },
        { key: 'youtube', pattern: /https?:\/\/(?:www\.|m\.)?youtube\.com\/(@[A-Za-z0-9_.-]{2,40}|c\/[A-Za-z0-9_-]{2,40}|channel\/[A-Za-z0-9_-]{2,40}|user\/[A-Za-z0-9_-]{2,40})/i, build: (m) => `https://youtube.com/${m[1]}` },
        { key: 'tiktok', pattern: /https?:\/\/(?:www\.)?tiktok\.com\/(@[A-Za-z0-9_.]{2,30})/i, build: (m) => `https://tiktok.com/${m[1]}` },
      ];
      for (const sp of (subjectClass.isFictional ? [] : socialUrlPatterns)) {
        const cur = bioData[sp.key];
        if (!cur || cur === 'Unknown') {
          const m = cleanedSnippets.match(sp.pattern);
          if (m && m[1] && !socialReserved.has(m[1].toLowerCase().replace(/^@/, ''))) {
            bioData[sp.key] = sp.build(m);
            console.log(`Bio fallback: extracted ${sp.key} =`, bioData[sp.key], 'via regex');
          }
        }
      }
      
      // ========== POST-PROCESSING: Normalize stray net worth figures ==========
      if (headingFigure) {
        const rangePattern = /\$[\d,.]+\s*(?:million|billion|thousand|k|m|b)?\s*(?:–|—|-|to)\s*\$?[\d,.]+\s*(?:million|billion|thousand|k|m|b)/gi;
        const singlePattern = /\$[\d,.]+\s*(?:million|billion|thousand)/gi;

        const NETWORTH_SENTENCE_RE_PP = /(net\s*worth|networth|total wealth|overall wealth|estimated fortune|his fortune|her fortune|their fortune)/i;
        const normalizeLines = (html: string, correctFigure: string): string => {
          // Sentence-scoped: only a sentence that is actually about total net worth
          // gets its figure normalized. Other amounts (homes, settlements,
          // investments, donations) are left exactly as written.
          const out = html.replace(/[^.!?]*[.!?]+|[^.!?]+$/g, (seg) => {
            const plain = seg.replace(/<[^>]*>/g, ' ');
            if (!NETWORTH_SENTENCE_RE_PP.test(plain)) return seg;
            return seg.replace(rangePattern, correctFigure).replace(singlePattern, correctFigure);
          });
          return out.split('\n').map(dedupeWorthRange).join('\n');
        };


        // Section-aware wrapper: split on h2/h3 headings; if a chunk's heading
        // is an earnings/salary/per-year section, leave it untouched. Otherwise
        // run the line-level normalizer on that chunk.
        const normalizeNetWorthMentions = (html: string, correctFigure: string): { out: string; skipped: number } => {
          if (!html) return { out: html, skipped: 0 };
          const parts = html.split(/(<h[23][^>]*>[\s\S]*?<\/h[23]>)/i);
          let rebuilt = '';
          let currentHeadingExempt = false;
          let skipped = 0;
          for (const part of parts) {
            const headingMatch = part.match(/^<h[23][^>]*>([\s\S]*?)<\/h[23]>$/i);
            if (headingMatch) {
              const headingText = headingMatch[1].replace(/<[^>]*>/g, '');
              currentHeadingExempt = EARNINGS_HEADING_RE.test(headingText);
              if (currentHeadingExempt) skipped++;
              rebuilt += part;
            } else if (currentHeadingExempt) {
              rebuilt += part;
            } else {
              rebuilt += normalizeLines(part, correctFigure);
            }
          }
          return { out: rebuilt, skipped };
        };

        const a = normalizeNetWorthMentions(articleContent, headingFigure);
        const b = normalizeNetWorthMentions(introSectionContent, headingFigure);
        const c = normalizeNetWorthMentions(section2Content, headingFigure);
        articleContent = a.out;
        introSectionContent = b.out;
        section2Content = c.out;
        console.log(`Post-processing: normalized net worth figures to ${headingFigure}; skipped ${a.skipped + b.skipped + c.skipped} earnings/salary section(s)`);
      }

      // ===== Pronoun repair =====
      // The writer sometimes defaults to "he/his" when the subject's gender was not
      // resolved before the writing call. Wikidata/bio-cascade gender is authoritative,
      // so swap the wrong-gender pronouns — but ONLY when they clearly dominate, so a
      // sentence about a spouse/parent of the other gender is never mangled.
      const enforcePronouns = (text: string, gender: string): string => {
        if (!text) return text;
        const g = (gender || '').trim().toLowerCase();
        if (g !== 'female' && g !== 'male') return text;
        const plain = text.replace(/<[^>]*>/g, ' ');
        const count = (re: RegExp) => (plain.match(re) || []).length;
        const maleN = count(/\b(he|his|him|himself)\b/gi);
        const femaleN = count(/\b(she|her|hers|herself)\b/gi);
        const wrong = g === 'female' ? maleN : femaleN;
        const right = g === 'female' ? femaleN : maleN;
        if (wrong < 2 || wrong < right * 3) return text;
        const swapWord = (w: string): string => {
          const lower = w.toLowerCase();
          const map: Record<string, string> = g === 'female'
            ? { he: 'she', his: 'her', him: 'her', himself: 'herself' }
            : { she: 'he', her: 'his', hers: 'his', herself: 'himself' };
          const out = map[lower] || w;
          if (w === w.toUpperCase() && w.length > 1) return out.toUpperCase();
          if (w[0] === w[0].toUpperCase()) return out.charAt(0).toUpperCase() + out.slice(1);
          return out;
        };
        const re = g === 'female' ? /\b(he|his|him|himself)\b/gi : /\b(she|her|hers|herself)\b/gi;
        // Never touch text inside HTML tags/attributes.
        return text.replace(/(<[^>]*>)|([^<]+)/g, (m, tag, txt) => (tag ? tag : (txt as string).replace(re, (w: string) => swapWord(w))));
      };
      {
        const knownGender = (bioData?.gender && /^(male|female)$/i.test(bioData.gender.trim()))
          ? bioData.gender.trim()
          : (fastFacts.gender || '');
        if (knownGender) {
          const before = `${articleContent}${introSectionContent}${section2Content}`;
          articleContent = enforcePronouns(articleContent, knownGender);
          introSectionContent = enforcePronouns(introSectionContent, knownGender);
          section2Content = enforcePronouns(section2Content, knownGender);
          const changed = before !== `${articleContent}${introSectionContent}${section2Content}`;
          console.log(`Pronoun repair: gender=${knownGender}, changed=${changed}`);
        }
      }

      // ===== Source-mention scrub =====
      // The research block explicitly forbids naming sources, but writers occasionally
      // slip in "according to Wikipedia" / "sources like her Wikipedia page". Drop those
      // sentences (or the citation clause) so the prose stays editorial.
      {
        const SOURCE_SENTENCE_RE = /[^.!?]*\b(?:according to|per|sources? (?:like|such as|including)|as (?:noted|reported|listed) (?:on|by|in))\b[^.!?]*\b(wikipedia|imdb|celebritynetworth|famousbirthdays|wikidata|web sources?|online sources?|search results?)\b[^.!?]*[.!?]\s*/gi;
        const scrubSources = (t: string): string => {
          if (!t) return t;
          let out = t.replace(SOURCE_SENTENCE_RE, '');
          out = out.replace(/[ \t]*\(?\b(?:source|sources|via)\s*:\s*[^)<.\n]{0,60}\)?/gi, '');
          // Collapse only intra-line runs of spaces/tabs — line breaks and blank-line
          // paragraph boundaries created by the 3-sentence split must survive.
          return out.replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+([.,;])/g, '$1');
        };
        const beforeScrub = `${articleContent}${introSectionContent}${section2Content}`;
        articleContent = scrubSources(articleContent);
        introSectionContent = scrubSources(introSectionContent);
        section2Content = scrubSources(section2Content);
        if (beforeScrub !== `${articleContent}${introSectionContent}${section2Content}`) {
          console.log('Source-mention scrub: removed source-citing sentence(s)');
        }
      }

      // Idempotent guard: if any post-processing step above flattened the prose
      // back into single long runs, re-apply the 3-sentence split so the 1em
      // paragraph spacing can never be silently lost.
      articleContent = splitProsePer3Sentences(articleContent);
      introSectionContent = splitProsePer3Sentences(introSectionContent);
      section2Content = splitProsePer3Sentences(section2Content);

      // ===== Fictional characters: keep only the net-worth section =====
      // Sections like Early Life, Career, Personal Life and Assets Owned are
      // meaningless for someone who does not exist, so everything from the h2
      // AFTER the net-worth heading onwards is dropped. Intro, the net-worth
      // section, the YouTube video and the FAQs are untouched.
      if (subjectClass.isFictional && articleContent) {
        const headingRe = /<h2\b[^>]*>([\s\S]*?)<\/h2>/gi;
        const found: Array<{ index: number; text: string }> = [];
        let hm: RegExpExecArray | null;
        while ((hm = headingRe.exec(articleContent))) {
          found.push({ index: hm.index, text: hm[1].replace(/<[^>]+>/g, ' ').trim() });
        }
        const nwIdx = found.findIndex(h => /net\s*worth/i.test(h.text));
        const cutFrom = nwIdx >= 0 ? found[nwIdx + 1]?.index : found[0]?.index;
        if (typeof cutFrom === 'number') {
          const dropped = found.slice(nwIdx >= 0 ? nwIdx + 1 : 0).map(h => h.text);
          articleContent = articleContent.slice(0, cutFrom).trim();
          console.log(`Fictional subject: dropped ${dropped.length} non-net-worth section(s): ${dropped.join(' | ')}`);
        }
      }




      // Assemble full article
      let fullContent = '';
      // Captured sections for Gutenberg block emission (article template only).
      // Mirror-writes to these variables happen at the same point as `fullContent +=`,
      // so non-article paths keep behaving identically.
      let fontLinkHtml = '';
      let netWorthBoxHtml = '';
      let glanceHtml = '';
      let profilesHtml = '';
      let faqHeadingHtml = '';
      
      // Theme color & font — from request or defaults
      const articleThemeColor = (request as any).themeColor || '#008181';
      const articleFontFamily = (request as any).fontFamily || '';
      const articleFontCss = articleFontFamily ? `'${articleFontFamily}',sans-serif` : '';
      const articleFontUrl = articleFontFamily ? `https://fonts.googleapis.com/css2?family=${encodeURIComponent(articleFontFamily)}&display=swap` : '';
      
      // Compute a lighter shade for the gradient background
      const hexToRgb = (hex: string) => {
        const r = parseInt(hex.slice(1, 3), 16);
        const g = parseInt(hex.slice(3, 5), 16);
        const b = parseInt(hex.slice(5, 7), 16);
        return { r, g, b };
      };
      const rgb = hexToRgb(articleThemeColor);
      const lightBg1 = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.08)`;
      const lightBg2 = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.12)`;
      
      // Google Font link if custom font is set
      if (articleFontUrl) {
        fontLinkHtml = `<link href="${articleFontUrl}" rel="stylesheet">`;
        fullContent += fontLinkHtml + `\n\n`;
      }
      
      if (headingFigure) {
        const fontStyle = articleFontCss ? ` font-family: ${articleFontCss};` : '';
        netWorthBoxHtml = `<div style="background: linear-gradient(135deg, ${lightBg1}, ${lightBg2}); border-left: 4px solid ${articleThemeColor}; border-radius: 12px; padding: 20px 24px; margin: 0 0 30px 0;">` +
          `<h5 style="color: ${articleThemeColor}; margin: 0 0 8px 0; text-transform: uppercase; letter-spacing: 1px;${fontStyle}">Estimated Net Worth <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="${articleThemeColor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:middle;margin:0 4px;"><circle cx="12" cy="12" r="10"></circle><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 0 1 0 4H8"></path><path d="M12 18V6"></path></svg></h5>` +
          `<p style="color: #1a202c; margin: 0;${fontStyle}"><strong>${headingFigure}</strong></p>` +
          `</div>`;
        fullContent += netWorthBoxHtml + `\n\n`;
      }
      
      // ========== Intro section (custom prompt content, no heading) ==========
      if (introSectionContent) {
        fullContent += `<div style="margin: 0 0 30px 0;">${introSectionContent}</div>\n\n`;
        console.log('Added intro section content');
      }
      
      // ========== Body-mining last-resort fallback ==========
      // If glance fields are still empty/Unknown, mine the generated article body for them.
      try {
        const isMissingBio = (v?: string) => !v || /^unknown$/i.test(String(v).trim());
        const bioFieldKeys = ['fullName','birthDate','birthPlace','nationality','height','profession','spouse','children','parents','gender'] as const;
        const missingBio = bioFieldKeys.filter(k => isMissingBio((bioData as Record<string, string>)[k]));
        if (missingBio.length > 0 && articleContent) {
          const bodyText = articleContent
            .replace(/<style[\s\S]*?<\/style>/gi, '')
            .replace(/<script[\s\S]*?<\/script>/gi, '')
            .replace(/<[^>]+>/g, ' ')
            .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 12000);

          // Reuse the existing snippet extractor by faking a Searlo response shape.
          const fakeJson = { __items: [{ title: bioSearchName, snippet: bodyText }] };
          const mined = extractSearloSnippets(fakeJson, bioSearchName) || {};
          const filledByRegex: string[] = [];
          const selfFilterKey = (k: string, v: string): string => {
            if (k === 'spouse' || k === 'children' || k === 'parents') {
              if (k === 'children' && /^\d+$/.test(v.trim())) return v;
              const filtered = filterSelfFromList(v, bioSearchName);
              if (filtered !== v) console.log(`Bio: stripped self from ${k} "${v}" -> "${filtered}" subject="${bioSearchName}" (body-mine)`);
              return filtered;
            }
            return v;
          };
          const validateMined = (k: string, v: string): string | null => {
            if (k === 'spouse' || k === 'parents') {
              if (looksLikeStatusPhraseOuter(v) || !looksLikePersonName(v)) {
                console.log(`Bio: rejected body-mined ${k} value="${v}" reason=invalid-name subject="${bioSearchName}"`);
                return null;
              }
            }
            if (k === 'spouse' || k === 'parents' || k === 'children') {
              if (!(k === 'children' && /^\d+$/.test(v.trim()))) {
                const collide = crossContaminates(k as any, v, bioData as Record<string, string>);
                if (collide) {
                  console.log(`Bio: rejected body-mined ${k} value="${v}" reason=cross-contam:${collide} subject="${bioSearchName}"`);
                  return null;
                }
              }
            }
            return v;
          };
          for (const k of missingBio) {
            let v = (mined as Record<string, string>)[k];
            if (v && !/^unknown$/i.test(v.trim())) {
              v = selfFilterKey(k, v.trim());
              if (v) v = validateMined(k, v) || '';
              if (v) {
                (bioData as Record<string, string>)[k] = v;
                filledByRegex.push(k);
              }
            }
          }

          // If still missing, one Mistral pass over the body text.
          const stillMissingBody = bioFieldKeys.filter(k => isMissingBio((bioData as Record<string, string>)[k]));
          const MISTRAL_BODY_KEY = Deno.env.get('MISTRAL_API_KEY');
          const filledByMistral: string[] = [];
          // Only the sentences that can carry a bio fact go to the model; the full
          // article was ~3.4k input tokens for a ~60 token answer.
          const bodyEvidence = trimEvidenceForFacts(bodyText, bioSearchName, 1200);
          if (stillMissingBody.length > 0 && MISTRAL_BODY_KEY && bodyEvidence.length >= 60) {
            try {
              const parsed = await factsJsonCall({
                label: 'body-mine',
                apiKey: MISTRAL_BODY_KEY,
                timeoutMs: 8000,
                system: `Extract biographical facts about the subject using ONLY the article text provided. Reply with ONLY a JSON object. Do not invent. Use "Unknown" if the article text does not state the fact. CRITICAL: "spouse", "children", and "parents" must NEVER equal or contain the subject's own name. "parents" must be the subject's mother/father, NEVER their spouse, partner, or child. "children" must be the subject's son/daughter, NEVER their spouse or parent. If the only candidate is the subject themselves, or if the article does not explicitly identify a parent's name (e.g. "son of X", "born to X and Y"), return "Unknown".`,
                user: `Subject: ${bioSearchName}\n\nReturn JSON with exactly these keys: ${stillMissingBody.join(', ')}.\n\nARTICLE EXCERPTS:\n${bodyEvidence}`,

              });
              if (parsed) {
                for (const k of stillMissingBody) {
                  let v = parsed?.[k];
                  if (typeof v === 'string' && v.trim() && !/^unknown$/i.test(v.trim())) {
                    v = selfFilterKey(k, v.trim());
                    if (v) v = validateMined(k, v) || '';
                    if (v) {
                      (bioData as Record<string, string>)[k] = v;
                      filledByMistral.push(k);
                    }
                  }
                }
              }
            } catch (e) {
              console.log('body-mine: mistral error:', e instanceof Error ? e.message : e);
            }
          }

          // Final safety net AFTER body-mining: re-validate family fields once more.
          for (const k of ['spouse', 'parents', 'children'] as const) {
            const cur = (bioData as Record<string, string>)[k];
            if (!cur || /^unknown$/i.test(cur)) continue;
            if (k === 'children' && /^\d+$/.test(cur.trim())) continue;
            const cleaned = filterSelfFromList(cur, bioSearchName);
            if (!cleaned || isSelfName(cleaned, bioSearchName)) {
              console.log(`Bio: rejected self-as-${k} value="${cur}" subject="${bioSearchName}" (post-body-mine)`);
              (bioData as Record<string, string>)[k] = 'Unknown';
              continue;
            }
            (bioData as Record<string, string>)[k] = cleaned;
            if ((k === 'spouse' || k === 'parents') && !isCanonicalFamilyValue(k, cleaned)
                && (looksLikeStatusPhraseOuter(cleaned) || !looksLikePersonName(cleaned))) {
              console.log(`Bio: rejected non-name ${k} value="${cleaned}" subject="${bioSearchName}" (post-body-mine)`);
              noteBioReason(k, 'rejected_by_validator');
              (bioData as Record<string, string>)[k] = 'Unknown';
              continue;
            }

            const collide = crossContaminates(k, cleaned, bioData as Record<string, string>);
            if (collide) {
              console.log(`Bio: rejected ${k} value="${cleaned}" reason=cross-contam:${collide} subject="${bioSearchName}" (post-body-mine)`);
              (bioData as Record<string, string>)[k] = 'Unknown';
            }
          }

          const stillUnknown = bioFieldKeys.filter(k => isMissingBio((bioData as Record<string, string>)[k]));
          console.log(`body-mine: filled [${filledByRegex.join(',')}] via regex; [${filledByMistral.join(',')}] via mistral; still unknown: [${stillUnknown.join(',')}]`);
        }
      } catch (e) {
        console.log('body-mine: error:', e instanceof Error ? e.message : e);
      }


      // ========== Alias resolution (legal name -> public/stage name) ==========
      // For public-figure spouses, search returns the legal name (e.g. "Kentrell DeSean Gaulden")
      // even when the well-known public name is "Kevin Gates". Resolve via Mistral, then store
      // the alias so the cross-role sanitizer below can detect contamination across name forms.
      const familyAliases: Record<'spouse' | 'parents' | 'children', string[]> = { spouse: [], parents: [], children: [] };
      try {
        const MISTRAL_ALIAS_KEY = Deno.env.get('MISTRAL_API_KEY');
        const spouseRaw = ((bioData as Record<string, string>).spouse || '').trim();
        if (MISTRAL_ALIAS_KEY && spouseRaw && !/^unknown$/i.test(spouseRaw) && looksLikePersonName(spouseRaw)) {
          const parsed = (await factsJsonCall({
            label: 'bio-alias',
            apiKey: MISTRAL_ALIAS_KEY,
            timeoutMs: 6000,
            system: `You normalize person names. If the given name is the LEGAL/birth name of a public figure who is much better known by a stage/public name (e.g. "Kentrell DeSean Gaulden" -> "Kevin Gates", "Sean Combs" -> "Diddy" only if Diddy is more common), return the public name. Otherwise return the input unchanged. Reply with ONLY JSON: {"publicName":"...","isAlias":true|false}`,
            user: `Name: ${spouseRaw}\nContext: spouse of ${bioSearchName}`,
            usable: (p: any) => typeof p?.publicName === 'string' && p.publicName.trim().length > 0,
          })) || {};
          {
            const publicName = typeof parsed?.publicName === 'string' ? parsed.publicName.trim() : '';
            const isAlias = parsed?.isAlias === true;
            if (publicName && isAlias && publicName.toLowerCase() !== spouseRaw.toLowerCase() && looksLikePersonName(publicName)) {
              console.log(`Bio alias: spouse "${spouseRaw}" -> public "${publicName}"`);
              (bioData as Record<string, string>).spouse = publicName;
              familyAliases.spouse.push(spouseRaw, publicName);
            } else {
              familyAliases.spouse.push(spouseRaw);
            }
          }
        } else if (spouseRaw) {
          familyAliases.spouse.push(spouseRaw);
        }
        const parentsRaw = ((bioData as Record<string, string>).parents || '').trim();
        if (parentsRaw && !/^unknown$/i.test(parentsRaw)) familyAliases.parents.push(parentsRaw);
        const childrenRaw = ((bioData as Record<string, string>).children || '').trim();
        if (childrenRaw && !/^unknown$/i.test(childrenRaw)) familyAliases.children.push(childrenRaw);
      } catch (e) {
        console.log('Bio alias resolution error:', e instanceof Error ? e.message : e);
      }


      // ========== FINAL pre-glance family sanitizer ==========
      // Authoritative role: spouse > children > parents.
      // If the same person name appears across roles (or aliases), keep the higher-priority role and clear the others.
      // Also re-checks status-phrase / non-name junk one last time.
      try {
        // Last-mile backstop: scrub any value that leaked through earlier extractors
        // (wikidata / mistral bio-fill / refinement) and still contains page-title
        // artifact words ("Biography", "Wiki", "Net Worth", etc.) or the subject's
        // own last name. Runs BEFORE the role-overlap loop so junk can't promote.
        try {
          const FINAL_ARTIFACT_RE = /\b(Biography|Wiki(?:pedia)?|Net\s*Worth|Networth|Career|Profile|IMDb|Fandom|Lifestyle|Salary|Quotes)\b/i;
          for (const field of ['spouse', 'children', 'parents'] as const) {
            const val = ((bioData as Record<string, string>)[field] || '').trim();
            if (!val || /^unknown$/i.test(val)) continue;
            // Children may legitimately be a pure integer ("2") — skip name checks then.
            if (field === 'children' && /^\d+$/.test(val)) continue;
            if (FINAL_ARTIFACT_RE.test(val)) {
              console.log(`Bio final backstop: rejected ${field}="${val}" — page-title artifact word`);
              (bioData as Record<string, string>)[field] = 'Unknown';
              continue;
            }
            // NOTE: previously we rejected any value containing the subject's own
            // last name. That was wrong — relatives normally share a surname
            // (Suri Cruise, Charles Chan, Aryan Khan). The full-name self-match
            // is still handled by isSelfName/filterSelfFromList earlier in the
            // pipeline, which requires multi-token overlap.
            if (field !== 'children' && !isCanonicalFamilyValue(field, val) && !looksLikePersonName(val)) {
              console.log(`Bio final backstop: rejected ${field}="${val}" — not a person name`);
              noteBioReason(field, 'rejected_by_validator');
              (bioData as Record<string, string>)[field] = 'Unknown';
              continue;
            }
          }
        } catch (e) {
          console.log('Bio final backstop error:', e instanceof Error ? e.message : e);
        }

        const order: Array<'spouse' | 'children' | 'parents'> = ['spouse', 'children', 'parents'];
        for (let i = 0; i < order.length; i++) {
          const k = order[i];
          const cur = ((bioData as Record<string, string>)[k] || '').trim();
          if (!cur || /^unknown$/i.test(cur)) continue;
          const curCanonical = isCanonicalFamilyValue(k, cur);
          // Strip self (canonical, pipeline-formatted values are left untouched)
          if (!curCanonical && !(k === 'children' && /^\d+$/.test(cur))) {
            const cleaned = filterSelfFromList(cur, bioSearchName);
            if (!cleaned || isSelfName(cleaned, bioSearchName)) {
              console.log(`Bio final: rejected self-as-${k} value="${cur}" subject="${bioSearchName}"`);
              noteBioReason(k, 'rejected_by_validator');
              (bioData as Record<string, string>)[k] = 'Unknown';
              continue;
            }
            (bioData as Record<string, string>)[k] = cleaned;
          }
          // For spouse + parents, must look like a person name (canonical exempt)
          if ((k === 'spouse' || k === 'parents')) {
            const v = (bioData as Record<string, string>)[k];
            if (!isCanonicalFamilyValue(k, v) && (looksLikeStatusPhraseOuter(v) || !looksLikePersonName(v))) {
              console.log(`Bio final: rejected non-name ${k}="${v}" subject="${bioSearchName}"`);
              noteBioReason(k, 'rejected_by_validator');
              (bioData as Record<string, string>)[k] = 'Unknown';
              continue;
            }
          }

          // Cross-role: clear THIS field if it overlaps with a higher-priority role already set.
          const v = (bioData as Record<string, string>)[k];
          if (!v || /^unknown$/i.test(v)) continue;
          for (let j = 0; j < i; j++) {
            const higher = order[j];
            const hv = ((bioData as Record<string, string>)[higher] || '').trim();
            const splitNames = (s: string) => s.replace(/\(.*?\)/g, '').split(/\s*(?:,|\band\b|\/|;)\s*/i).map(t => t.trim()).filter(Boolean);
            // Compare against the higher-role current value AND any known aliases for that role.
            const higherSources = [hv, ...(familyAliases[higher] || [])].filter(s => s && !/^unknown$/i.test(s));
            const vs = splitNames(v);
            let collide = false;
            for (const hs of higherSources) {
              const hvs = splitNames(hs);
              if (vs.some(a => hvs.some(b => isSelfName(a, b) || isSelfName(b, a)))) { collide = true; break; }
            }
            if (collide) {
              console.log(`Bio final: cleared ${k}="${v}" because it overlaps with ${higher}=[${higherSources.join(' | ')}] subject="${bioSearchName}"`);
              (bioData as Record<string, string>)[k] = 'Unknown';
              break;
            }
          }
        }
        // Children format: accept many human-written formats. Reject only if it doesn't contain any name-like token.
        const cv = ((bioData as Record<string, string>).children || '').trim();
        if (cv && !/^unknown$/i.test(cv)) {
          const okPureInt = /^\d+$/.test(cv);
          const okIntNames = /^\d+\s*[\(\-–—:,]?\s*(?:children|kids|including)?\s*[:\-–—,]?\s*\(?[A-Z][^)]*\)?$/i.test(cv);
          const okNameList = /[A-Z][a-z]+(?:\s+[A-Z][a-z]+)+/.test(cv) && !looksLikeStatusPhrase(cv);
          if (!(okPureInt || okIntNames || okNameList)) {
            console.log(`Bio final: rejected children format value="${cv}"`);
            (bioData as Record<string, string>).children = 'Unknown';
          }
        }
        console.log(`Bio final family: spouse="${bioData.spouse}" children="${bioData.children}" parents="${bioData.parents}"`);
      } catch (e) {
        console.log('Bio final family sanitize error:', e instanceof Error ? e.message : e);
      }

      // ========== "At a Glance" biographical section ==========
      const celebrityNameForGlance = topic

        .replace(/\b(net\s*worth|biography|bio|age|height|weight|wiki|salary|income|career|lifestyle)\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
      const glanceName = celebrityNameForGlance || topic;

      // ---- Glance value normalization ----
      // [regex over birthPlace text, full country name, demonym]
      const COUNTRY_TABLE: Array<[RegExp, string, string]> = [
        [/\b(?:United States|U\.?S\.?A?\.?|America|Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming)\b/i, 'United States', 'American'],
        [/\b(?:United Kingdom|U\.?K\.?|Britain|Great Britain|England|London|Manchester|Liverpool|Birmingham)\b/i, 'United Kingdom', 'British'],
        [/\bScotland\b|\bGlasgow\b|\bEdinburgh\b/i, 'Scotland', 'Scottish'],
        [/\bWales\b|\bCardiff\b/i, 'Wales', 'Welsh'],
        [/\bNorthern Ireland\b|\bBelfast\b/i, 'Northern Ireland', 'Northern Irish'],
        [/\bCanad(?:a|ian)\b|\b(?:Ontario|Quebec|Alberta|British Columbia|Manitoba|Saskatchewan|Nova Scotia|Toronto|Montreal|Vancouver)\b/i, 'Canada', 'Canadian'],
        [/\bAustralia\b|\b(?:Sydney|Melbourne|Brisbane|Perth|Queensland|Victoria|New South Wales)\b/i, 'Australia', 'Australian'],
        [/\bNew Zealand\b|\bAuckland\b|\bWellington\b/i, 'New Zealand', 'New Zealander'],
        [/\bIndia\b|\b(?:Mumbai|Delhi|Bangalore|Chennai|Kolkata|Hyderabad)\b/i, 'India', 'Indian'],
        [/\bPakistan\b|\bKarachi\b|\bLahore\b|\bIslamabad\b/i, 'Pakistan', 'Pakistani'],
        [/\bBangladesh\b|\bDhaka\b/i, 'Bangladesh', 'Bangladeshi'],
        [/\bChina\b|\b(?:Beijing|Shanghai|Guangzhou)\b/i, 'China', 'Chinese'],
        [/\bJapan\b|\bTokyo\b|\bOsaka\b/i, 'Japan', 'Japanese'],
        [/\bFrance\b|\bParis\b/i, 'France', 'French'],
        [/\bGermany\b|\bBerlin\b|\bMunich\b/i, 'Germany', 'German'],
        [/\bItaly\b|\bRome\b|\bMilan\b/i, 'Italy', 'Italian'],
        [/\bSpain\b|\bMadrid\b|\bBarcelona\b/i, 'Spain', 'Spanish'],
        [/\bPortugal\b|\bLisbon\b/i, 'Portugal', 'Portuguese'],
        [/\bBrazil\b|\b(?:Rio de Janeiro|S[ãa]o Paulo)\b/i, 'Brazil', 'Brazilian'],
        [/\bMexico\b/i, 'Mexico', 'Mexican'],
        [/\bArgentina\b|\bBuenos Aires\b/i, 'Argentina', 'Argentine'],
        [/\bRussia\b|\bMoscow\b/i, 'Russia', 'Russian'],
        [/\b(?:South )?Korea\b|\bSeoul\b/i, 'South Korea', 'Korean'],
        [/\bNigeria\b|\bLagos\b/i, 'Nigeria', 'Nigerian'],
        [/\bSouth Africa\b|\bJohannesburg\b|\bCape Town\b/i, 'South Africa', 'South African'],
        [/\bIsrael\b|\bTel Aviv\b/i, 'Israel', 'Israeli'],
        [/\bTurkey\b|\bIstanbul\b/i, 'Turkey', 'Turkish'],
        [/\bSweden\b|\bStockholm\b/i, 'Sweden', 'Swedish'],
        [/\bNetherlands\b|\bAmsterdam\b/i, 'Netherlands', 'Dutch'],
        [/\bSwitzerland\b/i, 'Switzerland', 'Swiss'],
        [/\bIreland\b|\bDublin\b/i, 'Ireland', 'Irish'],
        [/\bNorway\b|\bOslo\b/i, 'Norway', 'Norwegian'],
        [/\bDenmark\b|\bCopenhagen\b/i, 'Denmark', 'Danish'],
        [/\bFinland\b|\bHelsinki\b/i, 'Finland', 'Finnish'],
        [/\bBelgium\b|\bBrussels\b/i, 'Belgium', 'Belgian'],
        [/\bAustria\b|\bVienna\b/i, 'Austria', 'Austrian'],
        [/\bPoland\b|\bWarsaw\b/i, 'Poland', 'Polish'],
        [/\bGreece\b|\bAthens\b/i, 'Greece', 'Greek'],
        [/\bPhilippines\b|\bManila\b/i, 'Philippines', 'Filipino'],
        [/\bIndonesia\b|\bJakarta\b/i, 'Indonesia', 'Indonesian'],
        [/\bThailand\b|\bBangkok\b/i, 'Thailand', 'Thai'],
        [/\bVietnam\b|\bHanoi\b/i, 'Vietnam', 'Vietnamese'],
        [/\bMalaysia\b/i, 'Malaysia', 'Malaysian'],
        [/\bSingapore\b/i, 'Singapore', 'Singaporean'],
        [/\bEgypt\b|\bCairo\b/i, 'Egypt', 'Egyptian'],
        [/\bUnited Arab Emirates\b|\bUAE\b|\bDubai\b|\bAbu Dhabi\b/i, 'United Arab Emirates', 'Emirati'],
        [/\bSaudi Arabia\b|\bRiyadh\b/i, 'Saudi Arabia', 'Saudi'],
        [/\bIran\b|\bTehran\b/i, 'Iran', 'Iranian'],
        [/\bIraq\b|\bBaghdad\b/i, 'Iraq', 'Iraqi'],
      ];

      // City → canonical "City, Region, Country" hierarchy. Deterministic safety
      // net for the most common celebrity birthplaces, applied BEFORE the
      // COUNTRY_TABLE append so we always get the full hierarchy (not just a
      // country tacked on). The Wikidata enrichment occasionally returns just
      // a city label (e.g. "Syracuse") or the wrong country (e.g. "Victoria
      // Peak, Australia" for Jackie Chan); this table corrects both cases.
      const CITY_HIERARCHY: Array<[RegExp, string]> = [
        // USA cities
        [/^syracuse(,|$)/i,        'Syracuse, New York, USA'],
        [/^los angeles(,|$)/i,     'Los Angeles, California, USA'],
        [/^new york(,|$)/i,        'New York City, New York, USA'],
        [/^brooklyn(,|$)/i,        'Brooklyn, New York, USA'],
        [/^queens(,|$)/i,          'Queens, New York, USA'],
        [/^manhattan(,|$)/i,       'Manhattan, New York, USA'],
        [/^the bronx(,|$)/i,       'The Bronx, New York, USA'],
        [/^chicago(,|$)/i,         'Chicago, Illinois, USA'],
        [/^houston(,|$)/i,         'Houston, Texas, USA'],
        [/^dallas(,|$)/i,          'Dallas, Texas, USA'],
        [/^austin(,|$)/i,          'Austin, Texas, USA'],
        [/^miami(,|$)/i,           'Miami, Florida, USA'],
        [/^orlando(,|$)/i,         'Orlando, Florida, USA'],
        [/^atlanta(,|$)/i,         'Atlanta, Georgia, USA'],
        [/^boston(,|$)/i,          'Boston, Massachusetts, USA'],
        [/^philadelphia(,|$)/i,    'Philadelphia, Pennsylvania, USA'],
        [/^pittsburgh(,|$)/i,      'Pittsburgh, Pennsylvania, USA'],
        [/^detroit(,|$)/i,         'Detroit, Michigan, USA'],
        [/^minneapolis(,|$)/i,     'Minneapolis, Minnesota, USA'],
        [/^seattle(,|$)/i,         'Seattle, Washington, USA'],
        [/^portland(,|$)/i,        'Portland, Oregon, USA'],
        [/^san francisco(,|$)/i,   'San Francisco, California, USA'],
        [/^san diego(,|$)/i,       'San Diego, California, USA'],
        [/^san jose(,|$)/i,        'San Jose, California, USA'],
        [/^oakland(,|$)/i,         'Oakland, California, USA'],
        [/^sacramento(,|$)/i,      'Sacramento, California, USA'],
        [/^long beach(,|$)/i,      'Long Beach, California, USA'],
        [/^las vegas(,|$)/i,       'Las Vegas, Nevada, USA'],
        [/^phoenix(,|$)/i,         'Phoenix, Arizona, USA'],
        [/^denver(,|$)/i,          'Denver, Colorado, USA'],
        [/^washington(,|$)/i,      'Washington, D.C., USA'],
        [/^new orleans(,|$)/i,     'New Orleans, Louisiana, USA'],
        [/^honolulu(,|$)/i,        'Honolulu, Hawaii, USA'],
        // UK / Ireland
        [/^london(,|$)/i,          'London, England, UK'],
        [/^manchester(,|$)/i,      'Manchester, England, UK'],
        [/^liverpool(,|$)/i,       'Liverpool, England, UK'],
        [/^birmingham(,|$)/i,      'Birmingham, England, UK'],
        [/^leeds(,|$)/i,           'Leeds, England, UK'],
        [/^glasgow(,|$)/i,         'Glasgow, Scotland, UK'],
        [/^edinburgh(,|$)/i,       'Edinburgh, Scotland, UK'],
        [/^cardiff(,|$)/i,         'Cardiff, Wales, UK'],
        [/^belfast(,|$)/i,         'Belfast, Northern Ireland, UK'],
        [/^dublin(,|$)/i,          'Dublin, Ireland'],
        // Canada / Australia / NZ
        [/^toronto(,|$)/i,         'Toronto, Ontario, Canada'],
        [/^vancouver(,|$)/i,       'Vancouver, British Columbia, Canada'],
        [/^montreal(,|$)/i,        'Montreal, Quebec, Canada'],
        [/^ottawa(,|$)/i,          'Ottawa, Ontario, Canada'],
        [/^sydney(,|$)/i,          'Sydney, New South Wales, Australia'],
        [/^melbourne(,|$)/i,       'Melbourne, Victoria, Australia'],
        [/^brisbane(,|$)/i,        'Brisbane, Queensland, Australia'],
        [/^perth(,|$)/i,           'Perth, Western Australia, Australia'],
        [/^auckland(,|$)/i,        'Auckland, New Zealand'],
        // Hong Kong / Greater China / Taiwan / Macau
        [/^victoria peak(,|$)/i,   'Victoria Peak, Hong Kong'],
        [/^kowloon(,|$)/i,         'Kowloon, Hong Kong'],
        [/^hong kong(,|$)/i,       'Hong Kong'],
        [/^british hong kong(,|$)/i, 'Hong Kong'],
        [/^macau(,|$)/i,           'Macau'],
        [/^taipei(,|$)/i,          'Taipei, Taiwan'],
        [/^beijing(,|$)/i,         'Beijing, China'],
        [/^shanghai(,|$)/i,        'Shanghai, China'],
        [/^guangzhou(,|$)/i,       'Guangzhou, China'],
        [/^shenzhen(,|$)/i,        'Shenzhen, China'],
        // India
        [/^new delhi(,|$)/i,       'New Delhi, India'],
        [/^delhi(,|$)/i,           'Delhi, India'],
        [/^mumbai(,|$)/i,          'Mumbai, Maharashtra, India'],
        [/^bombay(,|$)/i,          'Mumbai, Maharashtra, India'],
        [/^bangalore(,|$)/i,       'Bangalore, Karnataka, India'],
        [/^bengaluru(,|$)/i,       'Bengaluru, Karnataka, India'],
        [/^chennai(,|$)/i,         'Chennai, Tamil Nadu, India'],
        [/^madras(,|$)/i,          'Chennai, Tamil Nadu, India'],
        [/^kolkata(,|$)/i,         'Kolkata, West Bengal, India'],
        [/^calcutta(,|$)/i,        'Kolkata, West Bengal, India'],
        [/^hyderabad(,|$)/i,       'Hyderabad, Telangana, India'],
        [/^pune(,|$)/i,            'Pune, Maharashtra, India'],
        // Pakistan / Bangladesh / SE Asia
        [/^karachi(,|$)/i,         'Karachi, Pakistan'],
        [/^lahore(,|$)/i,          'Lahore, Pakistan'],
        [/^islamabad(,|$)/i,       'Islamabad, Pakistan'],
        [/^dhaka(,|$)/i,           'Dhaka, Bangladesh'],
        [/^bangkok(,|$)/i,         'Bangkok, Thailand'],
        [/^manila(,|$)/i,          'Manila, Philippines'],
        [/^jakarta(,|$)/i,         'Jakarta, Indonesia'],
        [/^singapore(,|$)/i,       'Singapore'],
        [/^kuala lumpur(,|$)/i,    'Kuala Lumpur, Malaysia'],
        // Japan / Korea
        [/^tokyo(,|$)/i,           'Tokyo, Japan'],
        [/^osaka(,|$)/i,           'Osaka, Japan'],
        [/^kyoto(,|$)/i,           'Kyoto, Japan'],
        [/^seoul(,|$)/i,           'Seoul, South Korea'],
        [/^busan(,|$)/i,           'Busan, South Korea'],
        // Europe / Middle East / LATAM (cherry-picked)
        [/^paris(,|$)/i,           'Paris, France'],
        [/^berlin(,|$)/i,          'Berlin, Germany'],
        [/^munich(,|$)/i,          'Munich, Germany'],
        [/^rome(,|$)/i,            'Rome, Italy'],
        [/^milan(,|$)/i,           'Milan, Italy'],
        [/^madrid(,|$)/i,          'Madrid, Spain'],
        [/^barcelona(,|$)/i,       'Barcelona, Spain'],
        [/^amsterdam(,|$)/i,       'Amsterdam, Netherlands'],
        [/^stockholm(,|$)/i,       'Stockholm, Sweden'],
        [/^oslo(,|$)/i,            'Oslo, Norway'],
        [/^moscow(,|$)/i,          'Moscow, Russia'],
        [/^istanbul(,|$)/i,        'Istanbul, Turkey'],
        [/^tel aviv(,|$)/i,        'Tel Aviv, Israel'],
        [/^dubai(,|$)/i,           'Dubai, UAE'],
        [/^abu dhabi(,|$)/i,       'Abu Dhabi, UAE'],
        [/^cairo(,|$)/i,           'Cairo, Egypt'],
        [/^lagos(,|$)/i,           'Lagos, Nigeria'],
        [/^johannesburg(,|$)/i,    'Johannesburg, South Africa'],
        [/^cape town(,|$)/i,       'Cape Town, South Africa'],
        [/^rio de janeiro(,|$)/i,  'Rio de Janeiro, Brazil'],
        [/^sao paulo(,|$)/i,       'São Paulo, Brazil'],
        [/^são paulo(,|$)/i,       'São Paulo, Brazil'],
        [/^buenos aires(,|$)/i,    'Buenos Aires, Argentina'],
        [/^mexico city(,|$)/i,     'Mexico City, Mexico'],
      ];
      // Enrichment: if birthPlace is a single token (no comma) like "Hong Kong"
      // or "Syracuse", scan the cleaned snippets for a richer "<City>, ..., <currentValue>"
      // phrase (e.g. "born in Victoria Peak, Hong Kong") and promote to that.
      // Runs BEFORE the pre-clean / CITY_HIERARCHY so the canonical hierarchy
      // upgrade can then add a full City, Region, Country form.
      if (
        bioData.birthPlace &&
        bioData.birthPlace !== 'Unknown' &&
        !bioData.birthPlace.includes(',') &&
        typeof cleanedSnippets === 'string' && cleanedSnippets.length > 0
      ) {
        const current = bioData.birthPlace.trim();
        const currentEsc = current.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        // Look for "in <City>, [Region, ]<current>" anchored on "born", "in", or sentence start.
        const enrichPatterns: RegExp[] = [
          new RegExp(`\\bborn\\s+(?:in\\s+)?(?:[A-Z][\\w''\\-]*(?:\\s+[A-Z][\\w''\\-]*)*\\s+on\\s+[^,]+,\\s+)?in\\s+([A-Z][A-Za-z''\\-]+(?:\\s+[A-Z][A-Za-z''\\-]+){0,3}),\\s+(?:[A-Z][A-Za-z''\\-]+(?:\\s+[A-Z][A-Za-z''\\-]+){0,2},\\s+)?${currentEsc}\\b`, 'i'),
          new RegExp(`\\bin\\s+([A-Z][A-Za-z''\\-]+(?:\\s+[A-Z][A-Za-z''\\-]+){0,3}),\\s+${currentEsc}\\b`, 'i'),
        ];
        for (const re of enrichPatterns) {
          const m = cleanedSnippets.match(re);
          if (m && m[1]) {
            const city = m[1].trim();
            // Reject if "city" is actually a noise word or matches the current value.
            const cityLC = city.toLowerCase();
            const bad = ['the', 'a', 'an', 'and', 'but', 'his', 'her', 'their', 'born', 'son', 'daughter'];
            if (city.length >= 3 && !bad.includes(cityLC) && cityLC !== current.toLowerCase()) {
              const enriched = `${city}, ${current}`;
              console.log(`Bio birthPlace enrichment: "${current}" → "${enriched}" (from snippet match)`);
              bioData.birthPlace = enriched;
              break;
            }
          }
        }
      }

      // Pre-clean birthPlace: strip leaked DOB/age prefixes (e.g.
      // "July 3, 1962 (age 63), Syracuse, New York, U.S." -> "Syracuse, New York, U.S.")
      // and normalize bare "U.S." / "US" / "U S A" segments to "USA" so the
      // title-case formatter does not produce "U.s". Runs BEFORE the
      // CITY_HIERARCHY upgrade so the city token is clean.
      if (bioData.birthPlace && bioData.birthPlace !== 'Unknown') {
        let bp = bioData.birthPlace
          .replace(/&nbsp;|&#160;/gi, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        // Strip leading "Month D, YYYY (age N years)?, ", "D Month YYYY, " or "YYYY, " prefix.
        bp = bp.replace(
          /^(?:(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4}|\d{4})(?:\s*\(\s*age\s+\d{1,3}(?:\s+years?)?\s*\))?\s*[,;:\-–—]\s*/i,
          ''
        );
        // Drop any remaining "(age NN years?)" anywhere in the string.
        bp = bp.replace(/\s*\(\s*age\s+\d{1,3}(?:\s+years?)?\s*\)\s*/gi, ' ').replace(/\s+/g, ' ').trim();
        // Normalize historical/colonial labels to modern names so the city
        // hierarchy table below can upgrade them properly.
        bp = bp
          .replace(/\bBritish\s+Hong\s+Kong\b/gi, 'Hong Kong')
          .replace(/\bPortuguese\s+Macau\b/gi, 'Macau')
          .replace(/\bBritish\s+India\b/gi, 'India')
          .replace(/\bBritish\s+Raj\b/gi, 'India')
          .replace(/\bSoviet\s+Union\b/gi, 'Russia')
          .replace(/\bUSSR\b/g, 'Russia');
        // Normalize US/UK/UAE acronym segments so titleCase doesn't break them.
        const normalizeCountryToken = (s: string) => s
          .replace(/(^|,\s*)U\.?\s*S\.?\s*A?\.?\s*(?=,|$)/gi, '$1USA')
          .replace(/(^|,\s*)United\s+States(?:\s+of\s+America)?\s*(?=,|$)/gi, '$1USA')
          .replace(/(^|,\s*)U\.?\s*K\.?\s*(?=,|$)/gi, '$1UK')
          .replace(/(^|,\s*)United\s+Kingdom\s*(?=,|$)/gi, '$1UK')
          .replace(/(^|,\s*)U\.?\s*A\.?\s*E\.?\s*(?=,|$)/gi, '$1UAE');
        bp = normalizeCountryToken(bp).replace(/\s*,\s*/g, ', ').replace(/^[,\s]+|[,\s]+$/g, '');
        if (bp && bp !== bioData.birthPlace) {
          console.log(`Bio birthPlace pre-clean: "${bioData.birthPlace}" → "${bp}"`);
          bioData.birthPlace = bp;
        }
      }

      if (bioData.birthPlace && bioData.birthPlace !== 'Unknown') {
        const bp = bioData.birthPlace.trim();
        // Compare only the first comma-separated segment (the city) so we can
        // upgrade "Victoria Peak, Australia" → "Victoria Peak, Hong Kong"
        // and "Syracuse" → "Syracuse, New York, USA".
        const cityToken = (bp.split(',')[0] || '').trim();
        const hit = CITY_HIERARCHY.find(([re]) => re.test(cityToken + ','));
        if (hit) {
          const [, canonical] = hit;
          if (canonical.toLowerCase() !== bp.toLowerCase()) {
            console.log(`Bio birthPlace hierarchy: "${bp}" → "${canonical}"`);
            bioData.birthPlace = canonical;
          }
        }
      }

      // Ensure birthPlace contains a country (append if missing) — second pass
      // for cities not in the hierarchy table above.
      if (bioData.birthPlace && bioData.birthPlace !== 'Unknown') {
        const bp = bioData.birthPlace;
        // Recognize common country aliases (USA/UK/UAE) as "already has country"
        // so we don't double-append "United States" after "..., USA".
        const COUNTRY_ALIASES: Record<string, RegExp> = {
          'United States':  /\b(?:USA|U\.?S\.?A?\.?|United States)\b/i,
          'United Kingdom': /\b(?:UK|U\.?K\.?|United Kingdom|Britain|England|Scotland|Wales|Northern Ireland)\b/i,
          'United Arab Emirates': /\b(?:UAE|United Arab Emirates)\b/i,
        };
        const matched = COUNTRY_TABLE.find(([re]) => re.test(bp));
        if (matched) {
          const [, country] = matched;
          const aliasRe = COUNTRY_ALIASES[country] || new RegExp(`\\b${country.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
          const hasCountry = aliasRe.test(bp);
          if (!hasCountry) {
            bioData.birthPlace = `${bp.replace(/[,\s]+$/, '')}, ${country}`;
          }
        }
      }

      // Normalize nationality to demonym if it looks like a country name
      if (bioData.nationality && bioData.nationality !== 'Unknown') {
        const nat = bioData.nationality.trim();
        const matched = COUNTRY_TABLE.find(([re]) => re.test(nat));
        if (matched) {
          const [, , demonym] = matched;
          // Only replace if current value contains the country word (not already a demonym)
          if (nat.toLowerCase() !== demonym.toLowerCase()) {
            bioData.nationality = demonym;
          }
        }
      }

      // Title-case helper: capitalize each word but preserve digits/units/punctuation tokens.
      // Also preserves dotted acronyms (U.S., U.K., U.A.E., D.C., etc.) and bare
      // all-caps country/region codes (USA, UK, UAE) so we never render "U.s".
      const titleCaseGlance = (s: string): string => {
        if (!s || s === 'Unknown') return s;
        const SMALL = new Set(['of','the','and','de','la','le','von','van','der','den','di','du','y']);
        const ACRONYM_WHITELIST = new Set(['usa','us','uk','uae','dc','usaf','uss','ussr','eu','un','nyc','la','sf','dr','st','mr','mrs','ms']);
        return s.split(/(\s+|[,\/\-])/).map((tok, idx) => {
          if (/^\s+$/.test(tok) || /^[,\/\-]$/.test(tok)) return tok;
          if (/\d/.test(tok)) return tok; // dates, heights, cm
          if (/^[A-Z]{2,}$/.test(tok)) return tok; // bare acronyms
          // Dotted acronyms like U.S., U.S.A., D.C., U.K. → uppercase preserve
          const dotStripped = tok.replace(/\./g, '');
          if (/^[A-Za-z]{2,5}$/.test(dotStripped) && /\./.test(tok) && ACRONYM_WHITELIST.has(dotStripped.toLowerCase())) {
            return tok.toUpperCase();
          }
          // Plain whitelisted acronyms in any case
          if (/^[A-Za-z]{2,5}$/.test(tok) && ACRONYM_WHITELIST.has(tok.toLowerCase())) {
            return tok.toUpperCase();
          }
          const lower = tok.toLowerCase();
          if (idx > 0 && SMALL.has(lower)) return lower;
          return lower.charAt(0).toUpperCase() + lower.slice(1);
        }).join('');
      };

      // Strict birthDate validator — reject location-like values that leaked in
      // from the cascade (e.g. "Los Angeles, California"). Valid date shapes are
      // NORMALISED first: day-first ("2 February 1977", "2 Feb 1977") and ISO
      // ("1977-02-02") become "February 2, 1977" so the age line still renders.
      {
        const MONTHS_FULL = ['January','February','March','April','May','June','July','August','September','October','November','December'];
        const monthFromName = (s: string): number => {
          const t = s.toLowerCase().slice(0, 3);
          return MONTHS_FULL.findIndex(m => m.toLowerCase().slice(0, 3) === t);
        };
        const normalizeBirthDate = (raw: string): string => {
          const v = raw.trim().replace(/\s+/g, ' ').replace(/^(?:born\s+)/i, '');
          // Day-first: "2 February 1977" / "2 Feb 1977" / "2nd February 1977"
          let m = v.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?\,?\s+(\d{4})$/);
          if (m) {
            const mi = monthFromName(m[2]);
            if (mi >= 0) return `${MONTHS_FULL[mi]} ${parseInt(m[1], 10)}, ${m[3]}`;
          }
          // Month-first without comma: "February 2 1977"
          m = v.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\,?\s+(\d{4})$/);
          if (m) {
            const mi = monthFromName(m[1]);
            if (mi >= 0) return `${MONTHS_FULL[mi]} ${parseInt(m[2], 10)}, ${m[3]}`;
          }
          // ISO: "1977-02-02"
          m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
          if (m) {
            const mi = parseInt(m[2], 10) - 1;
            if (mi >= 0 && mi < 12) return `${MONTHS_FULL[mi]} ${parseInt(m[3], 10)}, ${m[1]}`;
          }
          // Month-only: "February 1977"
          m = v.match(/^([A-Za-z]{3,9})\.?\s+(\d{4})$/);
          if (m) {
            const mi = monthFromName(m[1]);
            if (mi >= 0) return `${MONTHS_FULL[mi]} ${m[2]}`;
          }
          return v;
        };
        const bd = (bioData.birthDate || '').trim();
        if (bd && !/^unknown$/i.test(bd)) {
          const normalized = normalizeBirthDate(bd);
          if (normalized !== bd) console.log(`Bio final: normalized birthDate "${bd}" → "${normalized}"`);
          const dateOk = /^(?:(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+(?:\d{1,2},\s*)?\d{4}|\d{4})$/i.test(normalized);
          if (!dateOk) {
            console.log(`Bio final: rejected non-date birthDate="${bd}"`);
            bioData.birthDate = 'Unknown';
          } else {
            bioData.birthDate = normalized;
          }
        }
      }


      // Normalize children: numeric 0 / "no children" / "none" → Unknown.
      {
        const cv = (bioData.children || '').trim();
        if (cv && !/^unknown$/i.test(cv)) {
          if (/^0+$/.test(cv) || /^(?:zero|none|no\s+(?:known\s+)?children|n\/?a)$/i.test(cv)) {
            console.log(`Bio final: normalized children="${cv}" → Unknown`);
            bioData.children = 'Unknown';
          }
        }
      }

      // ===== Final canonical resolver for At a Glance (Wikipedia + Wikidata) =====
      // Generic public-data lookup — NO subject-specific hard-coding. Runs AFTER
      // all cascade/refinement layers, so any earlier source that produced a
      // weaker value (page label echo, LLM-derived nickname, country-only place)
      // is replaced when authoritative public data is available.
      try {
        const subj = (bioSearchName || subjectName || topic || '').trim();

        // Generic nickname/title quality guard. Reject obvious nicknames or
        // titles posing as a legal full name (e.g. "King Khan", "Badshah of
        // Bollywood", "The Rock") — these will be overridden by Wikidata below
        // when possible, and fall back to the cleaned subject name otherwise.
        const looksLikeNicknameTitle = (fn: string): boolean => {
          if (!fn) return false;
          const NICKNAME_RE = /^(?:king|queen|prince|princess|badshah|baadshah|the\s+\w+|sir|dame|lord|lady|sultan|emperor|maharaja|raja)\b/i;
          const TITLE_TOKENS = /\b(?:badshah|baadshah|nickname|aka|a\.k\.a\.?|alias)\b/i;
          return NICKNAME_RE.test(fn) || TITLE_TOKENS.test(fn);
        };

        // Canonical resolver: fetch the Wikipedia page for the subject, then the
        // Wikidata entity. Pull P1477 (birth name) — prefer Latin script; fall
        // back to multi-word Latin aliases. Pull P19 (place of birth) and walk
        // P131 (admin entity) + P17 (country) to assemble "City, Region, Country".
        async function resolveCanonical(name: string): Promise<{ fullName?: string; birthPlace?: string; profession?: string; spouse?: string; children?: string; parents?: string }> {
          const out: { fullName?: string; birthPlace?: string; profession?: string; spouse?: string; children?: string; parents?: string } = {};
          if (!name) return out;
          const ctrl = new AbortController();
          const overall = setTimeout(() => ctrl.abort(), 10000);
          const ua = 'Mozilla/5.0 (compatible; CineNetWorthBot/1.0)';
          const jget = async (url: string): Promise<any | null> => {
            try {
              const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': ua, 'Accept': 'application/json' } });
              if (!r.ok) return null;
              return await r.json();
            } catch { return null; }
          };
          try {
            // 1) Find Wikipedia page title via search
            const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(name)}&srlimit=1&format=json&origin=*`;
            const sJson = await jget(searchUrl);
            const title: string | undefined = sJson?.query?.search?.[0]?.title;
            if (!title) return out;

            // 2) Get wikibase QID
            const propsUrl = `https://en.wikipedia.org/w/api.php?action=query&prop=pageprops&titles=${encodeURIComponent(title)}&format=json&origin=*`;
            const pJson = await jget(propsUrl);
            const pages = pJson?.query?.pages || {};
            const qid: string | undefined = Object.values(pages).map((p: any) => p?.pageprops?.wikibase_item).find(Boolean) as string | undefined;
            if (!qid) return out;

            // 3) Fetch entity for claims + labels + aliases
            const eUrl = `https://www.wikidata.org/wiki/Special:EntityData/${qid}.json`;
            const eJson = await jget(eUrl);
            const entity = eJson?.entities?.[qid];
            if (!entity) return out;
            const claims = entity.claims || {};
            const enLabel: string = entity?.labels?.en?.value || title;
            const aliasesEn: string[] = (entity?.aliases?.en || [])
              .map((a: any) => (a?.value || '').trim())
              .filter(Boolean);

            // 3a) Full name — P1477 (birth name) preferred when Latin
            const p1477First = claims?.P1477?.[0]?.mainsnak?.datavalue?.value;
            const p1477Text: string = (typeof p1477First === 'string')
              ? p1477First
              : (p1477First?.text || '');
            if (p1477Text && !containsNonLatin(p1477Text)) {
              out.fullName = p1477Text.trim();
            } else {
              // Try a multi-word Latin alias that adds tokens vs page label
              const labelLc = enLabel.toLowerCase();
              const labelTokens = new Set(labelLc.split(/\s+/));
              const cand = aliasesEn.find((a) => {
                if (containsNonLatin(a)) return false;
                const tokens = a.split(/\s+/);
                if (tokens.length < 2) return false;
                if (a.toLowerCase() === labelLc) return false;
                return tokens.some(t => !labelTokens.has(t.toLowerCase()));
              });
              if (cand) out.fullName = cand;
            }

            // 3b) Birth place — P19 → enrich with P131 (admin) + P17 (country)
            const cityQid: string | undefined = claims?.P19?.[0]?.mainsnak?.datavalue?.value?.id;
            // Collect QIDs for occupation, spouse, children, parents — resolve labels in one batch.
            const claimIds = (p: string, max = 8): string[] => {
              const arr = claims?.[p];
              if (!Array.isArray(arr)) return [];
              const ids: string[] = [];
              for (const c of arr) {
                const id = c?.mainsnak?.datavalue?.value?.id;
                if (id && !ids.includes(id)) ids.push(id);
                if (ids.length >= max) break;
              }
              return ids;
            };
            const occIds = claimIds('P106', 6);
            const spouseClaimsArr = (claims?.P26 || []).slice(0, 5);
            const spouseEntries: Array<{ id: string; start?: string; end?: string }> = [];
            for (const c of spouseClaimsArr) {
              const id = c?.mainsnak?.datavalue?.value?.id;
              if (!id) continue;
              const startTime: string | undefined = c?.qualifiers?.P580?.[0]?.datavalue?.value?.time;
              const endTime:   string | undefined = c?.qualifiers?.P582?.[0]?.datavalue?.value?.time;
              spouseEntries.push({
                id,
                start: startTime?.match(/^[+\-]?(\d{4})/)?.[1],
                end:   endTime?.match(/^[+\-]?(\d{4})/)?.[1],
              });
            }
            const childIds = claimIds('P40', 8);
            const parentIds = [...claimIds('P22', 2), ...claimIds('P25', 2)];

            // Resolve all auxiliary labels in one batched call (plus the birth-city enrichment below).
            const allAuxIds = Array.from(new Set([
              ...occIds,
              ...spouseEntries.map(s => s.id),
              ...childIds,
              ...parentIds,
            ].filter(Boolean) as string[]));
            const auxLabels: Record<string, string> = {};
            if (allAuxIds.length > 0) {
              // wbgetentities accepts up to 50 ids per call; we are well under that.
              const lUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${allAuxIds.join('|')}&props=labels&languages=en&format=json&origin=*`;
              const lJson = await jget(lUrl);
              const ents = lJson?.entities || {};
              for (const id of allAuxIds) {
                const v = ents?.[id]?.labels?.en?.value;
                if (v && typeof v === 'string') auxLabels[id] = v;
              }
            }
            const labelOf = (id?: string): string | null => (id ? (auxLabels[id] || null) : null);

            // 3c) Profession — keep Wikidata claim order (Wikidata generally
            // lists the primary/defining occupation first; for footballers /
            // actors / musicians this is the role they're known for). Normalize
            // verbose labels ("association football player" → "footballer") so
            // the At-a-Glance row reads naturally.
            if (occIds.length > 0) {
              const profMap: Record<string, string> = {
                'association football player': 'footballer',
                'association football manager': 'football manager',
                'basketball player': 'basketball player',
                'american football player': 'american football player',
                'baseball player': 'baseball player',
                'tennis player': 'tennis player',
                'film actor': 'actor',
                'television actor': 'actor',
                'stage actor': 'actor',
                'voice actor': 'voice actor',
                'film director': 'director',
                'singer-songwriter': 'singer-songwriter',
                'businessperson': 'businessperson',
              };
              const profLabels = occIds.map(labelOf).filter(Boolean) as string[];
              const normalized = profLabels
                .map(p => profMap[p.toLowerCase()] || p.toLowerCase())
                // Dedupe while preserving order
                .filter((p, i, a) => a.indexOf(p) === i)
                .slice(0, 3);
              if (normalized.length > 0) out.profession = normalized.join(', ');
            }

            // 3d) Spouse — render "Name (m. YYYY–YYYY)" / "Name (m. YYYY–present)" / "Name".
            if (spouseEntries.length > 0) {
              const parts: string[] = [];
              for (const s of spouseEntries) {
                const nm = labelOf(s.id);
                if (!nm) continue;
                if (s.start && s.end)      parts.push(`${nm} (m. ${s.start}–${s.end})`);
                else if (s.start)          parts.push(`${nm} (m. ${s.start}–present)`);
                else                       parts.push(nm);
              }
              if (parts.length > 0) out.spouse = parts.join(', ');
            }

            // 3e) Children — render "N - Name1 (Son) & Name2 (Daughter) & ..." using P21 per child.
            if (childIds.length > 0) {
              const genderByQid: Record<string, ChildGender> = {};
              try {
                const gUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${childIds.join('|')}&props=claims&format=json&origin=*`;
                const gJson = await jget(gUrl);
                for (const cid of childIds) {
                  const gid = gJson?.entities?.[cid]?.claims?.P21?.[0]?.mainsnak?.datavalue?.value?.id;
                  if (gid === 'Q6581097') genderByQid[cid] = 'Son';
                  else if (gid === 'Q6581072') genderByQid[cid] = 'Daughter';
                  else genderByQid[cid] = 'Child';
                }
              } catch (_) { /* ignore — default to Child */ }
              const entries = childIds
                .map(cid => ({ name: labelOf(cid) || '', gender: (genderByQid[cid] || 'Child') as ChildGender }))
                .filter(e => e.name);
              const formatted = formatChildrenDisplay(entries);
              if (formatted) out.children = formatted;
            }


            // 3f) Parents — father, mother (omit blanks).
            if (parentIds.length > 0) {
              const names = (parentIds.map(labelOf).filter(Boolean) as string[]);
              if (names.length > 0) out.parents = names.join(', ');
            }

            // 3g) Birth place — P19 → enrich with P131 (admin) + P17 (country)
            if (cityQid) {
              const cityEntityUrl = `https://www.wikidata.org/wiki/Special:EntityData/${cityQid}.json`;
              const cJson = await jget(cityEntityUrl);
              const cityEntity = cJson?.entities?.[cityQid];
              const cityLabel: string = cityEntity?.labels?.en?.value || '';
              const cityClaims = cityEntity?.claims || {};
              const adminId: string | undefined = cityClaims?.P131?.[0]?.mainsnak?.datavalue?.value?.id;
              const countryId: string | undefined = cityClaims?.P17?.[0]?.mainsnak?.datavalue?.value?.id;
              const idsToResolve = [adminId, countryId].filter(Boolean) as string[];
              let adminLabel = '';
              let countryLabel = '';
              if (idsToResolve.length > 0) {
                const lUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${idsToResolve.join('|')}&props=labels&languages=en&format=json&origin=*`;
                const lJson = await jget(lUrl);
                adminLabel = adminId ? (lJson?.entities?.[adminId]?.labels?.en?.value || '') : '';
                countryLabel = countryId ? (lJson?.entities?.[countryId]?.labels?.en?.value || '') : '';
                if (/^United States of America$/i.test(countryLabel)) countryLabel = 'USA';
                if (/^United Kingdom$/i.test(countryLabel)) countryLabel = 'UK';
              }
              const parts = [cityLabel, adminLabel, countryLabel]
                .map(s => (s || '').trim())
                .filter(Boolean);
              const seen = new Set<string>();
              const finalParts = parts.filter(p => {
                const k = p.toLowerCase();
                if (seen.has(k)) return false;
                seen.add(k);
                return true;
              });
              if (finalParts.length > 0) out.birthPlace = finalParts.join(', ');
            }
          } catch (e) {
            console.log('Canonical resolver fetch error:', e instanceof Error ? e.message : e);
          } finally {
            clearTimeout(overall);
          }
          return out;
        }

        const canonical = await resolveCanonical(subj);
        console.log(`Canonical resolver for "${subj}":`, JSON.stringify(canonical));

        // Apply canonical fullName when it is stronger than the current value.
        // Stronger = current is missing/Unknown OR equals the page-label/topic
        // OR matches the nickname/title pattern OR is non-Latin.
        const currentFn = (bioData.fullName || '').trim();
        if (canonical.fullName) {
          const cur = currentFn;
          const replace =
            !cur ||
            /^unknown$/i.test(cur) ||
            looksLikeNicknameTitle(cur) ||
            containsNonLatin(cur) ||
            cur.toLowerCase() === subj.toLowerCase() ||
            cur.toLowerCase() === (bioSearchName || '').toLowerCase() ||
            // canonical has strictly more tokens (e.g. "Chan Kong-sang" vs "Jackie Chan")
            // AND at least one new token not in the current value.
            (() => {
              const cTokens = new Set(cur.toLowerCase().split(/\s+/).filter(Boolean));
              const kTokens = canonical.fullName!.toLowerCase().split(/\s+/).filter(Boolean);
              const newTokens = kTokens.filter(t => !cTokens.has(t));
              return kTokens.length > cTokens.size && newTokens.length > 0;
            })();
          if (replace) {
            console.log(`Bio resolver: fullName "${cur}" → "${canonical.fullName}" (via Wikidata P1477/alias)`);
            bioData.fullName = canonical.fullName;
          }
        }

        // Apply nickname/title guard AFTER canonical — falls back to subject
        // name only if no canonical and current is still nickname/title.
        {
          const fn = (bioData.fullName || '').trim();
          if (fn && !/^unknown$/i.test(fn) && looksLikeNicknameTitle(fn)) {
            const fallback = subj || fn;
            console.log(`Bio resolver: rejected nickname/title fullName="${fn}" → "${fallback}" (no canonical available)`);
            bioData.fullName = fallback;
          }
        }

        // Apply canonical birthPlace when it is strictly more specific.
        // Specificity = comma count (City, Region, Country > City, Country > Country).
        const currentBp = (bioData.birthPlace || '').trim();
        if (canonical.birthPlace) {
          const curCommas = (currentBp.match(/,/g) || []).length;
          const newCommas = (canonical.birthPlace.match(/,/g) || []).length;
          const replace =
            !currentBp ||
            /^unknown$/i.test(currentBp) ||
            newCommas > curCommas ||
            // Same comma count but current is purely a country/region while new
            // contains the current as a suffix (e.g. "Hong Kong" → "Victoria Peak, Hong Kong").
            (canonical.birthPlace.toLowerCase().includes(currentBp.toLowerCase()) &&
             canonical.birthPlace.length > currentBp.length);
          if (replace) {
            console.log(`Bio resolver: birthPlace "${currentBp}" → "${canonical.birthPlace}" (via Wikidata P19+P131+P17)`);
            bioData.birthPlace = canonical.birthPlace;
          }
        }

        // Apply canonical profession, spouse, children, parents when the current
        // value is missing/Unknown or clearly weaker than the authoritative
        // Wikidata claim. This is the safety net that fixes cases like
        // "Profession: Author" for David Beckham — Wikidata occupation =
        // "association football player" must win over a regex match in body text.
        {
          const isWeak = (v?: string): boolean => {
            const s = (v || '').trim();
            if (!s) return true;
            if (/^unknown$/i.test(s)) return true;
            if (/^not\s+publicly\s+disclosed$/i.test(s)) return true;
            return false;
          };

          // Profession: replace when current is weak, OR when current is a single
          // generic word (author, writer, model, producer, businessman) but
          // Wikidata indicates a more domain-defining occupation. Otherwise keep
          // the existing value.
          if (canonical.profession) {
            const curProf = (bioData.profession || '').trim();
            const GENERIC_PROFS = /^(author|writer|model|producer|businessman|businessperson|entrepreneur|celebrity|personality|public figure|blogger|influencer|socialite)$/i;
            const curIsGeneric = curProf && GENERIC_PROFS.test(curProf);
            const canonicalDefining = /(footballer|basketball player|baseball player|tennis player|athlete|actor|actress|musician|singer|rapper|songwriter|director|politician|martial artist|comedian|chef|journalist|scientist|physicist|astronaut)/i.test(canonical.profession);
            if (isWeak(curProf) || (curIsGeneric && canonicalDefining)) {
              console.log(`Bio resolver: profession "${curProf || '(empty)'}" → "${canonical.profession}" (via Wikidata P106)`);
              bioData.profession = canonical.profession;
            }
          }

          // Spouse: the authoritative P26 record wins when it is more complete.
          // A plain AI/cache list is not stronger merely because it is non-empty:
          // it may omit former spouses and all marriage dates (Tom Cruise was
          // repeatedly reduced to "Mimi Rogers, Nicole Kidman").
          if (canonical.spouse) {
            const curSpouse = (bioData.spouse || '').trim();
            const spouseNames = (v: string): string[] => v
              .replace(/\([^)]*\)/g, '')
              .split(/\s*,\s*|\s+and\s+|\s*&\s*/i)
              .map(s => s.trim().toLowerCase())
              .filter(Boolean);
            const currentNames = spouseNames(curSpouse);
            const canonicalNames = spouseNames(canonical.spouse);
            const currentDated = (curSpouse.match(/\(m\.\s*\d{4}/gi) || []).length;
            const canonicalDated = (canonical.spouse.match(/\(m\.\s*\d{4}/gi) || []).length;
            const canonicalAddsSpouse = canonicalNames.some(n => !currentNames.includes(n));
            const canonicalIsRicher = canonicalNames.length > currentNames.length
              || canonicalDated > currentDated
              || canonicalAddsSpouse;
            if (isWeak(curSpouse) || canonicalIsRicher) {
              console.log(`Bio resolver: spouse "${curSpouse || '(empty)'}" → "${canonical.spouse}" (via Wikidata P26)`);
              bioData.spouse = canonical.spouse;
              bioCascadeSources.spouse = 'wikidata-canonical';
              const fields = (bioCascadeDiag as any)?.fields;
              if (fields && typeof fields === 'object') {
                fields.spouse = { value: canonical.spouse, source: 'wikidata-canonical' };
              }
            }
          }

          // Children: replace when current is weak OR a bare integer with no
          // names (Wikidata version includes names which is strictly better).
          if (canonical.children) {
            const curChildren = (bioData.children || '').trim();
            const curIsBareInt = /^\d+$/.test(curChildren);
            if (isWeak(curChildren) || curIsBareInt) {
              console.log(`Bio resolver: children "${curChildren || '(empty)'}" → "${canonical.children}" (via Wikidata P40)`);
              bioData.children = canonical.children;
            }
          }

          // Parents: replace when current is weak. Wikidata P22/P25 is the
          // authoritative source — if it's empty in Wikidata (no claim), we
          // leave the current value alone (which may legitimately be Unknown).
          if (canonical.parents) {
            const curParents = (bioData.parents || '').trim();
            if (isWeak(curParents)) {
              console.log(`Bio resolver: parents "${curParents || '(empty)'}" → "${canonical.parents}" (via Wikidata P22/P25)`);
              bioData.parents = canonical.parents;
            }
          }
        }

        // The cascade cache is written before the final canonical resolver runs.
        // Persist authoritative final family values again so a stale AI/cache value
        // cannot be restored on the next generation.
        await saveBioFacts(bioSearchName, bioData as Record<string, string>, bioCascadeSources);


        // Body-derived specificity repair: kept as a safety net for cases where
        // Wikidata returned only a country and the article body mentions a
        // specific city. Idempotent with the canonical resolver above.
        const bp = (bioData.birthPlace || '').trim();
        if (bp && !/^unknown$/i.test(bp)) {
          try {
            const bodyText = `${introSectionContent || ''}\n${articleContent || ''}\n${section2Content || ''}`
              .replace(/<[^>]+>/g, ' ')
              .replace(/&nbsp;/gi, ' ')
              .replace(/\s+/g, ' ');
            const bpEsc = bp.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const re = new RegExp(`\\bborn\\b[^.]{0,80}?\\bin\\s+([A-Z][A-Za-z'’\\-]+(?:\\s+[A-Z][A-Za-z'’\\-]+){0,3}),\\s+(?:[A-Z][A-Za-z'’\\-]+(?:\\s+[A-Z][A-Za-z'’\\-]+){0,2},\\s+)?${bpEsc}\\b`, 'i');
            const m = bodyText.match(re);
            if (m && m[1]) {
              const city = m[1].trim();
              const bad = ['The', 'A', 'An', 'And', 'But', 'His', 'Her', 'Their', 'Born', 'Son', 'Daughter'];
              if (city.length >= 3 && !bad.includes(city) && !bp.toLowerCase().startsWith(city.toLowerCase())) {
                const enriched = `${city}, ${bp}`;
                console.log(`Bio resolver (body): birthPlace specificity "${bp}" → "${enriched}"`);
                bioData.birthPlace = enriched;
              }
            }
          } catch (e) {
            console.log('Bio resolver body specificity repair error:', e instanceof Error ? e.message : e);
          }
        }
      } catch (e) {
        console.log('Bio canonical resolver error:', e instanceof Error ? e.message : e);
      }




      // ---- Glance row formatters ----
      // Net Worth: append "(Estimated)" unless already present.
      const formatNetWorth = (v: string): string => {
        if (!v || /^unknown$/i.test(v)) return 'Not publicly disclosed';

        if (/estimated/i.test(v)) return v;
        return `${v} (Estimated)`;
      };

      // DOB: append "(age N years)" computed from the current UTC date when birthDate
      // parses to a real "Month D, YYYY". Year-only or unparseable values pass through.
      const formatDobWithAge = (bd: string): string => {
        if (!bd || /^unknown$/i.test(bd)) return 'Unknown';
        const m = bd.match(/^([A-Z][a-z]+)\s+(\d{1,2}),\s*(\d{4})$/);
        if (!m) return bd;
        const months: Record<string, number> = { January:0,February:1,March:2,April:3,May:4,June:5,July:6,August:7,September:8,October:9,November:10,December:11 };
        const mo = months[m[1]]; if (mo === undefined) return bd;
        const day = parseInt(m[2], 10);
        const year = parseInt(m[3], 10);
        const now = new Date();
        let age = now.getUTCFullYear() - year;
        const hadBday = (now.getUTCMonth() > mo) || (now.getUTCMonth() === mo && now.getUTCDate() >= day);
        if (!hadBday) age -= 1;
        if (age < 0 || age > 130) return bd;
        return `${bd} (age ${age} years)`;
      };

      // Spouse: if Wikidata/Wiki infobox already produced "Name (m. YYYY–YYYY)" format
      // (our enrichers do), preserve it exactly. titleCaseGlance would lower-case
      // "m." and "present" — keep as-is when marriage spans are present.
      // Dated marriage records are what the reader expects ("Mimi Rogers (m. 1990–1990)").
      // If we only have bare names, top the years up from the free Wikipedia infobox.
      if (bioData.spouse && !/\(m\.\s*\d{4}/i.test(bioData.spouse) && !/\(Never Married\)/i.test(bioData.spouse) && !/^unknown$/i.test(bioData.spouse.trim())) {
        try {
          bioData.spouse = await backfillSpouseYears(bioData.fullName || glanceName || subjectName || topic, bioData.spouse);
        } catch { /* free source — a miss keeps the bare names */ }
      }

      const formatSpouseDisplay = (v: string): string => {
        if (!v || /^unknown$/i.test(v)) return 'Unknown';
        if (/\(m\.\s*\d{4}/i.test(v)) return v;            // already formatted with marriage years
        // New canonical "(Never Married)" suffix — preserve untouched (already formatted).
        if (/\(Never Married\)\s*$/i.test(v)) return v;
        // Legacy "(Long-Term Relationship, Never Married)" form — upgrade to the
        // new per-name format with a single trailing "(Never Married)" tag.
        const legacyMatch = v.match(/^(.*?)\s*\((?:Long[- ]?Term Relation(?:ship)?[^)]*)\)\s*$/i);
        if (legacyMatch) {
          const names = legacyMatch[1]
            .split(/\s*,\s*|\s+and\s+|\s*&\s*/i)
            .map(s => s.trim())
            .filter(Boolean);
          const formatted = formatPartnersDisplay(names.map(n => ({ name: n })));
          if (formatted) return formatted;
        }
        return titleCaseGlance(v);
      };


      // Full Name: only fall back to the cleaned topic name if Wikipedia/Wikidata
      // (P1477 birth name) AND Searlo all failed. Also enforce Latin script —
      // if every upstream source only produced a non-Latin name (e.g. CJK),
      // render the topic-derived English name instead of foreign characters.
      if (batchMode === 'assemble' && batchPrepared.bioFinal) {
        Object.assign(bioData, batchPrepared.bioFinal);
        console.log('Batch assemble: restored cached bio facts');
      }
      const fullNameVal = (() => {
        const fn = (bioData.fullName || '').trim();
        if (fn && !/^unknown$/i.test(fn) && !containsNonLatin(fn)) return titleCaseGlance(fn);
        if (fn && containsNonLatin(fn)) {
          console.log(`Full Name render: dropped non-Latin "${fn}", using topic-derived "${glanceName}"`);
        }
        return titleCaseGlance(glanceName); // last-resort fallback
      })();

      // ===== Batch mode boundary =====
      // Everything above is the paid research work; everything below is pure
      // assembly of the HTML. In 'prepare' we stop here and hand the captured
      // context + writer prompts back to the caller; in 'assemble' we restore
      // the bio facts exactly as they were resolved during 'prepare'.
      if (batchMode === 'prepare') {
        batchPrepared.bioFinal = { ...bioData };
        batchPrepared.searloCalls = searloApiCalls;
        console.log(`Batch prepare complete: ${batchPrompts.length} writer prompt(s), ${searloApiCalls} Searlo credit(s)`);
        return new Response(
          JSON.stringify({
            success: true,
            mode: 'prepare',
            prepared: batchPrepared,
            prompts: batchPrompts,
            usage: tokenUsage,
            searloCalls: searloApiCalls,
          }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      // Fictional characters get a fact box of genuinely useful, sourceable rows.
      // Rows we cannot source are dropped entirely (no "Unknown" filler), and we
      // never show the character's own money, family, height or birth date.
      const fictionalRows: { label: string; value: string }[] = subjectClass.isFictional
        ? [
            { label: 'Full Name',           value: fullNameVal },
            { label: 'Appears In',          value: subjectClass.franchise || '' },
            { label: 'First Appearance',    value: subjectClass.firstAppearance || '' },
            { label: 'Occupation in Story', value: titleCaseGlance(subjectClass.occupationInStory || '') },
            { label: 'Played By',           value: subjectClass.portrayedBy || '' },
            { label: "Actor's Net Worth",   value: subjectClass.actorNetWorth || '' },
          ].filter(r => {
            const v = (r.value || '').trim();
            return !!v && !/^unknown$/i.test(v) && !/\[object\s+object\]/i.test(v);
          })
        : [];

      const glanceRowsRaw: { label: string; value: string }[] = subjectClass.isFictional ? fictionalRows : [
        { label: 'Net Worth',     value: formatNetWorth(headingFigure || 'Unknown') },
        { label: 'Full Name',     value: fullNameVal },
        { label: 'Date of Birth', value: formatDobWithAge(bioData.birthDate || 'Unknown') },
        { label: 'Birth Place',   value: titleCaseGlance(bioData.birthPlace || 'Unknown') },
        { label: 'Nationality',   value: titleCaseGlance(bioData.nationality || 'Unknown') },
        { label: 'Height',        value: bioData.height || 'Unknown' },
        { label: 'Profession',    value: titleCaseGlance(bioData.profession || 'Unknown') },
        { label: 'Spouse',        value: formatSpouseDisplay(bioData.spouse || 'Unknown') },
        { label: 'Children',      value: (() => {
          const raw = (bioData.children || '').trim();
          if (!raw || /^unknown$/i.test(raw)) return 'Unknown';
          if (isFormattedChildrenString(raw)) return raw;
          const coerced = coerceChildrenStringToDisplay(raw);
          return coerced || 'Unknown';
        })() },
        { label: 'Parents',       value: (() => {
          const raw = (bioData.parents || '').trim();
          if (!raw || /^unknown$/i.test(raw)) return 'Unknown';
          if (isFormattedParentsString(raw)) return raw;
          const coerced = coerceParentsStringToDisplay(raw);
          return coerced || 'Unknown';
        })() },

        { label: 'Gender',        value: titleCaseGlance(bioData.gender || 'Unknown') },
      ];

      // Final guarantee pass: never show a blank/Unknown cell. Replace remaining
      // "Unknown" values with a neutral "Not publicly disclosed". Net Worth keeps
      // the existing $500k – $1 Million unknown-person fallback rule upstream.
      const glanceRows = glanceRowsRaw.map(r => {
        if (r.label === 'Net Worth') return r;
        const v = (r.value || '').trim();
        if (!v || /^unknown$/i.test(v) || /\[object\s+object\]/i.test(v)) {
          return { label: r.label, value: 'Not publicly disclosed' };
        }
        return r;
      });

      console.log(`Glance final: ${glanceRows.map(r => `${r.label}="${r.value}"`).join(' | ')}`);

      const glanceRowsHtml = glanceRows.map((row, i) => {
        const bgColor = i % 2 === 0 ? `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.05)` : 'transparent';
        const safeValue = row.value;
        return `<tr style="background: ${bgColor};"><td style="padding: 10px 14px; color: #4a5568; white-space: nowrap; width: 140px; border-bottom: 1px solid rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.1);"><strong>${row.label}</strong></td><td style="padding: 10px 14px; color: #1a202c; border-bottom: 1px solid rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.1);">${safeValue}</td></tr>`;
      }).join('');
      
      glanceHtml = `<h2 style="background: ${articleThemeColor}; color: #fff; margin: 0; padding: 12px 16px; border: 1px solid rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.25); border-bottom: none; border-radius: 12px 12px 0 0;">${titleCaseGlance(glanceName)} At A Glance</h2>` +
        `<div style="border: 1px solid rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.25); border-top: none; border-radius: 0 0 12px 12px; overflow: hidden; margin: 0 0 30px 0;">` +
        `<table style="width: 100%; border-collapse: collapse;">${glanceRowsHtml}</table>` +
        `</div>`;
      fullContent += glanceHtml + `\n\n`;

      // ========== "Profiles" social media section ==========
      const socials: Array<{ key: 'instagram'|'facebook'|'twitter'|'youtube'|'tiktok'; label: string; url: string; bg: string; svg: string }> = [
        {
          key: 'instagram', label: 'Instagram', url: bioData.instagram || 'Unknown',
          bg: 'background: radial-gradient(circle at 30% 110%, #fdf497 0%, #fdf497 5%, #fd5949 45%, #d6249f 60%, #285AEB 90%);',
          svg: '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="2" width="20" height="20" rx="5" ry="5"></rect><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"></path><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"></line></svg>'
        },
        {
          key: 'facebook', label: 'Facebook', url: bioData.facebook || 'Unknown',
          bg: 'background: #1877F2;',
          svg: '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="#fff"><path d="M22 12c0-5.52-4.48-10-10-10S2 6.48 2 12c0 4.84 3.44 8.87 8 9.8V15H8v-3h2V9.5C10 7.57 11.57 6 13.5 6H16v3h-2c-.55 0-1 .45-1 1v2h3v3h-3v6.95c5.05-.5 9-4.76 9-9.95z"></path></svg>'
        },
        {
          key: 'twitter', label: 'X', url: bioData.twitter || 'Unknown',
          bg: 'background: #000;',
          svg: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="#fff"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"></path></svg>'
        },
        {
          key: 'youtube', label: 'YouTube', url: bioData.youtube || 'Unknown',
          bg: 'background: #FF0000;',
          svg: '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="#fff"><path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"></path></svg>'
        },
        {
          key: 'tiktok', label: 'TikTok', url: bioData.tiktok || 'Unknown',
          bg: 'background: #000;',
          svg: '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="#fff"><path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5.8 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1.84-.1z"></path></svg>'
        },
      ];
      const visibleSocials = socials.filter(s => s.url && s.url !== 'Unknown' && /^https?:\/\//i.test(s.url));
      console.log(`Profiles section: visibleSocials count = ${visibleSocials.length}`, visibleSocials.map(s => `${s.key}=${s.url}`).join(' | '));
      const siteTile = profilesWebsite && /^https?:\/\//i.test(profilesWebsite)
        ? `<a href="${profilesWebsite}" target="_blank" rel="noopener nofollow" style="display: inline-flex; flex-direction: column; align-items: center; gap: 6px; text-decoration: none; color: #4a5568;">` +
            `<span style="display: inline-flex; align-items: center; justify-content: center; width: 48px; height: 48px; border-radius: 50%; background: ${articleThemeColor};">` +
              `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="2" y1="12" x2="22" y2="12"></line><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path></svg>` +
            `</span>` +
            `<span style="color: #4a5568;">Official Site</span>` +
          `</a>`
        : '';

      // Lesser-known people often have no (or only one) social account. Fall back to
      // the free reference links we already have: IMDb and Wikipedia.
      let refTiles = '';
      if (visibleSocials.length < 2 && !subjectClass.isFictional) {
        const refName = (bioSearchName || topic || '').trim();
        const refNames = [...new Set([
          ...(subjectClass.aliases || []),
          subjectClass.wikiTitle || '',
          refName,
        ].map(v => v.trim()).filter(Boolean))];
        const imdbUrl = await imdbNameUrlForNames(refNames).catch(() => '');
        const wikiUrl = subjectClass.wikiTitle
          ? `https://en.wikipedia.org/wiki/${encodeURIComponent(subjectClass.wikiTitle.replace(/\s+/g, '_'))}`
          : '';
        const tile = (url: string, label: string, bg: string, svg: string) =>
          `<a href="${url}" target="_blank" rel="noopener nofollow" style="display: inline-flex; flex-direction: column; align-items: center; gap: 6px; text-decoration: none; color: #4a5568;">` +
            `<span style="display: inline-flex; align-items: center; justify-content: center; width: 48px; height: 48px; border-radius: 50%; ${bg}">${svg}</span>` +
            `<span style="color: #4a5568;">${label}</span>` +
          `</a>`;
        if (imdbUrl) {
          refTiles += tile(imdbUrl, 'IMDb', 'background: #F5C518;',
            `<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24" fill="#000"><path d="M1.5 8.5h2.2v7H1.5v-7zm3.4 0h3l.6 4 .6-4h3v7H10v-4.4l-.7 4.4H7.9l-.7-4.4V15.5H4.9v-7zm7.9 0h2.6c1.6 0 2.4.7 2.4 2.3v2.4c0 1.6-.8 2.3-2.4 2.3h-2.6v-7zm2.2 1.4v4.2h.3c.4 0 .6-.2.6-.7v-2.8c0-.5-.2-.7-.6-.7h-.3zm4.1-1.4h2.1v2.4c.3-.3.7-.4 1.1-.4 1 0 1.6.6 1.6 1.7v1.9c0 1.2-.6 1.8-1.6 1.8-.5 0-.9-.2-1.2-.5v.4h-2v-7.3zm2.1 3.5v2c0 .3.1.4.3.4s.3-.1.3-.4v-2c0-.3-.1-.4-.3-.4s-.3.1-.3.4z"></path></svg>`);
        }
        if (wikiUrl) {
          refTiles += tile(wikiUrl, 'Wikipedia', 'background: #202122;',
            `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="#fff"><path d="M23.2 5.6v.5c-.6.1-1 .3-1.3.7-.3.4-.7 1.1-1.1 2.1l-4.6 10.7h-.6L11.7 11l-3.9 8.6h-.6L2.4 8.5C2 7.6 1.7 7 1.4 6.7c-.3-.3-.7-.5-1.2-.6V5.6h5.3v.5c-.6 0-1 .1-1.2.3-.2.2-.3.4-.3.6 0 .3.2.9.6 1.8L8.1 17l2.4-5.5-.9-2c-.4-.8-.7-1.4-.9-1.7-.2-.3-.4-.5-.6-.7-.2-.1-.5-.2-.9-.2V5.6h5v.5c-.6 0-1 .1-1.2.2-.2.1-.3.3-.3.6s.2.9.7 1.9l.6 1.3.9-2c.3-.7.5-1.2.5-1.5 0-.2-.1-.4-.3-.5-.2-.1-.5-.2-1-.2V5.6h4.1v.5c-.9.1-1.6.8-2.2 2l-1.5 3.3 2.8 6 3.9-9.1c.2-.5.3-.9.3-1.2 0-.2-.1-.4-.2-.6-.2-.2-.4-.3-.6-.4h-.5V5.6h4.1z"></path></svg>`);
        }
        console.log(`Profiles refs: imdb=${imdbUrl || '—'} wikipedia=${wikiUrl || '—'} (socials=${visibleSocials.length})`);
      }

      if (visibleSocials.length > 0 || siteTile || refTiles) {
        const socialsHtml = visibleSocials.map(s => (
          `<a href="${s.url}" target="_blank" rel="noopener nofollow" style="display: inline-flex; flex-direction: column; align-items: center; gap: 6px; text-decoration: none; color: #4a5568;">` +
            `<span style="display: inline-flex; align-items: center; justify-content: center; width: 48px; height: 48px; border-radius: 50%; ${s.bg}">${s.svg}</span>` +
            `<span style="color: #4a5568;">${s.label}</span>` +
          `</a>`
        )).join('') + siteTile + refTiles;

        const ownerNoteHtml = profilesOwnerNote
          ? `<p style="margin: 14px 16px 0 16px; color: #4a5568; font-style: italic;">${profilesOwnerNote}</p>`
          : '';
        profilesHtml = `<div style="border: 1px solid rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.25); border-radius: 12px; overflow: hidden; margin: 0 0 30px 0;">` +
          `<h2 style="background: ${articleThemeColor}; color: #fff; margin: 0; padding: 12px 16px;">Profiles</h2>` +
          ownerNoteHtml +
          `<div style="display: flex; flex-wrap: wrap; gap: 16px; padding: 18px 16px; justify-content: flex-start; align-items: flex-start;">${socialsHtml}</div>` +
          `</div>`;
        fullContent += profilesHtml + `\n\n`;
      }

      
      fullContent += articleContent;
      if (youtubeContent) {
        fullContent += '\n\n' + youtubeContent;
      }
      if (section2Content) {
        // Extract celebrity/person name from topic by removing common suffixes
        const celebrityName = topic
          .replace(/\b(net\s*worth|biography|bio|age|height|weight|wiki|salary|income|career|lifestyle)\b/gi, '')
          .replace(/\s+/g, ' ')
          .trim();
        const faqName = celebrityName || topic;
        faqHeadingHtml = `<h2 style="color: #1a202c; margin: 40px 0 20px 0;">Frequently Asked Questions About ${faqName}</h2>`;
        fullContent += `\n\n${faqHeadingHtml}\n\n` + section2Content;
      }
      
      // NOTE: Featured image is injected by the publisher (bulk-generate / publish-post)
      // from `featuredImageUrl` returned below. We intentionally do NOT prepend an <img>
      // here, to avoid duplicate images on the live WP page.

      // ===== Gutenberg block emission (article / net-worth template only) =====
      // Re-emit the same sections as separate WordPress blocks so auto-ad plugins
      // and other block-level tools can target individual paragraphs. The visual
      // output is identical — every inline style/colour/padding is preserved.
      let content: string;
      if (currentTemplateType === 'article') {
        const wpHeadingArt = (level: number, htmlInside: string, styleAttr = '') =>
          `<!-- wp:heading {"level":${level}} -->\n<h${level} class="wp-block-heading"${styleAttr ? ` style="${styleAttr}"` : ''}>${htmlInside}</h${level}>\n<!-- /wp:heading -->`;
        const wpParagraphArt = (htmlInside: string, styleAttr = '') =>
          `<!-- wp:paragraph -->\n<p${styleAttr ? ` style="${styleAttr}"` : ''}>${htmlInside}</p>\n<!-- /wp:paragraph -->`;
        const wpHtmlArt = (raw: string) => `<!-- wp:html -->\n${raw}\n<!-- /wp:html -->`;

        // Split a flat HTML string into proper Gutenberg blocks. Top-level <h2>/<h3>
        // become wp:heading, <p> become wp:paragraph, <ul>/<ol> and unknown chunks
        // (tables, divs, embeds) become wp:html. `defaultColor` injects an inline
        // `color:` on headings/paragraphs that don't already specify one, so body
        // text inherits the same `#2d3748` tone the old outer wrapper provided.
        // `paragraphExtraStyle` is appended to every emitted <p> (e.g. margin rules),
        // without duplicating rules already present in the source style attribute.
        const splitToBlocks = (html: string, defaultColor?: string, paragraphExtraStyle?: string): string => {
          if (!html || !html.trim()) return '';
          const re = /<(h[2-3])([^>]*)>([\s\S]*?)<\/\1>|<p([^>]*)>([\s\S]*?)<\/p>|<(ul|ol)([^>]*)>([\s\S]*?)<\/\6>/gi;
          const blocks: string[] = [];
          let lastIndex = 0;
          let m: RegExpExecArray | null;
          const withColor = (style: string) => {
            if (!defaultColor) return style;
            if (/color\s*:/i.test(style)) return style;
            const trimmed = style.replace(/;?\s*$/, '');
            return trimmed ? `${trimmed};color:${defaultColor}` : `color:${defaultColor}`;
          };
          const withExtras = (style: string) => {
            if (!paragraphExtraStyle) return style;
            let out = style.replace(/;?\s*$/, '');
            for (const rule of paragraphExtraStyle.split(';').map(r => r.trim()).filter(Boolean)) {
              const prop = rule.split(':')[0]?.trim();
              if (!prop) continue;
              const propRe = new RegExp(`(^|;)\\s*${prop.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:`, 'i');
              if (propRe.test(out)) continue;
              out = out ? `${out};${rule}` : rule;
            }
            return out;
          };
          // Plain prose arrives from the AI without <p> tags. Emit each blank-line
          // separated run as its own wp:paragraph (so margins/1em spacing apply);
          // anything containing block markup stays verbatim in wp:html.
          const pushRaw = (text: string) => {
            for (const piece of text.split(/\n\s*\n/)) {
              const p = piece.trim();
              if (!p) continue;
              if (/<(p|div|table|tr|td|ul|ol|li|h[1-6]|iframe|figure|img|blockquote|link|style|script|svg)\b/i.test(p)) {
                blocks.push(wpHtmlArt(p));
              } else {
                blocks.push(wpParagraphArt(p.replace(/\n+/g, ' '), withExtras(withColor(''))));
              }
            }
          };
          while ((m = re.exec(html))) {
            const before = html.slice(lastIndex, m.index).trim();
            if (before) pushRaw(before);
            if (m[1]) {
              const level = parseInt(m[1].slice(1), 10);
              const attrs = m[2] || '';
              const inner = m[3];
              const sm = attrs.match(/style="([^"]*)"/i);
              blocks.push(wpHeadingArt(level, inner, withColor(sm ? sm[1] : '')));
            } else if (m[4] !== undefined) {
              const attrs = m[4] || '';
              const inner = m[5];
              const sm = attrs.match(/style="([^"]*)"/i);
              blocks.push(wpParagraphArt(inner, withExtras(withColor(sm ? sm[1] : ''))));
            } else {
              // <ul>/<ol> — keep as wp:html so any inline styles survive verbatim.
              blocks.push(wpHtmlArt(m[0]));
            }
            lastIndex = m.index + m[0].length;
          }
          const tail = html.slice(lastIndex).trim();
          if (tail) pushRaw(tail);
          return blocks.join('\n\n');

        };

        const parts: string[] = [];
        if (fontLinkHtml)      parts.push(wpHtmlArt(fontLinkHtml));
        if (netWorthBoxHtml)   parts.push(wpHtmlArt(netWorthBoxHtml));
        if (introSectionContent) {
          // Intro previously inherited #2d3748 from the outer wrapper.
          // 1em bottom margin per paragraph keeps the 3-sentence chunks visually separated.
          parts.push(splitToBlocks(introSectionContent, '#2d3748', 'margin-bottom:1em'));
        }
        if (glanceHtml)        parts.push(wpHtmlArt(glanceHtml));
        if (profilesHtml)      parts.push(wpHtmlArt(profilesHtml));
        if (articleContent)    parts.push(splitToBlocks(articleContent, '#2d3748', 'margin-bottom:1em'));
        if (youtubeContent)    parts.push(wpHtmlArt(youtubeContent));
        if (faqHeadingHtml)    parts.push(wpHeadingArt(2, `Frequently Asked Questions About ${(topic.replace(/\b(net\s*worth|biography|bio|age|height|weight|wiki|salary|income|career|lifestyle)\b/gi,'').replace(/\s+/g,' ').trim()) || topic}`, 'color: #1a202c; margin: 40px 0 20px 0;'));
        if (section2Content)   parts.push(splitToBlocks(section2Content, '#2d3748', 'margin-bottom:1em'));


        content = parts.filter(Boolean).join('\n\n');
        console.log(`Gutenberg block emission: produced ${parts.filter(Boolean).length} top-level block groups`);
      } else {
        content = `<div style="color: #2d3748;">\n${fullContent}\n</div>`;
      }


      // ========== FINAL last-mile HTML sanitizer ==========
      // 1) Replace any At-a-Glance table cell for Spouse/Children/Parents whose value
      //    contains page-title artifact words (Biography, Wiki, Net Worth, etc.) or
      //    the subject's own last name — they leaked through earlier extractors.
      // 2) Normalize every $X (Million|Billion|Thousand) inside any line that mentions
      //    "net worth" to the chosen headingFigure, so no $10 Million stragglers remain.
      try {
        const ARTIFACT_HTML_RE = /\b(Biography|Bio|Wiki(?:pedia)?|Net\s*Worth|Networth|Career|Height|Age|Family|Profile|IMDb|Fandom|Facts|Lifestyle|Salary|Quotes)\b/i;

        for (const label of ['Spouse', 'Children', 'Parents'] as const) {
          const rowRe = new RegExp(
            `(<tr[^>]*>\\s*<td[^>]*>\\s*<strong>\\s*${label}\\s*<\\/strong>\\s*<\\/td>\\s*<td[^>]*>)([\\s\\S]*?)(<\\/td>\\s*<\\/tr>)`,
            'gi'
          );
          content = content.replace(rowRe, (_m, open, value, close) => {
            const v = String(value || '').replace(/<[^>]*>/g, '').trim();
            if (!v || /^unknown$/i.test(v)) return `${open}${value}${close}`;
            // Children can legitimately be a number — only check artifact words.
            if (label === 'Children' && /^\d+$/.test(v)) return `${open}${value}${close}`;
            // ONLY reject obvious page-title artifact words. Do NOT reject for
            // surname overlap — relatives normally share a surname (Suri Cruise,
            // Aryan Khan, Charles Chan). Self-name rejection already runs upstream
            // via isSelfName/filterSelfFromList with multi-token overlap checks.
            if (ARTIFACT_HTML_RE.test(v)) {
              console.log(`Final HTML sanitizer: replaced ${label}="${v}" with Unknown (artifact word)`);
              return `${open}Unknown${close}`;
            }
            return `${open}${value}${close}`;
          });
        }

        // Pretty-format any stray raw dollar values like "$1000000" -> "$1 Million"
        // across the ENTIRE finished article so no unformatted number leaks through.
        content = content.replace(/\$\s*(\d{4,})(?!\s*(?:million|billion|thousand|k|m|b))\b/gi, (_m, n) => {
          const v = parseInt(n, 10);
          if (!isFinite(v) || v <= 0) return _m;
          if (v >= 1e9) return `$${+(v / 1e9).toFixed(2)} Billion`;
          if (v >= 1e6) return `$${+(v / 1e6).toFixed(2)} Million`;
          if (v >= 1e3) return `$${+(v / 1e3).toFixed(0)} Thousand`;
          return `$${v}`;
        });

        // Roll up out-of-scale wording anywhere in the article, e.g.
        // "$2107 Million" -> "$2.11 Billion", "$1500 Thousand" -> "$1.5 Million".
        content = rollUpMoneyUnits(content);
        if (headingFigure) headingFigure = rollUpMoneyUnits(headingFigure);


        if (headingFigure) {
          // Force every $X (Million|Billion|Thousand) figure and every "$X – $Y unit"
          // range to match the chosen headingFigure — but ONLY in sections that are
          // NOT about yearly earnings / annual salary / per-film income. Those
          // sections legitimately mention figures different from the total net worth.
          const figRe = /\$[\d,.]+\s*(?:million|billion|thousand)/gi;
          const rangeRe = /\$[\d,.]+\s*(?:million|billion|thousand|k|m|b)?\s*(?:–|—|-|to)\s*\$?[\d,.]+\s*(?:million|billion|thousand|k|m|b)/gi;
          // EARNINGS_HEADING_RE is defined at module top (shared with post-processor).

          // Split on h2/h3 headings, keeping the heading with its following block.
          const parts = content.split(/(<h[23][^>]*>[\s\S]*?<\/h[23]>)/i);
          let skipped = 0;
          let rebuilt = '';
          let currentHeadingExempt = false;
          for (const part of parts) {
            const headingMatch = part.match(/^<h[23][^>]*>([\s\S]*?)<\/h[23]>$/i);
            if (headingMatch) {
              const headingText = headingMatch[1].replace(/<[^>]*>/g, '');
              currentHeadingExempt = EARNINGS_HEADING_RE.test(headingText);
              if (currentHeadingExempt) skipped++;
              rebuilt += part;
            } else if (currentHeadingExempt) {
              // Leave earnings/salary section body untouched.
              rebuilt += part;
            } else {
              // SENTENCE-SCOPED: only rewrite a dollar figure when the sentence it
              // sits in is actually about the subject's total net worth. House
              // prices, settlements, investments and donations keep their own
              // real figures.
              const NETWORTH_SENTENCE_RE = /(net\s*worth|networth|total wealth|overall wealth|estimated fortune|his fortune|her fortune|their fortune)/i;
              let chunk = part.replace(/[^.!?]*[.!?]+|[^.!?]+$/g, (seg) => {
                const plain = seg.replace(/<[^>]*>/g, ' ');
                if (!NETWORTH_SENTENCE_RE.test(plain)) return seg;
                return seg.replace(rangeRe, headingFigure).replace(figRe, headingFigure);
              });
              chunk = chunk.split('\n').map(dedupeWorthRange).join('\n');
              rebuilt += chunk;
            }

          }
          content = rebuilt;
          console.log(`Final HTML sanitizer: normalized net-worth figures to ${headingFigure}; skipped ${skipped} earnings/salary section(s)`);
        }
      } catch (e) {
        console.log('Final HTML sanitizer error:', e instanceof Error ? e.message : e);
      }

      const excerpt = articleContent.substring(0, 160).replace(/\n/g, ' ').replace(/<[^>]*>/g, '').trim() + '...';

      // ===== HEDGE SCRUB + QUALITY GATE =====
      // Real people are NEVER rejected. Thin research is handled by removing the
      // "no information available" filler sentences and publishing what we have.
      // Rejection exists for exactly one case: a fictional character with no
      // encyclopedia record and no usable research.
      const HEDGE_RE = /(no (?:publicly )?(?:available|reliable|verified|confirmed) information|not publicly (?:known|available|disclosed|documented)|information (?:is|was) (?:not|un)available|as of my (?:knowledge|last update)|there (?:is|are) no (?:public|reliable) (?:records?|sources?|details?)|cannot be (?:verified|confirmed)|little(?: to no)? information|remains? unknown)/i;
      try {
        let scrubbed = 0;
        content = content.replace(
          /<!--\s*wp:paragraph[\s\S]*?<!--\s*\/wp:paragraph\s*-->/g,
          (block) => {
            const out = block.replace(/(<p\b[^>]*>)([\s\S]*?)(<\/p>)/gi, (_m, open, inner, close) => {
              const sentences = String(inner).match(/[^.!?]*[.!?]+|[^.!?]+$/g) || [String(inner)];
              const kept = sentences.filter((s) => {
                const plain = s.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').trim();
                if (!plain) return true;
                // Only drop filler: hedge phrase and no concrete number in it.
                if (HEDGE_RE.test(plain) && !/\d/.test(plain)) { scrubbed++; return false; }
                return true;
              });
              return `${open}${kept.join('').trim()}${close}`;
            });
            // Paragraph left empty after the scrub → drop the whole block.
            const plainLeft = out.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();
            return plainLeft ? out : '';
          }
        );
        if (scrubbed) console.log(`Hedge scrub: removed ${scrubbed} filler sentence(s) from "${topic}"`);
      } catch (e) {
        console.log('Hedge scrub error (publishing anyway):', e instanceof Error ? e.message : e);
      }

      try {
        const plainForGate = String(content || '')
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .replace(/<[^>]*>/g, ' ')
          .replace(/&nbsp;/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        const gateReasons: string[] = [];

        if (subjectClass.isFictional && !subjectClass.hasRecord && !researchBlock) {
          gateReasons.push('fictional character with no encyclopedia record and no usable research sources');
        }

        // The article itself says the subject does not exist, but it was written
        // with the full real-person structure (Early Life, Assets, personal net
        // worth). That is the Debbie Gallagher failure: detection missed the
        // character, so the shortened fictional layout never kicked in.
        const declaresFictional = /\b(is|was)\s+(?:a|an)\s+(?:[a-z\- ]{0,30})?fictional\s+(?:character|figure|person)\b/i.test(plainForGate)
          || /\bfictional\s+character\s+(?:from|in|on)\b/i.test(plainForGate);
        if (declaresFictional && !subjectClass.isFictional) {
          const h2Count = (String(content || '').match(/<h2\b/gi) || []).length;
          if (h2Count > 3 || plainForGate.length > 6000) {
            gateReasons.push('article states the subject is fictional but was written as a full real-person biography (missed fictional detection)');
          }
        }

        // Leftover prompt scaffolding or model artifacts must never be published.
        const artifact = plainForGate.match(/\b(as an ai(?: language model)?|i cannot|i'm sorry, but|lorem ipsum|todo:|insert [a-z ]{3,20} here|\{topic\}|\{\{TOPIC\}\}|\[insert)\b/i);
        if (artifact) gateReasons.push(`model/placeholder artifact in body: "${artifact[0]}"`);

        // Far-too-short bodies are always broken output, not a style choice.
        if (plainForGate.length < 2500) gateReasons.push(`article body far too short (${plainForGate.length} characters)`);

        // ===== GROUNDING CHECK =====
        // Compare the specifics the article asserts (named people/works, years)
        // against the evidence we actually collected. A long article about a
        // subject we know almost nothing about is invented, not thin.
        let grounding: ReturnType<typeof groundingReport> | null = null;
        try {
          const evidence = [
            researchBlock,
            JSON.stringify(fastFacts || {}),
            Object.values(bioData || {}).join(' '),
          ].join('\n');
          grounding = groundingReport(plainForGate, evidence, subjectName || topic);
          console.log(`GROUNDING "${topic}": checked=${grounding.checked} ungrounded=${grounding.ungrounded} ratio=${grounding.ratio.toFixed(2)} hedge=${grounding.hedgeCount} repeatedMoney=${grounding.repeatedMoney} researchScore=${researchQuality.score}`);
          const longArticle = plainForGate.length > 8000;
          if (grounding.checked >= 10 && grounding.ratio >= 0.7 && longArticle) {
            gateReasons.push(`unverifiable content: ${grounding.ungrounded}/${grounding.checked} specific claims appear in no source (e.g. ${grounding.examples.slice(0, 4).join(', ')})`);
          }
          if (researchQuality.thin && researchQuality.score <= 2 && longArticle && grounding.ratio >= 0.5) {
            gateReasons.push(`almost no verified material for this subject (research score ${researchQuality.score}, missing: ${researchQuality.missing.join(', ')}) yet a full-length article was written`);
          }
          if (grounding.repeatedMoney && researchQuality.missing.includes('sourced net worth')) {
            gateReasons.push('the same money figure is repeated throughout the article and appears in no source');
          }
          if (grounding.hedgeRatio > 4) {
            gateReasons.push(`article is mostly hedging (${grounding.hedgeCount} "no information" style phrases)`);
          }
        } catch (ge) {
          console.log('Grounding check error (ignored):', ge instanceof Error ? ge.message : ge);
        }

        if (gateReasons.length) {
          const rejectReason = gateReasons.join('; ');
          const unverifiable = /unverifiable content|almost no verified material|no source/.test(rejectReason);
          console.log(`QUALITY GATE: rejecting "${topic}" — ${rejectReason}`);
          return new Response(
            JSON.stringify({
              success: true,
              rejected: true,
              rejectReason,
              rejectCode: unverifiable ? 'unverifiable_subject' : 'low_quality_output',
              researchScore: researchQuality.score,
              researchMissing: researchQuality.missing,
              grounding: grounding ? { checked: grounding.checked, ungrounded: grounding.ungrounded, ratio: +grounding.ratio.toFixed(2) } : null,
              isFictional: subjectClass.isFictional,
              topic,
              usage: tokenUsage,
              searloCalls: searloApiCalls,
            }),
            { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }
      } catch (e) {
        console.log('Quality gate error (publishing anyway):', e instanceof Error ? e.message : e);
      }


      console.log('Article generation complete!');
      console.log(`Searlo credits used for "${topic}": ${searloApiCalls}`);
      console.log(`Z.ai paid-model fallbacks for "${topic}": ${ZAI_PAID_FALLBACKS}`);
      console.log('Article image URL:', articleImageUrl || 'none found');
      
      const articleImageAlternates: string[] = Array.isArray((searchFeaturedImage as any)._lastAlternates)
        ? (searchFeaturedImage as any)._lastAlternates.slice(0, 6)
        : [];
      console.log('Article image alternates:', articleImageAlternates.length);
      const articleImageDiag = (searchFeaturedImage as any)._lastImageDiag || null;

      return new Response(
        JSON.stringify({
          success: true,
          nameCorrection,
          title,
          content,
          excerpt,
          featuredImageUrl: articleImageUrl || null,
          featuredImageAlternates: articleImageAlternates,
          featuredImageDiag: articleImageDiag,
          bioDiag: bioCascadeDiag,

          products: [],
          tags: [],
          keywords: keywords || [],
          researchScore: researchQuality.score,
          thinSubject: researchQuality.thin,
          researchMissing: researchQuality.missing,
          usage: tokenUsage,
          searloCalls: searloApiCalls,
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Original listicle/product-based generation flow
    console.log('Using intro prompt:', introPrompt.length > 0 ? introPrompt.substring(0, 100) + '...' : 'EMPTY - using default');
    console.log('Using product prompt:', productPrompt.length > 0 ? productPrompt.substring(0, 100) + '...' : 'EMPTY - using default');

    // Step 1: Search Amazon by exact topic/title and collect top 50 results
    console.log('Step 1: Searching Amazon top results by title...');

    // Deterministic cleaned keyword is the PRIMARY Amazon query — preserves
    // buyer-intent words like "for" (e.g. "face wash for seborrheic dermatitis")
    // that the AI refiner would otherwise drop.
    const cleanedKeyword = cleanTopicToAmazonKeyword(title) || cleanTopicToAmazonKeyword(topic);
    console.log(`Amazon primary keyword (cleaned): "${title}" → "${cleanedKeyword}"`);

    // listicle_top3: one exact phrase, all departments, Amazon's own order.
    const refinedQuery = (isListicleTop3 || isListicle2027) ? '' : await refineAmazonSearchQuery(title);
    console.log(`Amazon search refined (secondary): "${title}" → "${refinedQuery}"`);

    const searchIndex = (isListicleTop3 || isListicle2027) ? 'All' : pickSearchIndex(`${topic} ${title} ${cleanedKeyword}`);
    console.log(`Amazon SearchIndex selected: ${searchIndex}`);

    // Build candidate pool from multiple query variations until we have enough
    const stopwords = new Set(['the','a','an','for','and','of','in','on','to','best','top','guide','review','ultimate','2024','2025','2026']);
    const topicQuery = topic.toLowerCase().split(/\s+/).filter(w => w && !stopwords.has(w)).join(' ').trim() || topic;

    // Primary: cleaned exact keyword. Secondary: AI-refined. Tertiary: stripped topic words.
    let queryVariants: string[] = [isListicleTop3 ? top3AmazonQuery(title || topic) : cleanedKeyword];
    if (!isListicleTop3 && !isListicle2027) {
    if (refinedQuery && refinedQuery !== cleanedKeyword) queryVariants.push(refinedQuery);
    if (topicQuery && !queryVariants.includes(topicQuery)) queryVariants.push(topicQuery);
    try {
      const variantPrompt = `Generate 3 distinct short Amazon search queries (3-6 words each, lowercase, no punctuation, no quotes) for the article titled "${title}" (topic: "${topic}"). Each query should approach the product from a different angle (e.g. style, audience, product noun). Output strict JSON only: {"queries":["q1","q2","q3"]}`;
      const variantRaw = await generateWithAI(variantPrompt, true, undefined, undefined, false, 'amazon-query');
      const m = variantRaw.replace(/```json|```/gi, '').match(/\{[\s\S]*\}/);
      if (m) {
        const parsed = JSON.parse(m[0]);
        if (Array.isArray(parsed?.queries)) {
          for (const q of parsed.queries) {
            const c = String(q || '').trim().toLowerCase().replace(/["'`.!?,;:]/g, '');
            if (c && c.split(' ').length >= 2 && !queryVariants.includes(c)) queryVariants.push(c);
          }
        }
      }
    } catch (e) {
      console.warn('Query variant generation failed, continuing with base queries:', e);
    }
    }
    queryVariants = queryVariants.slice(0, 4);
    // Rewrite of an existing post: reuse the products already on the page, no new search.
    const existingIn = isListicleTop3 && Array.isArray(request.existingProducts) ? request.existingProducts.filter((p) => p && /^[A-Z0-9]{10}$/.test(String(p.asin)) && p.title && p.imageUrl) : [];
    const l27Saved = isL27BatchAssemble() && Array.isArray(l27Ctx().prepared.l27?.products) ? l27Ctx().prepared.l27!.products as AmazonProduct[] : null;
    const useExisting = existingIn.length >= 4 || !!l27Saved;
    let campaignPicks: AmazonProduct[] = [];
    let activeCampaignIds: Set<string> | null = null;
    if ((isListicleTop3 || isListicle2027) && request.jobId && request.prioritizeCreator !== false && !existingIn.length) {
      const dbUrl = Deno.env.get('SUPABASE_URL');
      const dbKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
      if (!dbUrl || !dbKey) throw new Error('Campaign service unavailable');
      const campaignDb = createAuthClient(dbUrl, dbKey);
      const inventory = await creatorInventoryForJob(campaignDb, request.jobId, creatorCallerUserId);
      activeCampaignIds = stillActiveCreatorIds(inventory.candidates, inventory.siteId);
      if (!l27Saved) campaignPicks = await fetchCampaignPicks(inventory.candidates, topic, inventory.siteId, itemCount, amazonAffiliateTag || Deno.env.get('AMAZON_PARTNER_TAG') || '');
    }
    const campaignFull = campaignPicks.length >= itemCount;
    if (useExisting) queryVariants = [];
    if (campaignFull) queryVariants = [];
    console.log(`Search query variants (${queryVariants.length}): ${JSON.stringify(queryVariants)}`);

    const targetPool = itemCount * 4;
    let pool: AmazonProduct[] = campaignPicks.slice();
    let usedQueries = 0;
    if (l27Saved) {
      pool = l27Saved;
    } else if (useExisting) {
      const tag = amazonAffiliateTag || '';
      pool = await Promise.all(existingIn.map(async (e) => {
        const asin = String(e.asin).toUpperCase();
        let hit: AmazonProduct | undefined;
        try { hit = (await searchAmazonTopResults(asin, 10, amazonAffiliateTag, 'All')).find((p) => p.asin.toUpperCase() === asin); } catch { /* use page data */ }
        return {
          asin, title: hit?.title || e.title, imageUrl: hit?.imageUrl || e.imageUrl,
          detailPageUrl: hit?.detailPageUrl || `https://www.amazon.com/dp/${asin}${tag ? `?tag=${tag}` : ''}`,
          price: hit?.price || '', features: hit?.features?.length ? hit.features : (e.features || []), isPrime: hit?.isPrime || false,
          rating: hit?.rating, reviewCount: hit?.reviewCount, brand: hit?.brand, productGroup: hit?.productGroup,
        } as AmazonProduct;
      }));
      pool = deduplicateProducts(pool);
      console.log(`Top3 existing products reused: ${pool.length} (no search)`);
    }
    // Run query variants in parallel waves of 2 to cut Amazon fetch latency.
    // Each variant pulls 3 pages (30 results) — two parallel variants yield
    // ~60 raw products, plenty for the AI selection step.
    const waveSize = 2;
    const fetchPages = (isListicleTop3 || isListicle2027) ? 50 : 30;
    // listicle_2027: trust Amazon's ranking — light safety check only, no topic-word filter.
    const l27Gender = isListicle2027 ? audienceGender(`${topic} ${title}`) : null;
    const l27Age = isListicle2027 ? audienceAge(`${topic} ${title}`) : null;
    const keepFor = (batch: AmazonProduct[], t: string) => isListicle2027 ? batch.filter((p) => l27KeepProduct(p, l27Gender, l27Age)) : filterRelevantProducts(batch, t, searchIndex);
    for (let w = 0; w < queryVariants.length; w += waveSize) {
      const wave = queryVariants.slice(w, w + waveSize);
      const waveBatches = await Promise.all(
        wave.map(q => searchAmazonTopResults(q, fetchPages, amazonAffiliateTag, searchIndex))
      );
      for (let i = 0; i < wave.length; i++) {
        usedQueries++;
        const q = wave[i];
        pool = deduplicateProducts([...pool, ...keepFor(waveBatches[i], `${topic} ${title}`)]);
        console.log(`Pool after query "${q}": ${pool.length} unique relevant candidates`);
      }
      if (pool.length >= targetPool) break;
    }
    // listicle_top3: drop products clearly meant for the opposite gender (grandpa ≠ women's items).
    const top3Gender = isListicleTop3 ? audienceGender(`${topic} ${title}`) : null;
    if (top3Gender && !useExisting) {
      const before = pool.length;
      pool = pool.filter((p) => !productConflictsAudience(p.title, top3Gender));
      console.log(`Top3 audience filter (${top3Gender}): ${before} → ${pool.length}`);
    }
    // listicle_top3: drop baby/toddler products when the audience is a teen or adult.
    const top3Age = isListicleTop3 ? audienceAge(`${topic} ${title}`) : null;
    if (top3Age === 'adult' && !useExisting) {
      const before = pool.length;
      pool = pool.filter((p) => !productConflictsAge(p.title, top3Age));
      console.log(`Top3 age filter (adult): ${before} → ${pool.length}`);
    }
    // listicle_top3: exact phrase found too few products → try looser searches,
    // appended after the exact-phrase results so Amazon order is preserved.
    // listicle_2027 keeps searching related phrases until it has a comfortable surplus.
    const broaderGoal = isListicle2027 ? itemCount * 2 : itemCount;
    const l27Goal = Math.max(L27_POOL_GOAL, broaderGoal);
    if (isListicle2027 && !useExisting && !campaignFull && pool.length < l27Goal) {
      for (const q of l27FallbackQueries(queryVariants[0])) {
        const extra = await searchAmazonTopResults(q, 30, amazonAffiliateTag, 'All');
        usedQueries++;
        pool = deduplicateProducts([...pool, ...keepFor(extra, q)]);
        console.log(`L27 fallback query "${q}": pool ${pool.length}`);
        if (pool.length >= l27Goal) break;
      }
    }
    if (isListicleTop3 && !isListicle2027 && !useExisting && !campaignFull && pool.length < broaderGoal) {
      for (const q of top3BroaderQueries(queryVariants[0])) {
        const extra = await searchAmazonTopResults(q, fetchPages, amazonAffiliateTag, searchIndex);
        usedQueries++;
        pool = deduplicateProducts([...pool, ...filterRelevantProducts(extra, `${topic} ${title} ${q}`, searchIndex)
          .filter((p) => !productConflictsAudience(p.title, top3Gender))
          .filter((p) => top3Age !== 'adult' || !productConflictsAge(p.title, top3Age))]);
        console.log(`Top3 broader query "${q}": pool ${pool.length}`);
        if (pool.length >= broaderGoal) break;
      }
    }

    // listicle_2027: add Amazon price-limited searches so Moderate/Expensive/Luxury picks exist.
    if (isListicle2027 && !useExisting && !campaignFull) {
      const bandQueries = [queryVariants[0], ...l27FallbackQueries(queryVariants[0]).slice(0, 1)].filter(Boolean);
      const jobs = PRICE_BANDS.filter((b) => b.minPrice).flatMap((b) => bandQueries.map((q) => ({ b, q })));
      const batches = await Promise.all(jobs.map(({ b, q }) =>
        searchAmazonTopResults(q, 20, amazonAffiliateTag, searchIndex, { minPrice: b.minPrice, maxPrice: b.maxPrice }).catch(() => [] as AmazonProduct[])));
      batches.forEach((batch, i) => {
        usedQueries++;
        const { b, q } = jobs[i];
        pool = deduplicateProducts([...pool, ...keepFor(batch, `${topic} ${title} ${q}`)
          .filter((p) => priceBandOf(p.price) === b.index)
          .filter((p) => !productConflictsAudience(p.title, top3Gender))
          .filter((p) => top3Age !== 'adult' || !productConflictsAge(p.title, top3Age))]);
        console.log(`L27 ${b.label} band query "${q}": pool ${pool.length}`);
      });
    }

    const uniqueCandidates = pool;
    console.log(`Final candidate pool: ${uniqueCandidates.length} unique relevant products from ${usedQueries} query/queries`);

    let finalProducts = l27Saved ? l27Saved.slice() : isListicle2027 ? pickByPriceBands(uniqueCandidates, itemCount) : isListicleTop3 ? uniqueCandidates.slice(0, itemCount) : await selectUniqueProductsWithAI(topic, uniqueCandidates, itemCount);
    if (campaignPicks.length) finalProducts = mergeCreatorFirst(campaignPicks, finalProducts.concat(uniqueCandidates), itemCount);

    // Safety fallback: fill from remaining unique candidates if AI returned too few
    if (finalProducts.length < itemCount) {
      const usedAsins = new Set(finalProducts.map(product => product.asin.toUpperCase()));
      const remainingProducts = uniqueCandidates.filter(product => !usedAsins.has(product.asin.toUpperCase()));
      finalProducts = [...finalProducts, ...remainingProducts.slice(0, itemCount - finalProducts.length)];
    }

    // Hard no-repeat + only real products with images and /dp/ URLs.
    // Keep up to itemCount + 5 valid candidates so we can refill slots that the
    // AI-description step ends up dropping (model truncation, empty desc, etc.).
    const validCandidates = deduplicateProducts(finalProducts.concat(uniqueCandidates))
      .filter(p => !!p.imageUrl && /\/dp\//i.test(p.detailPageUrl || ''));
    finalProducts = validCandidates.slice(0, itemCount);
    const sparePool: AmazonProduct[] = validCandidates.slice(itemCount, itemCount + 10);

    if (finalProducts.length < itemCount) {
      console.warn(`Listicle "${topic}": only ${finalProducts.length} real products available (requested ${itemCount}). Pool=${uniqueCandidates.length}, validCandidates=${validCandidates.length}.`);
    }
    console.log(`Selected ${finalProducts.length} final unique real products (+ ${sparePool.length} spare(s) for refill)`);


    // OPTIMIZED: Run intro, product descriptions+titles, and Google Image ALL in parallel
    console.log('Step 2: Generating intro + products + featured image in PARALLEL...');
    
    const filledIntroPrompt = introPrompt
      .replace(/\{\{TOPIC\}\}/g, topic)
      .replace(/\{topic\}/g, topic);
    
    // OPTIMIZED: Batched product generation — single AI call for all products,
    // using a cheaper model tier (Mistral Small) by default. Falls back to per-product
    // for any product whose batched output is malformed or too short.
    console.log('Product prompt (sample):', productPrompt.substring(0, 200) + '...');
    const audienceNote = top3Gender ? `\n\nIMPORTANT: The gift recipient is described in "${topic}". Write only about that recipient (${top3Gender === 'male' ? 'a man — use he/him' : 'a woman — use she/her'}); never mention a different recipient.` : '';
    const economyEnabled = isListicle2027 && listicleDeepinfra && listicleLlamaOnly;
    if (l27Ctx().mode === 'prepare' && economyEnabled) {
      // Batch prepare: Amazon work is done; hand back the products and fully parameterised writer requests.
      const l27Size = l27ChunkSize(!!l27Ctx().lite);
      const l27Prompts = [l27BatchPrompt('intro', filledIntroPrompt, l27Prose()), ...chunkIndexes(finalProducts.length, l27Size).flatMap((ids, g) => {
        if (l27Ctx().lite) return [l27BatchPrompt(`l27-combined-${g}`, liteCombinedPrompt(topic, productPrompt + audienceNote, ids.map((id) => ({ id, title: finalProducts[id].title, facts: '', briefFacts: productFactSheet(finalProducts[id], LITE_FACTS_MAX) }))), l27Prose())];
        const p = economyPrompts(topic, productPrompt + audienceNote, ids.map((id) => ({ id, title: finalProducts[id].title, facts: productFactSheet(finalProducts[id]), briefFacts: productFactSheet(finalProducts[id], BRIEF_FACTS_MAX) })));
        return [l27BatchPrompt(`l27-prose-${g}`, p.prose, l27Prose()), l27BatchPrompt(`l27-structured-${g}`, p.structured, l27Prose())];
      })];
      const l27Prepared = { ...l27Ctx().prepared, l27: { products: finalProducts, chunkSize: l27Size } };
      console.log(`L27 batch prepare: ${finalProducts.length} products, ${l27Prompts.length} request(s)`);
      return new Response(JSON.stringify({ success: true, mode: 'prepare', prepared: l27Prepared, prompts: l27Prompts, usage: tokenUsage }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }
    const productResultsPromise = economyEnabled
      ? generateEconomyProducts(finalProducts, topic, productPrompt + audienceNote)
      : generateProductsBatched(finalProducts, topic, productPrompt + audienceNote, isListicleTop3 ? TOP3_DESC_CHUNK : undefined, isListicleTop3, isListicle2027 ? 6 : 3);

    // The 3-best-products listicle never uses a search-derived featured image, so
    // skip the Google/Bing/DDG image crawl entirely for it. Every other template
    // (legacy listicle, recipe, article, info list) keeps its photo search untouched.
    const [introContent, productResults, listicleImageUrl] = await Promise.all([
      generateWithAI(filledIntroPrompt, false, undefined, undefined, false, 'intro'),
      productResultsPromise,
      isListicleTop3 ? Promise.resolve('') : searchFeaturedImage(topic),
    ]);

    let l27Queue = [...new Map(l27Ctx().queue.map((p) => [p.label, p])).values()];
    let finalProductResults = productResults;
    if (l27Saved && l27Queue.length && !needsBatchRepair(l27Queue.map((p) => p.label))) {
      // Fewer than 4 weak items: skip the repair round, publish minor flaws as-is and drop only broken items.
      console.log(`L27 batch assemble: ${l27Queue.length} repair request(s) below item threshold; publishing without repair`);
      l27Ctx().queue.length = 0;
      l27Ctx().prepared.l27RepairsDone = true;
      finalProductResults = await generateEconomyProducts(finalProducts, topic, productPrompt + audienceNote);
      l27Queue = [];
    }
    if (l27Saved && l27Queue.length) {
      console.log(`L27 batch assemble: ${l27Queue.length} repair request(s) queued`);
      return new Response(JSON.stringify({ success: true, mode: 'needs_repair', prompts: l27Queue }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }
    const sortedResults = finalProductResults.sort((a, b) => a.index - b.index);

    // Spare-pool refill: for every skipped slot, try a spare Amazon candidate
    // with a single per-product AI call. Cheap insurance against the 7/8-out-of-10 issue.
    const skippedIndices = sortedResults
      .map((r, i) => (r.skipped ? i : -1))
      .filter(i => i >= 0);
    if (!l27Saved && skippedIndices.length > 0 && sparePool.length > 0) {
      console.log(`Refill: ${skippedIndices.length} skipped slot(s), ${sparePool.length} spare(s) available.`);
      for (const idx of skippedIndices) {
        const spare = sparePool.shift();
        if (!spare) break;
        try {
          const filled = productPrompt
            .replace(/\{\{PRODUCT_TITLE\}\}/g, spare.title)
            .replace(/\{\{TOPIC\}\}/g, topic)
            .replace(/\{product_title\}/g, spare.title)
            .replace(/\{topic\}/g, topic);
          const { description, displayTitle } = await generateProductContentCombined(spare.title, topic, filled);
          if (description && !isRefusalDescription(description)) {
            sortedResults[idx] = {
              index: idx,
              skipped: false,
              product: spare,
              productDescription: description,
              displayTitle: displayTitle || cleanAmazonTitle(spare.title),
            };
            finalProducts[idx] = spare;
            console.log(`Refilled slot ${idx} with spare "${spare.title.substring(0, 50)}..."`);
          }
        } catch (e) {
          console.warn(`Refill failed for slot ${idx}:`, e instanceof Error ? e.message : e);
        }
      }
    }

    // Last-ditch refill: if we still have skipped slots AND no spares left, fetch one more
    // Amazon round with the broadest query and AI-fill any remaining slots. One Amazon call
    // + up to N per-product AI calls — safely within the 50s budget.
    let lastDitchUsed = false;
    const stillSkipped = sortedResults.map((r, i) => (r.skipped ? i : -1)).filter(i => i >= 0);
    if (!l27Saved && stillSkipped.length > 0) {
      try {
        lastDitchUsed = true;
        const broadQuery = (queryVariants[0] || topic).trim();
        const usedAsins = new Set(
          sortedResults.filter(r => !r.skipped && r.product).map(r => r.product!.asin.toUpperCase())
        );
        console.log(`Last-ditch refill: ${stillSkipped.length} slot(s) still empty. Fetching extra Amazon round for "${broadQuery}".`);
        const extraRaw = await searchAmazonTopResults(broadQuery, 30, amazonAffiliateTag, searchIndex);
        const extraValid = deduplicateProducts(extraRaw)
          .filter(p => !!p.imageUrl && /\/dp\//i.test(p.detailPageUrl || '') && !usedAsins.has(p.asin.toUpperCase()));
        for (const idx of stillSkipped) {
          const candidate = extraValid.shift();
          if (!candidate) break;
          try {
            const filled = productPrompt
              .replace(/\{\{PRODUCT_TITLE\}\}/g, candidate.title)
              .replace(/\{\{TOPIC\}\}/g, topic)
              .replace(/\{product_title\}/g, candidate.title)
              .replace(/\{topic\}/g, topic);
            const { description, displayTitle } = await generateProductContentCombined(candidate.title, topic, filled);
            if (description && !isRefusalDescription(description)) {
              sortedResults[idx] = {
                index: idx,
                skipped: false,
                product: candidate,
                productDescription: description,
                displayTitle: displayTitle || cleanAmazonTitle(candidate.title),
              };
              finalProducts[idx] = candidate;
              usedAsins.add(candidate.asin.toUpperCase());
              console.log(`Last-ditch refilled slot ${idx} with "${candidate.title.substring(0, 50)}..."`);
            }
          } catch (e) {
            console.warn(`Last-ditch refill failed for slot ${idx}:`, e instanceof Error ? e.message : e);
          }
        }
      } catch (e) {
        console.warn('Last-ditch refill round failed:', e instanceof Error ? e.message : e);
      }
    }

    // ===== LISTICLE-SAFETY-V2: HARD product-count guarantee =====
    // If any slot is still skipped after batching, spare-refill, and last-ditch,
    // synthesize a deterministic fallback so we NEVER ship fewer products than
    // requested when valid Amazon products exist.
    let deterministicFillCount = 0;
    for (let i = 0; i < sortedResults.length; i++) {
      const r = sortedResults[i];
      if (r && !r.skipped && r.product && r.productDescription && r.displayTitle) continue;
      if (l27Saved) continue; // batch runs never ship generic filler descriptions
      // Try to use the product already assigned to this slot from finalProducts.
      const candidate = (r && r.product) || finalProducts[i];
      if (!candidate || !candidate.imageUrl || !/\/dp\//i.test(candidate.detailPageUrl || '')) {
        // No valid Amazon product for this slot — leave it skipped.
        continue;
      }
      const description = buildFallbackDescription(candidate.title, topic);
      const displayTitle = cleanAmazonTitle(candidate.title);
      sortedResults[i] = {
        index: i,
        skipped: false,
        product: candidate,
        productDescription: description,
        displayTitle,
      };
      deterministicFillCount++;
      console.warn(`LISTICLE-SAFETY-V2: deterministic fill slot ${i} → "${displayTitle}"`);
    }

    const keptResults = sortedResults.filter((r): r is Required<BatchedProductResult> & { skipped: false } => !r.skipped && !!r.product && !!r.productDescription && !!r.displayTitle
      && (!r.product.creatorProductId || !activeCampaignIds || activeCampaignIds.has(r.product.creatorProductId)));
    const skippedCount = sortedResults.length - keptResults.length;
    // Retag saved paid campaign output at assembly too; never regenerate its writing.
    for (const result of keptResults) {
      if (result.product.creatorProductId) result.product.detailPageUrl = creatorAffiliateUrl(
        result.product.detailPageUrl, result.product.asin, amazonAffiliateTag || Deno.env.get('AMAZON_PARTNER_TAG') || '',
      );
    }
    if (skippedCount > 0) {
      console.warn(`Dropped ${skippedCount} product(s) with no valid Amazon candidate; rendering ${keptResults.length}.`);
    }
    console.log(`LISTICLE-SAFETY-V2 summary "${topic}": requested=${itemCount}, amazonPool=${uniqueCandidates.length}, valid=${validCandidates.length}, rendered=${keptResults.length}, deterministicFill=${deterministicFillCount}, lastDitchUsed=${lastDitchUsed}, primaryQuery="${queryVariants[0]}"`);
    if (keptResults.length < itemCount) {
      console.warn(`SHORT-LISTICLE "${topic}": shipping ${keptResults.length}/${itemCount}. Amazon did not return enough valid products.`);
    }

    // HARD GUARD: never ship a listicle with too few products. Throw so bulk-generate retries.
    const minRequired = l27Saved || isListicle2027 ? L27_MIN_PRODUCTS : Math.max(3, Math.ceil(itemCount / 3));
    if (keptResults.length < minRequired) {
      throw new Error(
        `LISTICLE-EMPTY: only ${keptResults.length}/${itemCount} valid products found ` +
        `(min ${minRequired}). Amazon pool=${uniqueCandidates.length}, valid=${validCandidates.length}. ` +
        `Likely PA-API throttling — bulk-generate will retry.`
      );
    }



    // Strip markdown asterisks (**bold**, *italic*, stray *) from any text content.
    // Safe for HTML — only removes literal * chars, leaves tags untouched.
    const stripAsterisks = (s: string): string => {
      if (!s) return s;
      return s
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/\*([^*\n]+)\*/g, '$1')
        .replace(/\*/g, '');
    };

    // Final guard: strip markdown (*, #, `) and leaked labels from any displayTitle
    // before it hits the HTML, regardless of which path produced it.
    const finalizeTitle = (t: string): string => {
      let s = sanitizeBatchedTitle(t || '');
      if (!s) s = 'Featured Product';
      s = stripAsterisks(s);
      // Escape for safe HTML attribute/text use
      return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    };

    const productBlocks = keptResults.map((r, idx) => {
      const { product, productDescription } = r;
      const displayTitle = finalizeTitle(r.displayTitle);
      const cleanDesc = stripAsterisks(productDescription);
      const num = idx + 1;
      return `
<div style="background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 25px 40px 25px 25px; margin: 30px 0;">
  <h3 class="amztitle" style="font-size: 1.3rem; font-weight: 700; color: #1a202c; margin: 0 0 20px 0;"><a href="${product.detailPageUrl}" target="_blank" rel="noopener noreferrer nofollow" style="color: #1a202c; text-decoration: none;" onmouseover="this.style.color='#FA5FAA'" onmouseout="this.style.color='#1a202c'">${num}. ${displayTitle}</a></h3>
  <div class="product-block-flex" style="display: flex; gap: 25px; align-items: flex-start;">
    <div class="product-img-col" style="flex: 0 0 33%; text-align: center;">${product.imageUrl ? `<a href="${product.detailPageUrl}" target="_blank" rel="noopener noreferrer nofollow"><img class="amznimage" src="${product.imageUrl}" alt="${displayTitle}" style="max-width: 100%; height: auto; border-radius: 6px; box-shadow: none !important; transition: transform 0.3s ease;" onmouseover="this.style.transform='scale(1.05)'" onmouseout="this.style.transform='scale(1)'" /></a>` : ''}</div>
    <div class="product-desc-col" style="flex: 0 0 67%;">
      <div style="margin-bottom: 20px;">${cleanDesc.split('\n\n').filter(p => p.trim()).map(p => `<p style="margin: 0 0 15px 0;">${p.trim()}</p>`).join('')}</div>
      <a href="${product.detailPageUrl}" target="_blank" rel="noopener noreferrer nofollow" class="amzbutton">Buy on Amazon</a>
    </div>
  </div>
</div>
`;
    });

    console.log('Assembling final content...');

    const mobileStyles = `<style>
@media (max-width: 768px) {
  .product-block-flex { flex-direction: column !important; }
  .product-block-flex .product-img-col {
    flex: 0 0 100% !important;
    max-width: 60%;
    margin: 0 auto 15px auto !important;
  }
  .product-block-flex .product-desc-col { flex: 0 0 100% !important; }
  .amzbutton {
    display: block !important;
    width: 100% !important;
    box-sizing: border-box !important;
    text-align: center !important;
  }
}
</style>`;

    const cleanIntro = isListicleTop3 ? stripIntroPreamble(stripAsterisks(introContent)) : stripAsterisks(introContent);
    let listBody = productBlocks.join('\n');
    let top3Html = '';
    let l27Head = '';
    let l27Deals = '';
    let l27Cards: string[] = [];
    let l27Criteria = '';
    if (isListicleTop3) {
      // Writer sometimes echoes the topic ("Best Gifts For Grandpa…") as a product name, and
      // raw Amazon names read choppy ("Gardening Men"); ask for a short, clean product name instead.
      // Writer rewrites each product name from Amazon's full name + the post title;
      // acceptProductName keeps it tied to the real item and unique within the post.
      const factsFor = new Map(keptResults.map((r) => [r.product.title, productFactSheet(r.product, 300)]));
      const descFor = new Map(keptResults.map((r) => [r.product.title, String(r.productDescription || '').replace(/<[^>]+>/g, ' ').slice(0, 600)]));
      const askName = (amz: string, avoid: string[], hint = '') => generateWithAI(`${hint}Post title: ${title || topic}\nAmazon product name: ${amz}\n${factsFor.get(amz) ? `Product facts:\n${factsFor.get(amz)}\n` : ''}${descFor.get(amz) ? `Description already written for this item:\n${descFor.get(amz)}\n` : ''}\nName the same item the description talks about; for a gift set name the set (e.g. Tumbler and Tote Bag Set). Write a short, natural product name (3 to 8 words) for this item in a gift guide matching the post title. It must say what the item actually is (for example tumbler, socks, blanket, bracelet, mug) using that word from the Amazon name. You may rephrase the describing words to fit the post. No made-up nicknames, no brand codes, no sizes, no "gift"/"gifts", no ALL CAPS, do not copy the post title.${avoid.length ? ` Do not use any of these names: ${avoid.join('; ')}.` : ''} Output only the name.`, false, undefined, undefined, false, 'top3-title');
      const firstNames = await Promise.all(keptResults.map((r) => economyEnabled && r.displayTitle ? Promise.resolve(r.displayTitle) : askName(r.product.title, []).catch(() => '')));
      const taken = new Set<string>();
      const tidyTitles: string[] = [];
      for (let ti = 0; ti < keptResults.length; ti++) {
        const amz = keptResults[ti].product.title;
        const desc = descFor.get(amz) || '';
        const src = `${amz} ${factsFor.get(amz) || ''} ${desc}`;
        const ok = (n: string | null) => (n && !isFillerOnlyName(n) && !isVagueProductName(n) && nameMatchesDescription(n, desc) ? n : null);
        let name = ok(acceptProductName(firstNames[ti], src, title || topic, taken));
        let retry = '';
        if (!name) {
          try { retry = await askName(amz, tidyTitles); name = ok(acceptProductName(retry, src, title || topic, taken)); } catch (_) { /* fallback */ }
        }
        // Amazon names with no item word: accept the writer's name if it names a real item.
        if (!name) name = ok(acceptLooseProductName(firstNames[ti], title || topic, taken)) || ok(acceptLooseProductName(retry, title || topic, taken));
        // Still vague ("Young Bag")? One more ask that says what was wrong, before the fallbacks.
        let third = '';
        if (!name) {
          try {
            third = await askName(amz, [...tidyTitles, firstNames[ti], retry].filter(Boolean), 'Your earlier names did not say clearly what the item is. Name the actual item type and one real feature, e.g. "Insulated Coffee Tumbler" or "Sherpa Throw Blanket".\n');
            name = ok(acceptProductName(third, src, title || topic, taken)) || ok(acceptLooseProductName(third, title || topic, taken));
          } catch (_) { /* fallback */ }
        }
        // Before fact-built names, the bare Amazon name or a lone item word ("Bag"), take any clear writer name.
        if (!name) name = [firstNames[ti], retry, third].map((n) => acceptLooseProductName(n, title || topic, taken)).find((n) => n && !isFillerOnlyName(n) && !isVagueProductName(n)) || null;
        if (!name) name = factFallbackName(keptResults[ti].product, taken);
        if (!name) { const c = cleanAmazonTitle(amz); name = isFillerOnlyName(c) ? (itemTypeWord(keptResults[ti].product) || 'Gift Pick') : c; }
        name = properCaseName(name);
        console.log(`Top3 name [${ti}] amazon=${amz.slice(0, 90)} | first=${String(firstNames[ti]).slice(0, 120)} | retry=${retry.slice(0, 120)} | final=${name}`);
        taken.add(productNameKey(name));
        tidyTitles.push(name);
      }
      const cards = keptResults.map((r, ti) => ({
        // Writer sometimes echoes the topic ("Best Gifts For Grandpa…") as a product name; use Amazon's name then.
        title: finalizeTitle(tidyTitles[ti]),
        imageUrl: r.product.imageUrl,
        url: r.product.detailPageUrl,
        price: r.product.price,
        asin: r.product.asin,
        rating: r.product.rating,
        reviewCount: r.product.reviewCount,
        productGroup: r.product.productGroup,
      }));
      let extras: ReturnType<typeof parseExtras> = keptResults.map((r) => r.economyExtras);
      // Write pros/cons in small parallel groups: one call for all 10 products
      // ran past the AI time limit and left every product without pros/cons.
      progress('Writing pros and cons');
      const EXTRAS_GROUP = 3;
      const groups: number[][] = [];
      const extrasNeeded = cards.map((_, i) => i).filter((i) => !extras[i]?.pros.length || !extras[i]?.cons.length);
      for (let g = 0; g < extrasNeeded.length; g += EXTRAS_GROUP) groups.push(extrasNeeded.slice(g, g + EXTRAS_GROUP));
      await Promise.all(groups.map(async (idxs) => {
        const prompt = buildExtrasPrompt(topic, idxs.map((i) => cards[i].title));
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const parsed = parseExtras(await generateWithAI(prompt, true, undefined, undefined, false, 'top3-extras'), idxs.length);
            if (parsed.some(Boolean)) { idxs.forEach((i, k) => { extras[i] = parsed[k]; }); return; }
          } catch (e) {
            console.warn(`Top3 extras group ${idxs[0] + 1}-${idxs[idxs.length - 1] + 1} attempt ${attempt + 1} failed:`, e instanceof Error ? e.message : e);
          }
        }
      }));
      // Second pass: rewrite only products still missing pros/cons, one at a time in parallel.
      const missing = cards.map((_, i) => i).filter((i) => !extras[i] || !extras[i]!.pros.length || !extras[i]!.cons.length);
      if (missing.length) {
        progress(`Rewriting pros/cons for ${missing.length} product(s)`);
        await Promise.all(missing.map(async (i) => {
          try {
            const [one] = parseExtras(await generateWithAI(buildExtrasPrompt(topic, [cards[i].title]), true, undefined, undefined, false, 'top3-extras'), 1);
            if (one && one.pros.length && one.cons.length) extras[i] = one;
          } catch (e) {
            console.warn(`Top3 extras repair for product ${i + 1} failed:`, e instanceof Error ? e.message : e);
          }
        }));
      }
      // Top 3 = Amazon's first 3 results for the exact phrase (no extra searches).
      if (isListicle2027) {
        // One list of all products in Amazon order; first 3 get banners (no top-3 row, no "More" heading).
        const pal = brandPalette((request as any).themeColor);
        // Deterministic categories from complete Amazon names/facts, not only rewritten titles.
        const names = cards.map((c) => c.title);
        const cats = names.map((n, i) => normalizeCategory('', `${n} ${keptResults[i].product.title} ${productFactSheet(keptResults[i].product)}`));
        l27Criteria = renderCriteriaBox(economyCriteria(title || topic), pal);
        // Deals box: listed products first, then other related candidates that carry a live Amazon deal.
        const dealPool = [
          ...cards.map((c, i) => ({ asin: c.asin, title: c.title, imageUrl: c.imageUrl, url: c.url, deal: keptResults[i].product.deal })),
          ...uniqueCandidates.filter((p: AmazonProduct) => p.deal && !cards.some((c) => c.asin === p.asin)).map((p: AmazonProduct) => ({ asin: p.asin, title: cleanAmazonTitle(p.title).split(/\s+/).slice(0, 7).join(' '), imageUrl: p.imageUrl, url: p.detailPageUrl, deal: p.deal })),
        ];
        const dealItems = pickDealItems(dealPool);
        console.log(`L27 deals: ${dealPool.filter((d) => d.deal?.badge).length} badged, showing ${dealItems.length}`);
        l27Deals = renderDealsBox(dealItems, topic, pal);
        cards.forEach((c: any, i: number) => { c.category = cats[i]; });
        l27Cards = cards.map((c, i) => build2027Card(i + 1, c, stripAsterisks(keptResults[i].productDescription), extras[i], pal));
        top3Html = build2027FilterBar(cats);
        l27Head = build2027Styles(pal, (request as any).fontFamily);
      }
      const top3Idx = pickTop3ByAmazonOrder(cards.length);
      // Lower list: top picks move to the end so the list doesn't open with repeats.
      if (!isListicle2027) listBody = listOrderTopLast(keptResults.length, top3Idx)
        .map((i, pos) => buildTop3ProductBlock(pos + 1, cards[i], stripAsterisks(keptResults[i].productDescription), extras[i]))
        .join('\n');
      if (!isListicle2027) top3Html = amazonButtonStyle((request as any).themeColor) + buildTop3Section(topic, top3Idx.map((i) => cards[i]));
    }
    const top3Font = isListicleTop3 && !isListicle2027 ? top3FontStyle((request as any).fontFamily) : '';
    const content = isListicle2027 ? toBlocks2027({ head: `${mobileStyles}${l27Head}`, intro: cleanIntro, deals: l27Deals, filters: top3Html, heading: giftIdeasHeading(topic), cards: l27Cards, criteria: l27Criteria, script: build2027Script() }) : `${mobileStyles}${top3Font}
${top3Font ? '<div class="top3-post">' : ''}
<div style="margin-bottom: 30px;">
${cleanIntro}
</div>
${top3Html}

<h2 style="font-size: 1.75rem; font-weight: 700; color: #1a202c; margin: 40px 0 30px 0; text-align: center;">${isListicleTop3 ? moreHeading(topic, keptResults.length) : `Top ${keptResults.length} ${topic} in 2026`}</h2>

${listBody}${top3Font ? '\n</div>' : ''}`;

    // FINAL backstop: strip any remaining markdown asterisks anywhere in the assembled HTML.
    // This guarantees no `**` or `*` characters survive in the final payload, regardless of
    // which upstream path produced the text.
    const finalContent = stripAsterisks(content);
    const excerpt = stripAsterisks(cleanIntro).substring(0, 160).replace(/\n/g, ' ').trim() + '...';
    console.log('Listicle image URL:', listicleImageUrl || 'none found');

    return new Response(
      JSON.stringify({
        success: true,
        title: stripAsterisks(title),
        nameCorrection,
        content: finalContent,
        excerpt,
        featuredImageUrl: null,
        products: finalProducts.map(p => ({ title: p.title, asin: p.asin })),
        creatorProductIds: keptResults.flatMap((r) => r.product.creatorProductId ? [r.product.creatorProductId] : []),
        tags: [],
        keywords: keywords || [],
        usage: tokenUsage,
        searloCalls: searloApiCalls,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('Error generating post:', error);
    return new Response(
      JSON.stringify({ 
        success: false, 
        error: error instanceof Error ? error.message : 'Failed to generate post',
        usage: tokenUsage,
      }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } finally {
    try {
      const t = tokenUsage;
      const cached = t.cached_prompt_tokens || 0;
      const total = t.prompt_tokens || 0;
      const pct = total > 0 ? Math.round((cached / total) * 100) : 0;
      const modelBreakdown = Object.entries(t.models || {}).map(([m, n]) => `${m}x${n}`).join(' ');
      console.log(`Request summary: model=${currentModel} models=[${modelBreakdown}] facts_model=${currentFactsModel} calls=${t.calls} prompt=${total} cached=${cached} (${pct}%) completion=${t.completion_tokens} searlo=${searloApiCalls}`);
    } catch {}
  }
}

serve((req) => {
  // Internal bulk calls opt into a whitespace-padded JSON stream. A small chunk
  // is sent periodically while the post is assembled, preventing the gateway's
  // idle-request limit from closing a healthy long-running GLM generation.
  if (req.headers.get('x-bulk-keepalive') !== '1' || req.method === 'OPTIONS') {
    return runL27Scoped(req);
  }

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const keepalive = setInterval(() => {
        if (!closed) controller.enqueue(encoder.encode(' \n'));
      }, 15000);

      runL27Scoped(req).then(async (response) => {
        const text = await response.text();
        if (!closed) controller.enqueue(encoder.encode(text));
      }).catch((error) => {
        const message = error instanceof Error ? error.message : 'Failed to generate post';
        if (!closed) controller.enqueue(encoder.encode(JSON.stringify({ success: false, error: message })));
      }).finally(() => {
        closed = true;
        clearInterval(keepalive);
        controller.close();
      });
    },
  });

  return new Response(body, {
    status: 200,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
});
