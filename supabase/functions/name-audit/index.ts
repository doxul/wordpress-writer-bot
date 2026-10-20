import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { COUPLE_LIMIT_START, shrinkCoupleLimit, isStatementTimeout } from './couples-limit.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors'
import { fetchActivePage } from '../_shared/active-audit.ts'

// ============================================================================
// name-audit — full-site name/duplicate scanner for CineNetWorth. REPORT ONLY:
// it never touches WordPress. Stage A groups every slug into same-person
// clusters (free). Stage B checks each distinct name against Wikipedia (free).
// Stage C runs a paid Searlo search-consensus check, only for names neither
// stage could confirm. Runs in small self-invoking batches behind a lease.
// ============================================================================

const BATCH_NAMES = 120;
const TIME_BUDGET_MS = 34000;
const LEASE_MS = 90000;
const WORKER_MAX_MS = 40000;
const WORKER_FANOUT = 5;      // parallel scan workers (paid pool is shared)
const NAME_CACHE_SOURCE = 'nameaudit-v7';   // v7 never flags a name that is itself a real person
const NAME_CACHE_READ = ['nameaudit-v6', 'nameaudit-v5', 'nameaudit-v4'];  // older answers stay reusable so nothing is paid twice
const WRITER_CACHE_SOURCE = 'namefix-v4';   // decisions remembered by the writer

const WIKI_BULK = 20;         // names per bulk encyclopedia request
const WIKI_CONC = 6;          // per-name encyclopedia fallback pool (12 caused timeouts that were wrongly cached)
const SEARLO_CONC = 4;        // paid consensus pool per worker (3 x 4 = 12 in flight)
const SEARLO_CONC_PAID_FIRST = 12;  // paid-first mode: wider pool, steps down on throttling

async function runPool<T>(
  items: T[],
  limit: number,
  itemTimeoutMs: number,
  fn: (item: T) => Promise<void>,
  shouldStop: () => boolean,
  tick?: () => void,
) {
  let i = 0;
  let completed = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      if (shouldStop()) return;
      const item = items[i++];
      const itemDeadline = new Promise<void>((_, reject) => setTimeout(() => reject(new Error('item_timeout')), itemTimeoutMs));
      try {
        await Promise.race([fn(item), itemDeadline]);
      } catch (e) {
        console.log('pool item timeout/error', (e as Error).message, i - 1);
      }
      completed++;
      if (tick && completed % 10 === 0) tick();
    }
  }));
}


const FILLER = new Set([
  'net', 'worth', 'networth', 'biography', 'bio', 'birthday', 'age', 'height',
  'weight', 'wiki', 'wikipedia', 'career', 'salary', 'income', 'earnings',
  'wealth', 'fortune', 'comedian', 'actor', 'actress', 'singer', 'rapper',
  'author', 'model', 'football', 'basketball', 'the', 'a', 'an', 'of', 'and',
  'is', 'his', 'her', 'in', 'us', 'usa', 'uk', 'jr', 'sr', 'now', 'today',
  'girlfriend', 'boyfriend', 'dating', 'married', 'wife', 'husband',
  'cause', 'lifestyle', 'instagram', 'twitter',
  // Sentence noise that often leaks into slugs
  'was', 'were', 'how', 'much', 'what', 'when', 'where', 'why', 'who', 'whom',
  'did', 'does', 'do', 'doing', 'done', 'had', 'has', 'have', 'having', 'been',
  'being', 'be', 'am', 'are', 'still', 'currently', 'total', 'news', 'latest',
  'update', 'updated', 'famous', 'star', 'celebrity', 'american', 'british',
  'canadian', 'australian', 'indian',
  'relatives', 'members', 'divorce', 'spouse', 'partner', 'ex', 'about', 'with',
  'without',
  // Measured leftover noise that made variants read as different people.
  'current', 'peak', 'then', 'highest', 'lowest', 'estimated', 'final', 'young',
  'younger', 'older', 'early', 'late', 'recent', 'forbes', 'rich', 'richest',
  'money', 'value', 'vs', 'versus',
  // Money figures and units are never part of a person's name
  // ("Clay Travis 100 Million Dollars" is just "Clay Travis").
  'million', 'millions', 'billion', 'billions', 'thousand', 'thousands',
  'trillion', 'trillions', 'dollar', 'dollars', 'usd', 'crore', 'crores',
  'lakh', 'lakhs',
  '2010', '2011', '2012', '2013', '2014', '2015', '2016', '2017',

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
  '2018', '2019', '2020', '2021', '2022', '2023', '2024', '2025', '2026',
]);

// Only relatives and money/legacy words make a slug a DIFFERENT keyword, so it
// must never be grouped as a duplicate of the person's own post. Property,
// death/legal and works/business words now group as duplicates of the person.
// Mirrors v_blocked in public.name_audit_group_chunk.
const BLOCKED = new Set([
  'mother', 'mom', 'mum', 'father', 'dad', 'sister', 'brother',
  'daughter', 'son', 'sons', 'daughters', 'kids', 'children', 'child', 'family',
  'parents', 'siblings', 'cousin', 'nephew', 'niece', 'grandmother',
  'grandfather', 'grandma', 'grandpa', 'widow', 'widower',
  'estate', 'heir', 'heirs', 'inheritance', 'will', 'foundation', 'charity',
]);

const normTok = (w: string) =>
  w.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

// Bare numbers ("100", "20") are figures, never part of a name.
const isNoiseTok = (t: string) => FILLER.has(t) || /^[0-9]+$/.test(t);

function personKey(slug: string): string[] {
  const raw = slug.split('-').map(normTok).filter(Boolean);
  if (raw.some((t) => BLOCKED.has(t))) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of raw) {
    if (isNoiseTok(t) || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out.length ? out : raw;
}

// ===========================================================================
// Money-figure pages ("500k net worth at 30", "how much is half a million").
// These have no person in them, so personKey() returns nothing and they used to
// drop out of the scan completely. We give them their own key so identical
// figures group together, and never mix them with people.
// ===========================================================================
const AMT_MULT: Record<string, number> = {
  k: 1e3, thousand: 1e3, thousands: 1e3, grand: 1e3,
  m: 1e6, mil: 1e6, mill: 1e6, million: 1e6, millions: 1e6, mm: 1e6,
  b: 1e9, bil: 1e9, billion: 1e9, billions: 1e9,
  t: 1e12, trillion: 1e12, trillions: 1e12,
  lakh: 1e5, lakhs: 1e5, crore: 1e7, crores: 1e7,
};
const WORD_NUM: Record<string, number> = {
  half: 0.5, quarter: 0.25, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20,
  twentyfive: 25, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70,
  eighty: 80, ninety: 90, hundred: 100,
};
// Words that say nothing about WHICH figure page this is, so two pages that
// differ only by these are the same page.
const AMT_IGNORE = new Set([
  'net', 'worth', 'networth', 'how', 'much', 'is', 'are', 'was', 'a', 'an',
  'the', 'of', 'in', 'to', 'be', 'it', 'you', 'your', 'i', 'my', 'me', 'and',
  'dollar', 'dollars', 'usd', 'money', 'cash', 'have', 'has', 'having', 'do',
  'does', 'did', 'with', 'total', 'amount', 'value', 'worths', 'person',
  'people', 'someone', 'anyone', 'at', 'age', 'aged', 'old', 'year', 'years',
  'yo', 'yrs', 'yr', 'by', 'when', 'considered', 'really', 'actually', 'that',
  'this', 'net-worth', 'usdollars', 'us', 'usa', 'today', 'now', 'per',
]);

/** Splits a slug into ordered tokens, merging grouped digits (500,000). */
function amountTokens(slug: string): string[] {
  const raw = slug.split('-').map(normTok).filter(Boolean);
  const out: string[] = [];
  for (const t of raw) {
    const prev = out[out.length - 1];
    if (/^\d{3}$/.test(t) && prev && /^\d+$/.test(prev)) out[out.length - 1] = prev + t;
    else out.push(t);
  }
  return out;
}

/**
 * Reads the money figure out of a slug that contains no person's name.
 * Returns the figure in plain dollars plus whatever else the page is about
 * ("30" for "at 30", "salary" for "500k salary", "" for a bare figure).
 */
function amountKey(slug: string): { value: number; qualifier: string } | null {
  const toks = amountTokens(slug);
  if (!toks.length) return null;
  if (toks.some((t) => BLOCKED.has(t))) return null;
  let value: number | null = null;
  const used = new Set<number>();
  for (let i = 0; i < toks.length && value === null; i++) {
    const t = toks[i];
    // "500k" / "1.5m" in one token
    const glued = t.match(/^(\d+(?:\.\d+)?)(k|m|mm|b|t)$/);
    if (glued) {
      value = parseFloat(glued[1]) * AMT_MULT[glued[2]];
      used.add(i);
      break;
    }
    const num = /^\d+(?:\.\d+)?$/.test(t) ? parseFloat(t) : WORD_NUM[t];
    if (num === undefined || num === null || Number.isNaN(num)) continue;
    used.add(i);
    let mult = 1;
    for (let j = i + 1; j < Math.min(i + 3, toks.length); j++) {
      const nx = toks[j];
      if (nx === 'a' || nx === 'of') { used.add(j); continue; }
      if (AMT_MULT[nx] !== undefined) { mult = AMT_MULT[nx]; used.add(j); }
      break;
    }
    value = num * mult;
  }
  if (value === null || !Number.isFinite(value) || value < 1000) return null;
  const rest = toks.filter((t, i) => !used.has(i) && !AMT_IGNORE.has(t) && AMT_MULT[t] === undefined);
  const qualifier = [...new Set(rest)].sort().join('-');
  return { value: Math.round(value), qualifier };
}

const amountLabel = (v: number) =>
  v >= 1e9 ? `$${+(v / 1e9).toFixed(2)} billion`
    : v >= 1e6 ? `$${+(v / 1e6).toFixed(2)} million`
      : `$${v.toLocaleString('en-US')}`;




function damerau(a: string, b: string): number {
  const m = a.length, n = b.length;
  if (!m) return n; if (!n) return m;
  const d: number[][] = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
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

function tokensSamePerson(a: string[], b: string[]): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  const tokEq = (x: string, y: string) => {
    if (x === y) return true;
    if (x[0] !== y[0]) return false;
    if (x.startsWith(y) || y.startsWith(x)) return Math.abs(x.length - y.length) <= 2;
    return damerau(x, y) <= 2;
  };
  if (a.every((t, i) => tokEq(t, b[i]))) return true;
  if (a.length === 2) return tokEq(a[0], b[1]) && tokEq(a[1], b[0]);
  return false;
}

const display = (tokens: string[]) =>
  tokens.map((t) => t.charAt(0).toUpperCase() + t.slice(1)).join(' ');
const titleFromSlug = (slug: string) =>
  slug.split('-').filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

// Reject noisy "wrong person" suggestions: self-matches, surname-only or other
// partial names, and titles of films/shows/games rather than people.
function acceptSuggestion(nameTokens: string[], suggestion: string): boolean {
  const s = (suggestion || '').trim();
  if (!s) return false;
  if (/[()\[\]:!?"]|\b(film|movie|series|tv|season|episode|show|game|album|song|band|novel|book|franchise|character)\b/i.test(s)) return false;
  const sTok = s.toLowerCase().replace(/[^a-z\s'-]/g, ' ').split(/\s+/).filter(Boolean);
  if (sTok.length < 2 || sTok.length > 4) return false;
  const nTok = nameTokens.map((t) => t.toLowerCase());
  // self-match (same token multiset, any order)
  const key = (a: string[]) => [...a].sort().join(' ');
  if (key(sTok) === key(nTok)) return false;
  // partial: suggestion is a strict subset of the existing name
  if (sTok.length < nTok.length && sTok.every((t) => nTok.includes(t))) return false;
  // must be about the same person: share at least one token
  if (!sTok.some((t) => nTok.includes(t))) return false;
  return true;
}


// Combine an internal timeout with an optional parent abort signal so the
// worker can kill all outstanding fetches before the edge function hard limit.
async function fetchWithTimeout(url: string, options: RequestInit, timeoutMs: number, parentSignal?: AbortSignal): Promise<Response | null> {
  return new Promise((resolve) => {
    let settled = false;
    const ac = new AbortController();
    const onParentAbort = () => {
      if (settled) return;
      settled = true;
      ac.abort();
      resolve(null);
    };
    if (parentSignal) {
      if (parentSignal.aborted) { onParentAbort(); return; }
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
    const t = setTimeout(() => {
      if (settled) return;
      settled = true;
      ac.abort();
      resolve(null);
    }, timeoutMs);
    fetch(url, { ...options, signal: ac.signal })
      .then((r) => {
        if (settled) return;
        settled = true;
        clearTimeout(t);
        if (parentSignal) parentSignal.removeEventListener('abort', onParentAbort);
        resolve(r);
      })
      .catch(() => {
        if (settled) return;
        settled = true;
        clearTimeout(t);
        if (parentSignal) parentSignal.removeEventListener('abort', onParentAbort);
        resolve(null);
      });
  });
}

async function wikiGet(url: string, signal?: AbortSignal): Promise<any | null> {
  const resp = await fetchWithTimeout(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CineNetWorthBot/1.0)' },
  }, 8000, signal);
  if (!resp) return null;
  try { return await resp.json(); } catch { return null; }
}

// Free encyclopedia check: exact person page, close-spelling person page, or
// unknown. On "unknown" it also returns the person names the encyclopedia
// offered, so the paid stage can tell a near-miss spelling ("Kay Upton" vs
// "Kate Upton") from a name that resembles nothing known.
type WikiVerdict =
  | { kind: 'clean' }
  | { kind: 'misspelling'; suggestion: string }
  | { kind: 'unknown'; persons: string[] };

// Returns null when the encyclopedia could not be reached at all (timeout or
// rate limit). Callers must NOT cache or settle a name on null — that is how
// thousands of real people (Kate Upton, Aaron Rodgers) were wrongly remembered
// as "not a person" and genuine misspellings were wrongly remembered "clean".
async function wikiCheck(nameTokens: string[], signal?: AbortSignal): Promise<WikiVerdict | null> {
  const name = display(nameTokens);
  const sJson = await wikiGet(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(name)}&srlimit=3&format=json&origin=*`, signal);
  if (!sJson) return null;
  const hits: Array<{ title: string }> = sJson?.query?.search || [];
  const cands = hits.map((h) => (h.title || '').trim()).filter((t) => t && !/^(list of|index of)/i.test(t)).slice(0, 3);
  if (!cands.length) return { kind: 'unknown', persons: [] };
  const eJson = await wikiGet(`https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&exintro=1&exlimit=max&redirects=1&titles=${encodeURIComponent(cands.join('|'))}&format=json&origin=*`, signal);
  if (!eJson) return null;
  const pages: any[] = Object.values(eJson?.query?.pages || {});
  const persons: string[] = [];
  for (const p of pages) {
    const ex = String(p?.extract || '');
    const pt = String(p?.title || '').trim();
    if (!ex || ex.length < 120 || !pt) continue;
    // Songs, albums, discographies and films describe a person too ("Bad Guy is
    // a song by American singer Billie Eilish") — they must never stand in for
    // the person's own article.
    if (/\((song|album|film|band|tv series|ep|single|novel|book|video game)\)|discography|filmography/i.test(pt)) continue;
    const looksLikePerson = /\b(born|is an?|was an?)\b/i.test(ex.slice(0, 700))
      && /(actor|actress|singer|rapper|model|director|producer|writer|athlete|player|comedian|dancer|entrepreneur|businessman|businesswoman|youtuber|influencer|presenter|host|musician|songwriter|politician|chef)/i.test(ex.slice(0, 1400));
    if (!looksLikePerson) continue;
    persons.push(pt);
    const ptTokens = pt.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(normTok);
    const keyTokens = nameTokens.map(normTok);
    if (ptTokens.join(' ') === keyTokens.join(' ')) return { kind: 'clean' };
    // Close spelling of the same person => misspelling finding.
    if (tokensSamePerson(keyTokens, ptTokens)) return { kind: 'misspelling', suggestion: pt };
    // A different name: keep reading the remaining entries instead of giving up,
    // so the real biography next to a song page is never skipped.
  }
  return { kind: 'unknown', persons };
}

// Does this exact name belong to a real person? True when the encyclopedia has
// an article (or name list) under this very title, or redirects it to someone as
// a nickname/short form ("Matt Walsh" -> Matthew Walsh). A redirect that only
// fixes spelling ("Anna Farris" -> Anna Faris) does NOT count. Returns null when
// the encyclopedia could not be reached.
const REAL_NAME_CACHE = new Map<string, boolean>();

async function nameIsRealPerson(nameTokens: string[], signal?: AbortSignal): Promise<boolean | null> {
  const name = display(nameTokens);
  const ck = name.toLowerCase();
  if (REAL_NAME_CACHE.has(ck)) return REAL_NAME_CACHE.get(ck)!;
  const j = await wikiGet(`https://en.wikipedia.org/w/api.php?action=query&prop=extracts|pageprops&ppprop=disambiguation&exintro=1&explaintext=1&redirects=1&format=json&origin=*&titles=${encodeURIComponent(name)}`, signal);
  if (!j) return null;
  const q = j?.query || {};
  const redirect = (q.redirects || []).find((r: any) => String(r.from || '').toLowerCase() === ck);
  let res = false;
  if (redirect) {
    const to = String(redirect.to || '');
    const a = ck.split(/\s+/);
    const b = to.toLowerCase().split(/\s+/);
    let spellingFix = false;
    if (a.length === b.length) {
      for (let i = 0; i < a.length; i++) {
        if (a[i] === b[i]) continue;
        if (a[i].startsWith(b[i]) || b[i].startsWith(a[i])) continue;  // Matt/Matthew
        if (damerau(a[i], b[i]) <= 2) { spellingFix = true; break; }   // Farris/Faris
      }
    }
    res = !spellingFix;
  } else {
    for (const p of Object.values(q.pages || {}) as any[]) {
      const pt = String(p?.title || '').trim();
      if (!pt || p?.missing !== undefined) continue;
      if (pt.toLowerCase() !== ck) continue;
      const ex = String(p?.extract || '');
      const disamb = !!p?.pageprops?.disambiguation;
      if (disamb || /(may|can) refer to|is a (male|female)?\s*(given )?name|is a surname/i.test(ex.slice(0, 500))
          || /\b(born|actor|actress|singer|rapper|songwriter|comedian|politician|businessman|businesswoman|entrepreneur|author|writer|director|producer|athlete|player|boxer|model|musician|journalist|youtuber|chef|host)\b/i.test(ex.slice(0, 800))) {
        res = true;
      }
    }
  }
  REAL_NAME_CACHE.set(ck, res);
  return res;
}


// One word of a name is a plausible mistyping of another word. Ordinary case:
// at most 2 edits apart ("Uptn" -> "Upton"). A 3-edit gap is allowed ONLY for a
// short first name (see givenNameTypo), because surnames that are 3-4 edits
// apart are usually two different people ("Sandler"/"Saleh", "Brown"/"Boone").
function plausibleTypo(a: string, b: string): boolean {
  if (!a || !b || a === b) return false;
  if (a.length < 3 || b.length < 3) return false;
  // Different first letter => different name, not a mistyping
  // ("Hogan"/"Logan", "Ross"/"Foss").
  if (a[0] !== b[0]) return false;
  const d = damerau(a, b);
  return d >= 1 && d <= 2;
}

// First-name-only widening: "key" -> "kate". Same first letter, both short,
// at most 3 edits, and at least half the letters shared.
function givenNameTypo(a: string, b: string): boolean {
  if (!a || !b || a === b) return false;
  if (a.length < 3 || b.length < 3) return false;
  if (a.length > 6 || b.length > 6) return false;
  if (a[0] !== b[0]) return false;
  const d = damerau(a, b);
  if (d < 1 || d > 3) return false;
  if (d <= 2) return true;
  const setB = new Set(b.split(''));
  const shared = [...new Set(a.split(''))].filter((c) => setB.has(c)).length;
  return shared / Math.max(a.length, b.length) >= 0.5;
}


// A name is worth paying for only when it looks like a genuine attempt at a
// real person: one part of it is a near-miss of a known person's name, with the
// remaining parts matching. "Kay Upton" -> Kate Upton qualifies; an obscure but
// correctly spelled name resembling nothing does not.
function looksMisspelled(nameTokens: string[], persons: string[]): boolean {
  const key = nameTokens.map(normTok).filter(Boolean);
  if (key.length < 2) return false;
  for (const p of persons) {
    const cand = p.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(normTok).filter(Boolean);
    if (!cand.length || Math.abs(cand.length - key.length) > 1) continue;
    const shared = key.filter((t) => cand.includes(t));
    const leftKey = key.filter((t) => !cand.includes(t));
    const leftCand = cand.filter((t) => !key.includes(t));
    if (!shared.length || leftKey.length !== 1 || leftCand.length !== 1) continue;
    const firstNameOnly = key[0] === leftKey[0] && cand[0] === leftCand[0];
    if (plausibleTypo(leftKey[0], leftCand[0])) return true;
    if (firstNameOnly && givenNameTypo(leftKey[0], leftCand[0])) return true;

  }
  return false;
}


// Group key used by the grouping pass: distinct, filler-free tokens, sorted.
function groupKeyOf(name: string): string {
  const toks = (name || '').toLowerCase().split(/[^a-z0-9]+/i).map(normTok)
    .filter((t) => t && !isNoiseTok(t) && !BLOCKED.has(t));
  return [...new Set(toks)].sort().join(' ');
}

// Bulk encyclopedia check: up to WIKI_BULK names resolved in ONE request via
// titles=A|B|C (with redirects). Names it cannot settle fall through to the
// per-name search path. This is the main speed win — 40 names, 1 request.
type BulkVerdict = { kind: 'clean' } | { kind: 'misspelling'; suggestion: string };
async function wikiBulkExact(keys: string[], signal?: AbortSignal): Promise<Map<string, BulkVerdict>> {
  const out = new Map<string, BulkVerdict>();
  for (let i = 0; i < keys.length; i += WIKI_BULK) {
    if (signal?.aborted) break;
    const chunk = keys.slice(i, i + WIKI_BULK);
    const titles = chunk.map((k) => display(k.split(' ')));
    const url = `https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&exintro=1&exlimit=max&redirects=1&format=json&origin=*&titles=${encodeURIComponent(titles.join('|'))}`;
    let j: any = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt > 0) await new Promise((r) => setTimeout(r, 500 * attempt));
      j = await wikiGet(url, signal);
      if (j && j.query && j.query.pages) break;
      console.log('wikiBulkExact retry', attempt + 1, 'for chunk', titles[0], '...');
    }
    if (!j || !j.query || !j.query.pages) {
      console.log('wikiBulkExact failed for chunk', titles[0], '...');
      continue; // do NOT cache these keys as 'none'; caller will fall back
    }
    const pages: any[] = Object.values(j.query.pages || {});
    const resolved: { key: string; title: string }[] = [];
    for (const p of pages) {
      const ex = String(p?.extract || '');
      const pt = String(p?.title || '').trim();
      if (!pt || !ex || ex.length < 120) continue;
      const looksLikePerson = /\b(born|is an?|was an?)\b/i.test(ex.slice(0, 700))
        && /(actor|actress|singer|rapper|model|director|producer|writer|athlete|player|comedian|dancer|entrepreneur|businessman|businesswoman|youtuber|influencer|presenter|host|musician|songwriter|politician|chef)/i.test(ex.slice(0, 1400));
      if (!looksLikePerson) continue;
      resolved.push({ key: pt.toLowerCase().split(/[^a-z0-9]+/i).filter(Boolean).map(normTok).join(' '), title: pt });
    }
    for (const k of chunk) {
      const exact = resolved.find((r) => r.key === k);
      if (exact) { out.set(k, { kind: 'clean' }); continue; }
      const near = resolved.find((r) => tokensSamePerson(k.split(' '), r.key.split(' ')));
      if (near) out.set(k, { kind: 'misspelling', suggestion: near.title });
    }
  }
  return out;
}

// Stage-name / nickname resolution (free): "2pac" redirects to "Tupac Shakur",
// so both sets of posts belong to one person group. Uses the redirect map the
// encyclopedia returns, and only accepts person pages with a fuller name.
async function wikiBulkAlias(
  keys: string[],
  signal?: AbortSignal,
): Promise<Map<string, { key: string; name: string }>> {
  const out = new Map<string, { key: string; name: string }>();
  for (let i = 0; i < keys.length; i += WIKI_BULK) {
    if (signal?.aborted) break;
    const chunk = keys.slice(i, i + WIKI_BULK);
    const byTitle = new Map<string, string>(); // requested title -> our key
    for (const k of chunk) byTitle.set(display(k.split(' ')), k);
    const url = `https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&exintro=1&exlimit=max&redirects=1&format=json&origin=*&titles=${encodeURIComponent([...byTitle.keys()].join('|'))}`;
    let j = await wikiGet(url, signal);
    if (!j?.query && !signal?.aborted) {
      await new Promise((r) => setTimeout(r, 1200));
      j = await wikiGet(url, signal);
    }
    if (!j?.query) continue;
    // requested title -> final page title, via normalisation + redirects
    const hop = new Map<string, string>();
    for (const n of (j.query.normalized || []) as any[]) hop.set(String(n.from), String(n.to));
    const finalOf = (t: string) => {
      let cur = hop.get(t) || t;
      for (const r of (j.query.redirects || []) as any[]) {
        if (String(r.from) === cur) { cur = String(r.to); break; }
      }
      return cur;
    };
    const pages = new Map<string, string>(); // title -> extract
    for (const p of Object.values(j.query.pages || {}) as any[]) {
      if (p?.title) pages.set(String(p.title), String(p.extract || ''));
    }
    for (const [reqTitle, key] of byTitle) {
      const finalTitle = finalOf(reqTitle);
      if (!finalTitle || finalTitle === reqTitle) continue;
      // Never link to a list/disambiguation page — those are not one person.
      if (/[(),:]|^List of /i.test(finalTitle)) continue;
      const ex = pages.get(finalTitle) || '';
      if (ex.length < 120) continue;
      const looksLikePerson = /\b(born|is an?|was an?)\b/i.test(ex.slice(0, 700))
        && /(actor|actress|singer|rapper|model|director|producer|writer|athlete|player|comedian|dancer|entrepreneur|businessman|businesswoman|youtuber|influencer|presenter|host|musician|songwriter|politician|chef)/i.test(ex.slice(0, 1400));
      if (!looksLikePerson) continue;
      const ckey = finalTitle.toLowerCase().split(/[^a-z0-9]+/i).filter(Boolean).map(normTok)
        .filter((t) => t && !isNoiseTok(t)).sort().join(' ');
      if (!ckey || ckey === key || !ckey.includes(' ')) continue;
      out.set(key, { key: ckey, name: finalTitle });
    }
  }
  return out;
}


// Paid Searlo consensus check (name only, never "net worth"). Returns the
// dominant person only when they share a token with the typed name, dominate
// the results across domains, and are confirmed by an encyclopedia page.
async function searloConsensus(nameTokens: string[], signal?: AbortSignal): Promise<{ suggestion: string; evidence: string } | { error: string } | null> {
  const name = display(nameTokens);
  const liteKey = Deno.env.get('LITESCRAPE_API_KEY');
  const searloKey = Deno.env.get('SEARLO_API_KEY');
  if (!liteKey && !searloKey) return { error: 'no_search_api_key' };

  const url = liteKey
    ? `https://api.litescrape.com/api/google/search?q=${encodeURIComponent(name)}&hl=en&gl=us&num=10&device=desktop`
    : `https://api.searlo.tech/api/v1/search/web?q=${encodeURIComponent(name)}&limit=10&gl=us&safe=off`;
  const headers: Record<string, string> = liteKey
    ? { Authorization: `Bearer ${liteKey}`, Accept: 'application/json' }
    : { 'x-api-key': searloKey as string, Accept: 'application/json' };

  let resp: Response | null = null;
  try {
    resp = await fetchWithTimeout(url, { headers }, 26000, signal);
  } catch (e) { return { error: `searlo_error_${(e as Error)?.message || e}` }; }
  // Only a hard payment error stops the run. A 403 is usually a transient
  // block/throttle from the search provider, so treat it as a retryable error.
  if (resp?.status === 402) return { error: 'search_credits_exhausted' };
  if (resp?.status === 403) return { error: `${liteKey ? 'litescrape' : 'searlo'}_http_403` };
  if (!resp) return { error: 'searlo_timeout' };
  if (!resp.ok) return { error: `searlo_http_${resp.status}` };
  let data: any = null;
  try { data = await resp.json(); } catch { return null; }

  const pools = [data?.organic_results, data?.items, data?.results, data?.organic,
    data?.data?.items, data?.data?.results, data?.data?.organic];
  const items: any[] = (pools.find((p) => Array.isArray(p) && p.length) || []) as any[];
  // Google's own knowledge panel is the strongest single signal for "who did
  // you mean" — count it like a well-sourced result rather than one snippet.
  const kgTitle = String(data?.knowledge_graph?.title || '').trim();
  if (items.length < 4 && !kgTitle) return null;

  const STOP = new Set([...FILLER, 'who', 'how', 'much', 'what', 'did', 'does', 'news', 'latest', 'update',
    '2023', '2024', '2025', '2026', 'american', 'british', 'canadian']);
  const typedTokens = new Set(nameTokens.map(normTok).filter((x) => x && !STOP.has(x)));
  const stats = new Map<string, { display: string; docs: number; domains: Set<string> }>();
  // Non-backtracking name extraction; capped text to avoid pathological inputs.
  function extractNames(text: string): Array<{ cand: string; key: string }> {
    const out: Array<{ cand: string; key: string }> = [];
    const seen = new Set<string>();
    const words = text.slice(0, 2500).split(/\s+/);
    for (let i = 0; i < words.length - 1; i++) {
      const w1 = words[i].replace(/[^A-Za-zÀ-ÿ'’-]/g, '');
      if (!/^[A-ZÀ-Þ][a-zà-ÿ'’-]{1,20}$/.test(w1)) continue;
      for (let len = 2; len <= 3 && i + len - 1 < words.length; len++) {
        const seq = [w1];
        let ok = true;
        for (let j = 1; j < len; j++) {
          const w = words[i + j].replace(/[^A-Za-zÀ-ÿ'’-]/g, '');
          if (!/^[A-ZÀ-Þ][a-zà-ÿ'’-]{1,20}$/.test(w)) { ok = false; break; }
          seq.push(w);
        }
        if (!ok) break;
        const cand = seq.join(' ');
        const key = seq.map(normTok).join(' ');
        if (!key || seen.has(key)) continue;
        seen.add(key);
        out.push({ cand, key });
      }
    }
    return out;
  }
  for (const it of items.slice(0, 10)) {
    const text = `${String(it?.title || '').slice(0, 500)} ${String(it?.snippet || it?.description || '').slice(0, 1000)}`;
    let host = '';
    try { host = new URL(it?.link || it?.url || '').hostname.replace(/^www\./, ''); } catch { /* ignore */ }
    const seenInDoc = new Set<string>();
    for (const { cand, key } of extractNames(text)) {
      const words = cand.split(/\s+/);
      if (words.some((w) => STOP.has(normTok(w)) || normTok(w).length < 2)) continue;
      if (key === [...typedTokens].join(' ')) continue;
      if (seenInDoc.has(key)) continue;
      seenInDoc.add(key);
      const s = stats.get(key) || { display: cand, docs: 0, domains: new Set<string>() };
      s.docs++;
      if (host) s.domains.add(host);
      stats.set(key, s);
    }
  }
  if (kgTitle) {
    const kgWords = kgTitle.split(/\s+/).filter(Boolean);
    if (kgWords.length >= 2 && kgWords.length <= 3) {
      const kgKey = kgWords.map(normTok).join(' ');
      if (kgKey !== [...typedTokens].join(' ')) {
        const s0 = stats.get(kgKey) || { display: kgTitle, docs: 0, domains: new Set<string>() };
        s0.docs += 4;
        s0.domains.add('google-knowledge-panel');
        s0.domains.add('google-kg-2');
        s0.domains.add('google-kg-3');
        stats.set(kgKey, s0);
      }
    }
  }
  if (!stats.size) return null;
  const ranked = [...stats.entries()].sort((a, b) => b[1].docs - a[1].docs || b[1].domains.size - a[1].domains.size);
  const [candKey, cand] = ranked[0];
  const runnerUp = ranked[1];
  const totalDocs = Math.min(items.length, 10);
  const sharesToken = candKey.split(' ').some((x) => typedTokens.has(x));
  const dominant = cand.docs >= Math.max(3, Math.ceil(totalDocs * 0.5))
    && cand.domains.size >= 3
    && (!runnerUp || cand.docs >= runnerUp[1].docs + 2);
  if (!sharesToken || !dominant) return null;

  // Reject non-person suggestions: titles that look like products, games, shows,
  // or any other work rather than a human name.
  const NON_PERSON = /\b(game|card game|hunter|hunts|adventures|adventure|show|series|movie|film|tour|company|school|university|album|band|book|podcast|season|episode|channel|network|magazine|app|sport|sports|league|team|match|event|festival|award|trophy|car|brand|product|restaurant|hotel|place|city|country|state|park|mountain|river|building|toy|doll|board|console|video|online|multiplayer|single-player|role-playing|fps|rpg|mmo|strategy|puzzle|racing|shooter|simulation|action)\b/i;
  const looksLikeTitle = (t: string) => /[():\-0-9]/.test(t) || NON_PERSON.test(t);
  if (looksLikeTitle(cand.display) || (kgTitle && normTok(kgTitle) !== candKey)) return null;
  // If the top candidate is exactly the typed name, no correction is needed.
  if (candKey === [...typedTokens].join(' ')) return null;

  // Confirm the winner is a real person.
  const sJson = await wikiGet(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(cand.display)}&srlimit=3&format=json&origin=*`, signal);
  const hits: Array<{ title: string }> = sJson?.query?.search || [];
  const pageCands = hits.map((h) => (h.title || '').trim()).filter((x) => x && !/^(list of|index of)/i.test(x) && !looksLikeTitle(x)).slice(0, 2);
  if (!pageCands.length) return null;
  const eJson = await wikiGet(`https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&exintro=1&exlimit=max&redirects=1&titles=${encodeURIComponent(pageCands.join('|'))}&format=json&origin=*`, signal);
  const pages: any[] = Object.values(eJson?.query?.pages || {});
  for (const p of pages) {
    const ex = String(p?.extract || '');
    const pt = String(p?.title || '').trim();
    if (!ex || ex.length < 120 || !pt || looksLikeTitle(pt)) continue;
    const looksLikePerson = /\b(born|is an?|was an?)\b/i.test(ex.slice(0, 700))
      && /(actor|actress|singer|rapper|musician|songwriter|director|producer|writer|author|comedian|host|presenter|model|athlete|player|coach|manager|agent|lawyer|doctor|politician|businessman|businesswoman|entrepreneur|influencer|youtuber|content creator|streamer|journalist|reporter|anchor|chef|scientist|engineer|teacher|professor|researcher|pilot|soldier|officer|detective|artist|painter|designer|photographer|dancer|choreographer|personality|spokesperson|activist|philanthropist|investor|banker|trader|consultant|analyst|advisor|realtor|broker|salesperson|nurse|therapist|psychologist|counselor|social worker|minister|pastor|rabbi|priest|bishop|imam|monk|nun|pornographic actor|pornographic actress|adult film actor|adult film actress|escort|webcam model|OnlyFans|stunt performer|voice actor|voice actress|fashion designer|makeup artist|hair stylist|film editor|cinematographer|screenwriter|novelist|poet|playwright|composer|conductor|dj|vlogger|blogger|podcaster|radio host|television host|talk show host|news anchor|correspondent|columnist|editor|publisher|explorer|astronaut|diver|surfer|skier|climber|cyclist|racer|driver|gamer|esports|tiktok|instagram|snapchat|x\.com|twitch|kick|onlyfans|fansly|patron|substack|medium|beauty pageant|pageant|wrestler|boxer|fighter|golfer|tennis player|basketball player|footballer|baseball player|soccer player|swimmer|olympian|gymnast|runner|member|teammate|captain|referee|official|judge|broadcaster|play-by-play|commentator|pundit|panelist|moderator|interviewer|contestant|reality show|reality tv|reality television|reality star|reality personality|cast member|housemate|bachelor|bachelorette|love island|big brother|dancing with the stars|the amazing race|american idol|the voice|x factor|got talent|masterchef|top chef|hell's kitchen|event planner|wedding planner|coordinator|stylist|esthetician|aesthetician|cosmetologist|barber|salon|spa|tattoo|piercing|lash|brow|facial|skincare|dermatologist|plastic surgeon|dentist|orthodontist|pharmacist|optometrist|ophthalmologist|audiologist|speech therapist|occupational therapist|physical therapist|dietitian|nutritionist|naturopath|acupuncturist|chiropractor|osteopath|massage|reflexology|reiki|comedian|stand-up|improv|cartoonist|animator|comic|voice dub|parody|spoof|illusionist|mentalist|hypnotist|magician|performer|entertainer|show|act|concert|tour|festival|theater|theatre|broadway|west end|off-broadway|band|group|duo|trio|quartet|ensemble|orchestra|choir|chorus|opera|musical|residency|vegas|las vegas|atlantic city|university|college|institute|academy|school|studio|lab|workshop|company|troupe|ensemble|crew|team|squad|agency|bureau|firm|practice|partnership|llp|llc|inc|ltd|plc|gmbh|sarl|sa|spa|bv|nv|pty|ab|oy|kg|kft|zrt|rt|se|aps|ivs|as|asa|ltda|sac|srl|snc|scs|scop|sca|sarl|eurl|sasu|scs|sca|sa|sas|sasu|scop|sca|sc|S\.p\.A|B\.V|N\.V|P\.T\.Y|A\.B|A\/S|K\/S|I\/S|ApS|Oy|Kft|Zrt|Rt|SE|Aps|IVS|AS|ASA|Ltda|SAC|SRL|SNC|SCS|SCOP|SCA|SARL|EURL|SASU|SCS|SCA|SA|SAS|SASU|SCOP|SCA|SC)\b/i.test(ex.slice(0, 1400));
    if (!looksLikePerson) continue;
    const leadNorm = new Set(ex.slice(0, 1200).split(/[^A-Za-zÀ-ɏ'’-]+/).filter(Boolean).map(normTok));
    if (candKey.split(' ').every((w) => leadNorm.has(w))) {
      return { suggestion: pt, evidence: `Search consensus: ${cand.docs}/${totalDocs} results across ${cand.domains.size} domains; confirmed by Wikipedia page "${pt}"` };
    }
  }
  return null;
}

type Member = { slug: string; id: number | null; status: string | null };
type Group = { k: string; s: Member[] };

// Topic pages ("top 10 richest actors", "formula 1 drivers") are not people —
// they must never reach an encyclopedia or a paid search.
const NON_PERSON = new Set([
  'top', 'richest', 'poorest', 'list', 'ranking', 'ranked', 'best', 'worst', 'players',
  'drivers', 'stars', 'celebrities', 'celebs', 'people', 'youtubers', 'streamers',
  'rappers', 'singers', 'actors', 'actresses', 'athletes', 'billionaires', 'millionaires',
  'families', 'companies', 'brands', 'teams', 'cast', 'members', 'winners', 'formula',
  'tank', 'shark', 'season', 'episode', 'show', 'series', 'movie', 'movies', 'film',
  'films', 'songs', 'album', 'albums', 'quotes', 'facts', 'tips', 'guide', 'review',
  'vs', 'compared', 'comparison', 'how', 'why', 'what', 'when', 'where', 'who',
  'schedule', 'lockdown', 'percent', 'per', 'million', 'billion', 'dollar', 'dollars',
]);

function isPersonLike(tokens: string[]): boolean {
  if (tokens.length < 2 || tokens.length > 4) return false;
  for (const t of tokens) {
    if (!/^[a-z]{2,}$/.test(t)) return false;   // digits or single letters → not a name
    if (NON_PERSON.has(t)) return false;
  }
  return true;
}


serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );
  let body: Record<string, unknown> = {};

  try {
    body = await req.json().catch(() => ({}));
    const action = String(body?.action || '');

    // ---- status -----------------------------------------------------------
    if (action === 'status') {
      const { data: job } = await supabase.from('name_audit_jobs').select('*').eq('id', body.jobId).maybeSingle();
      return json({ job });
    }

    // ---- probe: measure how many searches the key allows at once ------------
    if (action === 'probe') {
      const key = Deno.env.get('LITESCRAPE_API_KEY');
      if (!key) return json({ error: 'LITESCRAPE_API_KEY missing' }, 400);
      const conc = Math.max(1, Math.min(12, Number(body?.concurrency ?? 1)));
      const names: string[] = Array.isArray(body?.names) && body.names.length
        ? body.names.slice(0, 12)
        : ['gal bardot', 'eddie glanville', 'sidney sweeney', 'dwane johnson'];
      const call = async (q: string) => {
        const t0 = Date.now();
        const r = await fetch(
          `https://api.litescrape.com/api/google/search?q=${encodeURIComponent(q)}&hl=en&gl=us&num=10&device=desktop`,
          { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' } },
        );
        const txt = await r.text();
        let kg = '', organic = 0;
        try {
          const d = JSON.parse(txt);
          kg = String(d?.knowledge_graph?.title || '');
          organic = Array.isArray(d?.organic_results) ? d.organic_results.length : 0;
        } catch { /* keep raw */ }
        return { q, status: r.status, ms: Date.now() - t0, kg, organic, body: r.ok ? undefined : txt.slice(0, 300) };
      };
      const out: any[] = [];
      for (let i = 0; i < names.length; i += conc) {
        out.push(...await Promise.all(names.slice(i, i + conc).map(call)));
      }
      return json({ concurrency: conc, results: out });
    }


    if (action === 'start' || action === 'active_start') {
      const siteId = String(body?.siteId || '');
      if (!siteId) return json({ error: 'siteId required' }, 400);
      // Validate the caller owns the site.
      const authHeader = req.headers.get('Authorization') || '';
      const userClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!,
        { global: { headers: { Authorization: authHeader } } });
      const { data: { user } } = await userClient.auth.getUser();
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const { data: site } = await supabase.from('wordpress_sites').select('*').eq('id', siteId).maybeSingle();
      if (!site) return json({ error: 'Site not found' }, 404);
      const ownerId = site.user_id || user.id;

      const { data: existing } = await supabase.from('name_audit_jobs').select('*')
        .eq('site_id', siteId).in('status', ['pending', 'running', 'paused'])
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (existing) return json({ job: existing, resumed: true });

      const { data: job, error } = await supabase.from('name_audit_jobs')
        .insert({ user_id: ownerId, site_id: siteId, status: 'pending', stage: action === 'active_start' ? 'active_inventory' : 'grouping' })
        .select().single();
      if (error) return json({ error: error.message }, 500);
      await invokeWorker(job.id);
      return json({ job });
    }

    // ---- regroup: free re-match of every post with the current rules --------
    // Archives the active run (its findings and CSV stay readable) and starts a
    // fresh grouping pass over all posts. No paid searches are used for
    // grouping; the checking stage that follows reuses remembered answers.
    if (action === 'regroup') {
      const siteId = String(body?.siteId || '');
      if (!siteId) return json({ error: 'siteId required' }, 400);
      const { data: site } = await supabase.from('wordpress_sites').select('id, user_id').eq('id', siteId).maybeSingle();
      if (!site) return json({ error: 'Site not found' }, 404);

      const { data: active } = await supabase.from('name_audit_jobs').select('id, user_id')
        .eq('site_id', siteId).in('status', ['pending', 'running', 'paused'])
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (active) {
        await supabase.from('name_audit_jobs')
          .update({ status: 'done', stage: 'done', worker_token: null, lease_expires_at: null })
          .eq('id', active.id);
      }

      const { data: job, error } = await supabase.from('name_audit_jobs')
        .insert({ user_id: active?.user_id || site.user_id, site_id: siteId, status: 'pending', stage: 'grouping' })
        .select().single();
      if (error) return json({ error: error.message }, 500);
      await invokeWorker(job.id);
      return json({ job, regrouped: true });
    }

    // ---- pause / resume ----------------------------------------------------
    if (action === 'pause' || action === 'resume') {
      const { data: job } = await supabase.from('name_audit_jobs').select('*').eq('id', body.jobId).maybeSingle();
      if (!job) return json({ error: 'Job not found' }, 404);
      if (action === 'pause') {
        await supabase.from('name_audit_jobs').update({ status: 'paused' }).eq('id', job.id);
      } else {
        // Optional paid-first switch: remaining names skip the slow free
        // encyclopedia stages and go straight to the paid consensus check.
        const groupsMeta = { ...((job.groups as any) || {}) };
        if (body.paidFirst === true) groupsMeta.paidFirst = true;
        if (body.paidFirst === false) delete groupsMeta.paidFirst;
        await supabase.from('name_audit_jobs').update({
          status: 'pending', error: null, worker_token: null, lease_expires_at: null,
          ...(typeof body.paidFirst === 'boolean' ? { groups: groupsMeta } : {}),
        }).eq('id', job.id);
        const fan = job.stage === 'checking' ? WORKER_FANOUT : 1;
        for (let i = 0; i < fan; i++) await invokeWorker(job.id);
      }
      const { data: updated } = await supabase.from('name_audit_jobs').select('*').eq('id', job.id).single();
      return json({ job: updated });
    }

    // ---- work (self-invoked) ----------------------------------------------
    // Grouping runs single-file behind a lease. Checking runs in parallel:
    // each worker claims its own block of names (FOR UPDATE SKIP LOCKED), so
    // many workers never overlap or overwrite each other's progress.
    if (action === 'work') {
      const { data: job } = await supabase.from('name_audit_jobs').select('*').eq('id', body.jobId).maybeSingle();
      if (!job) return json({ error: 'Job not found' }, 404);
      if (job.status === 'paused' || job.status === 'done') return json({ ok: true, stopped: job.status });
      const now = Date.now();
      const parallelStage = job.stage === 'checking';
      if (!parallelStage) {
        const leaseActive = job.lease_expires_at && new Date(job.lease_expires_at).getTime() > now;
        if (leaseActive && job.worker_token && job.worker_token !== body.token) {
          return json({ ok: true, busy: true });
        }
      }
      const token = crypto.randomUUID();
      await supabase.from('name_audit_jobs').update({
        status: 'running',
        error: null,
        ...(parallelStage ? {} : { worker_token: token }),
        lease_expires_at: new Date(now + LEASE_MS).toISOString(),
        heartbeat_at: new Date(now).toISOString(),
      }).eq('id', job.id);

      const started = Date.now();
      const { data: site } = await supabase.from('wordpress_sites').select('*').eq('id', job.site_id).single();
      const siteUrl = (site?.site_url || '').replace(/\/+$/, '');
      const postUrl = (slug: string, id: number | null) =>
        id ? `${siteUrl}/?p=${id}` : `${siteUrl}/${slug}/`;
      const heartbeat = () => {
        const q = supabase.from('name_audit_jobs')
          .update({ heartbeat_at: new Date().toISOString(), lease_expires_at: new Date(Date.now() + LEASE_MS).toISOString() })
          .eq('id', job.id);
        return parallelStage ? q : q.eq('worker_token', token);
      };


      // Global worker signal: aborts all outstanding fetches before the edge
      // function's hard 50s limit, so we can always save progress and hand off.
      const workerCtl = new AbortController();
      const workerAbort = workerCtl.signal;
      setTimeout(() => workerCtl.abort(), WORKER_MAX_MS);

      if (job.stage === 'active_inventory') {
        let page = Number((job.groups as any)?.inventoryPage || 1), loaded = job.total_slugs || 0;
        let done = false;
        while (Date.now() - started < 20000) {
          const auth = 'Basic ' + btoa(`${site?.username}:${site?.application_password}`);
          const inventory = await fetchActivePage(siteUrl, auth, page);
          const rows = inventory.posts.map((p) => ({ job_id: job.id, slug: p.slug, wp_post_id: p.id, status: p.status, person_key: personKey(p.slug).sort().join(' ') }));
          if (rows.length) {
            const { error } = await supabase.from('name_audit_slug_keys').upsert(rows, { onConflict: 'job_id,slug' });
            if (error) throw error;
          }
          loaded += rows.length; page++; done = inventory.done;
          const { error } = await supabase.from('name_audit_jobs').update({ total_slugs: loaded, stage: done ? 'grouping' : 'active_inventory', groups: { inventoryPage: page, afterSlug: done ? '\uffff' : null, allowedStatuses: ['publish', 'future'] } }).eq('id', job.id);
          if (error) throw error;
          await heartbeat();
          if (done) break;
        }
        await invokeWorker(job.id, token);
        return json({ ok: true, loaded, stage: done ? 'grouping' : 'active_inventory' });
      }

      // ===== Stage A: grouping, chunked in the database (no CPU blowup) =====
      if (job.stage === 'grouping' || job.stage === 'linking') {
        let after: string | null = (job.groups as any)?.afterSlug ?? null;
        let loaded = job.total_slugs || 0;
        while (after !== '\uffff') {
          const { data: chunk, error: cErr } = await supabase.rpc('name_audit_group_chunk', {
            p_job_id: job.id, p_site_id: job.site_id, p_after_slug: after, p_limit: 4000,
          });
          if (cErr) throw new Error(`grouping chunk: ${cErr.message}`);
          const c = (chunk || {}) as { inserted: number; last_slug: string | null };
          if (!c.last_slug) break;
          loaded += c.inserted || 0;
          after = c.last_slug;
          await supabase.from('name_audit_jobs')
            .update({ total_slugs: loaded, groups: { afterSlug: after } }).eq('id', job.id);
          await heartbeat();
          if (Date.now() - started > TIME_BUDGET_MS) {
            await invokeWorker(job.id, token);
            return json({ ok: true, handedOff: 'grouping', loaded });
          }
        }
        // Phase 2: build the name queue in cursor chunks.
        const cur = (job.groups || {}) as any;
        let nameCursor: string | null = cur.afterKey ?? null;
        let nextIdx: number = cur.nextIdx ?? 0;

        // Phase 1b: couple pages ("Kurt Russell Goldie Hawn Net Worth") where
        // both people already have their own post. Reported separately and
        // taken out of grouping so nothing is ever merged into them.
        let coupleSlug: string | null = cur.coupleSlug ?? null;
        let coupleMarked: number = Number(cur.coupleMarked || 0);
        let coupleLimit: number = Number(cur.coupleLimit || COUPLE_LIMIT_START);
        while (coupleSlug !== 'done') {
          const { data: cp, error: cpErr } = await supabase.rpc('name_audit_mark_couples', {
            p_job_id: job.id, p_site_id: job.site_id, p_site_url: siteUrl,
            p_after_slug: coupleSlug, p_limit: coupleLimit,
          });
          if (cpErr) {
            const smaller = isStatementTimeout(cpErr.message) ? shrinkCoupleLimit(coupleLimit) : null;
            if (smaller === null) throw new Error(`couples chunk: ${cpErr.message}`);
            coupleLimit = smaller;
            await supabase.from('name_audit_jobs').update({ groups: { ...cur, afterSlug: after, coupleSlug, coupleMarked, coupleLimit } }).eq('id', job.id);
            continue;
          }
          const cpr = (cp || {}) as { marked: number; last_slug: string | null };
          if (!cpr.last_slug) { coupleSlug = 'done'; }
          else { coupleMarked += cpr.marked || 0; coupleSlug = cpr.last_slug; }
          await supabase.from('name_audit_jobs').update({
            groups: { ...cur, afterSlug: after, coupleSlug, coupleMarked, coupleLimit },
          }).eq('id', job.id);
          await heartbeat();
          if (coupleSlug !== 'done' && Date.now() - started > TIME_BUDGET_MS) {
            await invokeWorker(job.id, token);
            return json({ ok: true, handedOff: 'couples', coupleMarked });
          }
        }

        let queueLimit: number = Number(cur.queueLimit || COUPLE_LIMIT_START);
        for (;;) {
          const { data: nc, error: nErr } = await supabase.rpc('name_audit_names_chunk', {
            p_job_id: job.id, p_after_key: nameCursor, p_start_idx: nextIdx, p_limit: queueLimit,
          });
          if (nErr) {
            const smaller = isStatementTimeout(nErr.message) ? shrinkCoupleLimit(queueLimit) : null;
            if (smaller === null) throw new Error(`queue chunk: ${nErr.message}`);
            queueLimit = smaller;
            await supabase.from('name_audit_jobs').update({ groups: { ...cur, afterSlug: after, coupleSlug, coupleMarked, coupleLimit, queueLimit, afterKey: nameCursor, nextIdx, dupeKey: cur.dupeKey ?? null } }).eq('id', job.id);
            continue;
          }
          const n = (nc || {}) as { inserted: number; last_key: string | null };
          if (!n.last_key) break;
          nextIdx += n.inserted || 0;
          nameCursor = n.last_key;
          await supabase.from('name_audit_jobs').update({
            distinct_names: nextIdx,
            groups: { ...cur, afterSlug: after, coupleSlug, coupleMarked, coupleLimit, queueLimit, afterKey: nameCursor, nextIdx, dupeKey: cur.dupeKey ?? null },
          }).eq('id', job.id);
          await heartbeat();

          if (Date.now() - started > TIME_BUDGET_MS) {
            await invokeWorker(job.id, token);
            return json({ ok: true, handedOff: 'queue', names: nextIdx });
          }
        }

        // Phase 2b: link stage names / nicknames to the real name (free).
        let canonLimit: number = Number(cur.canonLimit || 200);
        const state = () => ({
          afterSlug: after, afterKey: nameCursor, nextIdx, coupleSlug, coupleMarked,
          amountSlug, amountMarked, amountNearDone,
          aliasKey, poolKey, poolDone, canonKey, canonLimit, fuzzyKey, collapsed,
          verified, unmerged, verifyKey, verifyMerged, dupeKey: dupeCursorRef.v,
        });
        let amountSlug: string | null = cur.amountSlug ?? null;
        let amountMarked: number = Number(cur.amountMarked || 0);
        let amountNearDone: boolean = cur.amountNearDone ?? false;

        let aliasKey: string | null = cur.aliasKey ?? null;
        let poolKey: string | null = cur.poolKey ?? null;
        let poolDone: boolean = cur.poolDone ?? false;
        let canonKey: string | null = cur.canonKey ?? null;
        let fuzzyKey: string | null = cur.fuzzyKey ?? null;
        let collapsed: boolean = cur.collapsed ?? false;
        let verified: boolean = cur.verified ?? false;
        let unmerged: number = cur.unmerged ?? 0;
        let verifyKey: string | null = cur.verifyKey ?? null;
        let verifyMerged: number = Number(cur.verifyMerged || 0);
        const dupeCursorRef = { v: (cur.dupeKey ?? null) as string | null };

        if (job.stage !== 'linking') {
          await supabase.from('name_audit_jobs').update({ stage: 'linking' }).eq('id', job.id);
        }
        while (aliasKey !== 'done') {
          const { data: sk, error: sErr } = await supabase.rpc('name_audit_single_token_keys', {
            p_job_id: job.id, p_after_key: aliasKey, p_limit: 200,
          });
          if (sErr) throw new Error(`alias keys: ${sErr.message}`);
          const keys = ((sk || []) as any[]).map((r) => String(r.person_key)).filter(Boolean);
          if (!keys.length) { aliasKey = 'done'; break; }
          const aliases = await wikiBulkAlias(keys, workerAbort);
          if (aliases.size) {
            await supabase.from('name_audit_aliases').upsert(
              [...aliases.entries()].map(([k, v]) => ({
                job_id: job.id, person_key: k, canonical_key: v.key, canonical_name: v.name,
              })),
              { onConflict: 'job_id,person_key' },
            );
          }
          aliasKey = keys[keys.length - 1];
          await supabase.from('name_audit_jobs').update({ groups: state() }).eq('id', job.id);
          await heartbeat();
          if (Date.now() - started > TIME_BUDGET_MS || workerAbort.aborted) {
            await invokeWorker(job.id, token);
            return json({ ok: true, handedOff: 'aliasing', aliasKey });
          }
        }

        // Phase 2c: build the indexed pool of full names, then resolve every
        // name to one canonical person and collapse chains.
        while (poolKey !== 'done') {
          const { data: pc, error: pErr } = await supabase.rpc('name_audit_build_pool', {
            p_job_id: job.id, p_after_key: poolKey, p_limit: 5000,
          });
          if (pErr) throw new Error(`pool chunk: ${pErr.message}`);
          const p2 = (pc || {}) as { inserted: number; last_key: string | null };
          if (!p2.last_key) { poolKey = 'done'; break; }
          poolKey = p2.last_key;
          await supabase.from('name_audit_jobs').update({ groups: state() }).eq('id', job.id);
          await heartbeat();
          if (Date.now() - started > TIME_BUDGET_MS) {
            await invokeWorker(job.id, token);
            return json({ ok: true, handedOff: 'pool', poolKey });
          }
        }
        // The pool must be complete before any name is merged into a longer
        // variant, otherwise a name can be judged against a half-built pool and
        // stay on its own for good. First time the pool finishes, restart the
        // merge from the top so every name sees the full pool.
        if (!poolDone) {
          poolDone = true;
          canonKey = null;
          await supabase.from('name_audit_jobs').update({ groups: state() }).eq('id', job.id);
        }
        while (canonKey !== 'done') {

          const { data: cc, error: caErr } = await supabase.rpc('name_audit_canonicalize_chunk', {
            p_job_id: job.id, p_after_key: canonKey === 'done' ? null : canonKey, p_limit: canonLimit,
          });
          if (caErr) {
            const smaller = isStatementTimeout(caErr.message)
              ? (canonLimit <= 10 ? null : Math.max(10, Math.floor(canonLimit / 2)))
              : null;
            if (smaller == null) throw new Error(`canonicalize chunk: ${caErr.message}`);
            canonLimit = smaller;
            await supabase.from('name_audit_jobs').update({ groups: { ...state(), canonLimit } }).eq('id', job.id);
            await heartbeat();
            continue;
          }
          const c2 = (cc || {}) as { updated: number; last_key: string | null };
          if (!c2.last_key) { canonKey = 'done'; break; }
          canonKey = c2.last_key;
          await supabase.from('name_audit_jobs').update({ groups: state() }).eq('id', job.id);
          await heartbeat();
          if (Date.now() - started > TIME_BUDGET_MS) {
            await invokeWorker(job.id, token);
            return json({ ok: true, handedOff: 'canonicalizing', canonKey });
          }
        }

        // Phase 2d: merge one-letter spelling variants (jordon/jordan) into the
        // same group. Free — pure database work.
        while (fuzzyKey !== 'done') {
          const { data: fc, error: fErr } = await supabase.rpc('name_audit_fuzzy_merge', {
            p_job_id: job.id, p_after_key: fuzzyKey === 'done' ? null : fuzzyKey, p_limit: 400,
          });
          if (fErr) throw new Error(`fuzzy merge: ${fErr.message}`);
          const f2 = (fc || {}) as { updated: number; last_key: string | null };
          if (!f2.last_key) { fuzzyKey = 'done'; break; }
          fuzzyKey = f2.last_key;
          await supabase.from('name_audit_jobs').update({ groups: state() }).eq('id', job.id);
          await heartbeat();
          if (Date.now() - started > TIME_BUDGET_MS) {
            await invokeWorker(job.id, token);
            return json({ ok: true, handedOff: 'fuzzy', fuzzyKey });
          }
        }

        if (!collapsed) {
          for (let pass = 0; pass < 3; pass++) {
            const { data: moved, error: colErr } = await supabase.rpc('name_audit_canonical_collapse', { p_job_id: job.id });
            if (colErr) throw new Error(`collapse: ${colErr.message}`);
            if (!Number(moved || 0)) break;
            await heartbeat();
          }
          collapsed = true;
          await supabase.from('name_audit_jobs').update({ groups: state() }).eq('id', job.id);
        }

        // Phase 2e: verification sweep. Any name that still sits on its own
        // while a longer variant of it exists is merged now, so grouping can
        // never silently miss a "Clay Travis" style case.
        // Walks the names alphabetically with a saved cursor so each pass is a
        // small, fast slice — the old whole-table sweep hit the database time
        // limit and restarted forever.
        while (!verified) {
          const { data: uk, error: ukErr } = await supabase.rpc('name_audit_unmerged_keys_after', {
            p_job_id: job.id, p_after_key: verifyKey, p_scan: 2000,
          });
          if (ukErr) throw new Error(`verify keys: ${ukErr.message}`);
          const res = (uk || {}) as { keys?: string[]; last_key?: string | null };
          const keys = (res.keys || []).map(String).filter(Boolean);
          if (keys.length) {
            const { data: fixed, error: fixErr } = await supabase.rpc('name_audit_canonicalize_keys', {
              p_job_id: job.id, p_keys: keys,
            });
            if (fixErr) throw new Error(`verify merge: ${fixErr.message}`);
            verifyMerged += Number(fixed || 0);
            await supabase.rpc('name_audit_canonical_collapse', { p_job_id: job.id });
          }
          unmerged = keys.length;
          if (!res.last_key) {
            verified = true;
            verifyKey = 'done';
            await supabase.from('name_audit_jobs').update({ groups: state() }).eq('id', job.id);
            break;
          }
          verifyKey = res.last_key;
          await supabase.from('name_audit_jobs').update({ groups: state() }).eq('id', job.id);
          await heartbeat();
          if (Date.now() - started > TIME_BUDGET_MS) {
            await invokeWorker(job.id, token);
            return json({ ok: true, handedOff: 'verify', verifyKey, verifyMerged });
          }
        }


        // Phase 2f: money-figure pages. Pages with no person in them ("500k net
        // worth at 30") get a key built from the figure itself, so identical
        // figures group as duplicates. Figures never mix with people.
        while (amountSlug !== 'done') {
          const { data: rows, error: amErr } = await supabase.from('name_audit_slug_keys')
            .select('slug')
            .eq('job_id', job.id)
            .eq('person_key', '')
            .gt('slug', amountSlug ?? '')
            .order('slug')
            .limit(1000);
          if (amErr) throw new Error(`amount rows: ${amErr.message}`);
          const list = (rows || []) as { slug: string }[];
          if (!list.length) { amountSlug = 'done'; }
          else {
            const hits: { slug: string; key: string }[] = [];
            for (const r of list) {
              const a = amountKey(r.slug);
              if (!a) continue;
              hits.push({ slug: r.slug, key: `amount:${a.value}${a.qualifier ? ' ' + a.qualifier : ''}` });
            }
            for (const h of hits) {
              await supabase.from('name_audit_slug_keys')
                .update({ person_key: h.key, canonical_key: h.key, canonical_name: null })
                .eq('job_id', job.id).eq('slug', h.slug);
            }
            amountMarked += hits.length;
            amountSlug = list[list.length - 1].slug;
          }
          await supabase.from('name_audit_jobs').update({ groups: state() }).eq('id', job.id);
          await heartbeat();
          if (amountSlug !== 'done' && Date.now() - started > TIME_BUDGET_MS) {
            await invokeWorker(job.id, token);
            return json({ ok: true, handedOff: 'amounts', amountMarked });
          }
        }

        // Same figure, different question ("500k at 30" vs "500k salary"):
        // reported for review only, never merged.
        if (!amountNearDone) {
          const { data: amRows, error: nErr2 } = await supabase.from('name_audit_slug_keys')
            .select('slug, wp_post_id, status, person_key')
            .eq('job_id', job.id)
            .like('person_key', 'amount:%')
            .limit(20000);
          if (nErr2) throw new Error(`amount near: ${nErr2.message}`);
          const byValue = new Map<string, { slug: string; wp_post_id: number | null; status: string | null; qual: string }[]>();
          for (const r of (amRows || []) as any[]) {
            const key = String(r.person_key);
            const value = key.slice('amount:'.length).split(' ')[0];
            const qual = key.slice('amount:'.length).split(' ').slice(1).join(' ');
            if (!byValue.has(value)) byValue.set(value, []);
            byValue.get(value)!.push({ slug: r.slug, wp_post_id: r.wp_post_id, status: r.status, qual });
          }
          const nearRows: any[] = [];
          for (const [value, members] of byValue) {
            const quals = new Set(members.map((m) => m.qual));
            if (quals.size < 2) continue;
            const label = amountLabel(Number(value));
            const groupMembers = members.map((m) => ({
              slug: m.slug, wp_post_id: m.wp_post_id, status: m.status,
              about: m.qual || 'the figure on its own',
              post_url: m.wp_post_id ? `${siteUrl}/?p=${m.wp_post_id}` : `${siteUrl}/${m.slug}/`,
            }));
            for (const m of members) {
              nearRows.push({
                job_id: job.id, site_id: job.site_id,
                group_key: `amount-near:${value}`, finding_type: 'amount_near',
                slug: m.slug, wp_post_id: m.wp_post_id,
                title: titleFromSlug(m.slug),
                post_url: m.wp_post_id ? `${siteUrl}/?p=${m.wp_post_id}` : `${siteUrl}/${m.slug}/`,
                suggested_name: label, confidence: 'medium',
                evidence: `${members.length} pages about ${label} but asking different things (${[...quals].map((q) => q || 'no extra wording').join(' / ')}). Review only — not merged.`,
                group_members: groupMembers,
              });
            }
          }
          for (let i = 0; i < nearRows.length; i += 500) {
            const { error: insErr } = await supabase.from('name_audit_findings').insert(nearRows.slice(i, i + 500));
            if (insErr) throw new Error(`amount near insert: ${insErr.message}`);
          }
          amountNearDone = true;
          await supabase.from('name_audit_jobs').update({ groups: state() }).eq('id', job.id);
          await heartbeat();
        }

        // Phase 3: duplicate-variant findings in cursor chunks.



        let dupeCursor: string | null = dupeCursorRef.v;
        let dupGroups: number = job.groups_found || 0;
        let dupFindings: number = job.findings_count || 0;
        for (;;) {
          const { data: dc, error: dErr } = await supabase.rpc('name_audit_dupes_chunk', {
            p_job_id: job.id, p_site_id: job.site_id, p_after_key: dupeCursor, p_limit: 400,
          });
          if (dErr) throw new Error(`dupes chunk: ${dErr.message}`);
          const d = (dc || {}) as { findings: number; groups: number; last_key: string | null };
          if (!d.last_key) break;
          dupeCursor = d.last_key;
          dupeCursorRef.v = dupeCursor;
          dupGroups += d.groups || 0;
          dupFindings += d.findings || 0;
          await supabase.from('name_audit_jobs').update({
            groups_found: dupGroups, findings_count: dupFindings, groups: state(),
          }).eq('id', job.id);
          await heartbeat();
          if (Date.now() - started > TIME_BUDGET_MS) {
            await invokeWorker(job.id, token);
            return json({ ok: true, handedOff: 'dupes', groups: dupGroups });
          }
        }

        await supabase.from('name_audit_jobs').update({
          stage: 'lookalike', distinct_names: nextIdx, groups_found: dupGroups,
          findings_count: dupFindings, processed_names: 0, groups: {},
        }).eq('id', job.id);
        await heartbeat();
        await invokeWorker(job.id, token);
        return json({ ok: true, stage: 'lookalike', names: nextIdx, dupGroups });

      }

      // ===== Stage A2: site lookalike pass (free) ==============================
      // Compares every name against the other names on the same site. When the
      // rest of the name matches exactly, one word is a plausible mistyping, the
      // other version has a real encyclopedia person page and this one does not,
      // the odd name is reported as a wrong name and joined to that person's
      // group. Catches "Key Upton" -> "Kate Upton" without a paid search.
      if (job.stage === 'lookalike') {
        const meta = ((job.groups as any) || {}) as Record<string, any>;
        let cursor: string | null = meta.lookalikeKey ?? null;
        let found: number = Number(meta.lookalikeFound || 0);

        // 1. Ask the database for one bounded candidate page. This avoids
        // rebuilding an index for all 77k repeated names inside every worker.
        const { data: candidateRows, error: candidateError } = await supabase.rpc('name_audit_lookalike_candidates', {
          p_job_id: job.id, p_after: cursor, p_limit: 200,
        });
        if (candidateError) throw new Error(`lookalike candidates: ${candidateError.message}`);
        const pairs = new Map<string, Set<string>>();
        for (const row of (candidateRows || []) as any[]) {
          const k = String(row.person_key);
          const toks = (row.toks || []) as string[];
          if (!isPersonLike(toks)) continue;
          for (const alternative of (row.alternatives || []) as string[]) {
            const otherToks = String(alternative).split(' ');
            if (otherToks.length !== toks.length) continue;
            const changed = toks.map((tok, pos) => ({ tok, other: otherToks[pos], pos })).filter((x) => x.tok !== x.other);
            if (changed.length !== 1) continue;
            const diff = changed[0];
            if (!plausibleTypo(diff.tok, diff.other) && !(diff.pos === 0 && givenNameTypo(diff.tok, diff.other))) continue;
            const set = pairs.get(k) || new Set<string>();
            set.add(String(alternative));
            pairs.set(k, set);
          }
        }

        const pageKeys = ((candidateRows || []) as any[]).map((r) => String(r.person_key));

        // Pairs whose free encyclopedia check could not be settled (timeout or
        // rate limit) are remembered and retried before the pass is declared
        // finished, so a transient failure can never drop a pair silently.
        // This is what lost "Key Upton" in the previous run.
        const pendingMeta = ((meta.lookalikePending || {}) as Record<string, string[]>);
        const stillPending: Record<string, string[]> = { ...pendingMeta };
        const pageEmpty = pageKeys.length === 0;
        const runningPending = pageEmpty && Object.keys(pendingMeta).length > 0;
        if (runningPending) {
          for (const [k, alts] of Object.entries(pendingMeta).slice(0, 100)) {
            if (Array.isArray(alts) && alts.length) pairs.set(k, new Set(alts));
          }
        }
        const keys = [...pairs.keys()].sort();
        console.log('lookalike: page', pageKeys.length, 'candidates', pairs.size,
          'after', cursor || 'start', 'pending', Object.keys(pendingMeta).length, runningPending ? '(retrying pending)' : '');

        // 4. Verify with the free encyclopedia, remembering every answer.
        const wikiVerdict = new Map<string, 'person' | 'none'>();
        const loadCache = async (ks: string[]) => {
          const need = ks.filter((k) => !wikiVerdict.has(k));
          for (let i = 0; i < need.length; i += 200) {
            const chunk = need.slice(i, i + 200);
            const { data } = await supabase.from('bio_facts')
              .select('subject_key, value').eq('field', 'wiki_person')
              .in('source', NAME_CACHE_READ)
              .in('subject_key', chunk.map((k) => `wikiperson:${k}`));
            for (const r of (data || []) as any[]) {
              wikiVerdict.set(String(r.subject_key).replace(/^wikiperson:/, ''), r.value === 'person' ? 'person' : 'none');
            }
          }
          let unknown = ks.filter((k) => !wikiVerdict.has(k));
          if (!unknown.length) return;
          const bulk = await wikiBulkExact(unknown, workerAbort);
          const writes: any[] = [];
          for (const k of unknown) {
            const v = bulk.get(k);
            if (!v) continue; // chunk failed or not a person: do not cache 'none' here
            const verdict = v.kind === 'clean' ? 'person' : 'none';
            wikiVerdict.set(k, verdict);
            writes.push({ subject_key: `wikiperson:${k}`, subject_name: display(k.split(' ')), field: 'wiki_person', source: NAME_CACHE_SOURCE, value: verdict });
          }
          unknown = unknown.filter((k) => !wikiVerdict.has(k));
          if (unknown.length) {
            // Bulk chunk failed; fall back to individual search so we don't lose a candidate.
            await runPool(unknown, WIKI_CONC, 6000, async (k) => {
              const w = await wikiCheck(k.split(' '), workerAbort);
              if (!w) return; // request failed: leave uncached so a later run retries
              const verdict = w.kind === 'clean' ? 'person' : 'none';
              wikiVerdict.set(k, verdict);
              writes.push({ subject_key: `wikiperson:${k}`, subject_name: display(k.split(' ')), field: 'wiki_person', source: NAME_CACHE_SOURCE, value: verdict });
            }, () => Date.now() - started > TIME_BUDGET_MS, () => { heartbeat().then(() => {}, () => {}); });
          }
          for (let i = 0; i < writes.length; i += 300) {
            await supabase.from('bio_facts').upsert(writes.slice(i, i + 300), { onConflict: 'subject_key,field' }).then(() => {}, () => {});
          }
        };

        const findingRows: any[] = [];
        const handled = new Set<string>();
        const alreadyDone = Number(meta.lookalikeDone || 0);
        for (let i = 0; i < keys.length; i += 20) {
          const block = keys.slice(i, i + 20);
          const need = new Set<string>();
          for (const k of block) { need.add(k); for (const o of pairs.get(k) || []) need.add(o); }
          await loadCache([...need]);

          for (let bi = 0; bi < block.length; bi++) {
            const k = block[bi];
            // While retrying remembered pairs the alphabetical cursor must stay
            // where the main walk left it, or the pass would start over.
            if (!runningPending) cursor = k;
            const alts = [...(pairs.get(k) || [])];
            const settle = () => { delete stillPending[k]; };
            const defer = () => {
              if (Object.keys(stillPending).length < 3000) stillPending[k] = alts;
            };
            const persistKey = async () => {
              await supabase.from('name_audit_jobs').update({
                groups: {
                  ...meta,
                  lookalikeKey: cursor,
                  lookalikeFound: found,
                  lookalikeTotal: Number(meta.lookalikeTotal || 0),
                  lookalikeDone: alreadyDone + i + bi + 1,
                  lookalikePending: stillPending,
                  lookalikeUpdatedAt: new Date().toISOString(),
                },
              }).eq('id', job.id);
            };
            if (handled.has(k) || wikiVerdict.get(k) === 'person') {
              settle();
              await persistKey();
              continue;
            }
            const real = alts.find((o) => wikiVerdict.get(o) === 'person');
            if (!real) {
              // An alternative with no answer yet means the encyclopedia did not
              // reply — keep the pair for a retry instead of dropping it.
              if (alts.some((o) => !wikiVerdict.has(o))) defer(); else settle();
              await persistKey();
              continue;
            }

            // Second, stronger free check with a real encyclopedia search: the
            // odd name must genuinely not exist as a person (the bulk title
            // check alone wrongly reported real people such as "Adam Sandler"
            // as unknown), and the counterpart must exist as a person page.
            const oddSearch = await wikiCheck(k.split(' '), workerAbort);
            if (!oddSearch) { defer(); await persistKey(); continue; } // encyclopedia unreachable: retry later
            const oddKeyStr = k.split(' ').map(normTok).join(' ');
            const oddExists = oddSearch.kind === 'clean'
              || (oddSearch.kind === 'unknown' && oddSearch.persons.some((p) =>
                p.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(normTok).join(' ') === oddKeyStr));
            if (oddExists) {
              wikiVerdict.set(k, 'person');
              await supabase.from('bio_facts').upsert([{
                subject_key: `wikiperson:${k}`, subject_name: display(k.split(' ')),
                field: 'wiki_person', source: NAME_CACHE_SOURCE, value: 'person',
              }], { onConflict: 'subject_key,field' }).then(() => {}, () => {});
              settle();
              await persistKey();
              continue;
            }
            const realSearch = await wikiCheck(real.split(' '), workerAbort);
            if (!realSearch) { defer(); await persistKey(); continue; }
            if (realSearch.kind !== 'clean') {
              wikiVerdict.set(real, 'none'); // only a real answer is remembered
              settle();
              await persistKey();
              continue;
            }


            const { data: target } = await supabase.from('name_audit_slug_keys')
              .select('canonical_key, canonical_name').eq('job_id', job.id).eq('person_key', real).limit(1);
            const ckey = (target?.[0]?.canonical_key as string) || real;
            const cname = (target?.[0]?.canonical_name as string) || display(real.split(' '));
            const { data: mine } = await supabase.from('name_audit_slug_keys')
              .select('slug, wp_post_id, status, canonical_key').eq('job_id', job.id).eq('person_key', k).limit(200);
            const rows = (mine || []) as { slug: string; wp_post_id: number | null; status: string | null; canonical_key: string | null }[];
            if (!rows.length || rows[0].canonical_key === ckey) {
              settle();
              await persistKey();
              continue;
            }

            await supabase.from('name_audit_slug_keys')
              .update({ canonical_key: ckey, canonical_name: cname })
              .eq('job_id', job.id).eq('person_key', k);
            await supabase.from('name_audit_aliases').upsert({
              job_id: job.id, person_key: k, canonical_key: ckey, canonical_name: cname,
            }, { onConflict: 'job_id,person_key' }).then(() => {}, () => {});

            const { data: groupRows } = await supabase.from('name_audit_slug_keys')
              .select('slug, wp_post_id, status').eq('job_id', job.id).eq('canonical_key', ckey).limit(200);
            const groupMembers = ((groupRows || []) as any[]).map((r) => ({
              slug: r.slug, url: postUrl(r.slug, r.wp_post_id), status: r.status,
            }));
            const evidence = `No encyclopedia person page for "${display(k.split(' '))}", but "${cname}" exists on Wikipedia and the rest of the name matches — same-site lookalike`;
            for (const r of rows) {
              findingRows.push({
                job_id: job.id, site_id: job.site_id, group_key: ckey,
                finding_type: 'misspelling', slug: r.slug, wp_post_id: r.wp_post_id,
                title: titleFromSlug(r.slug), post_url: postUrl(r.slug, r.wp_post_id),
                suggested_name: cname, confidence: 'high', evidence,
                group_members: groupMembers,
              });
              if (groupMembers.length > 1) {
                findingRows.push({
                  job_id: job.id, site_id: job.site_id, group_key: ckey,
                  finding_type: 'duplicate_variant', slug: r.slug, wp_post_id: r.wp_post_id,
                  title: titleFromSlug(r.slug), post_url: postUrl(r.slug, r.wp_post_id),
                  suggested_name: cname, confidence: 'high',
                  evidence: `Corrected to "${cname}", so it joins that person's group of ${groupMembers.length} posts`,
                  group_members: groupMembers,
                });
              }
            }
            // Remember the correction for the audit and for the writer.
            await supabase.from('bio_facts').upsert([
              { subject_key: `nameaudit:${k}`, subject_name: display(k.split(' ')), field: 'canonical_name', source: NAME_CACHE_SOURCE, value: cname },
            ], { onConflict: 'subject_key,field' }).then(() => {}, () => {});
            handled.add(k);
            found++;
            settle();
            await persistKey();
          }

          // Save real work completed, independently of the worker heartbeat.
          // The cursor moves only after the whole verification block succeeds,
          // so a failed block is safely retried instead of silently skipped.
          await supabase.from('name_audit_jobs').update({
            groups: {
              ...meta,
              lookalikeKey: cursor,
              lookalikeFound: found,
              lookalikeTotal: Number(meta.lookalikeTotal || 0),
              lookalikeDone: alreadyDone + i + block.length,
              lookalikePending: stillPending,
              lookalikeUpdatedAt: new Date().toISOString(),
            },
          }).eq('id', job.id);

          if (findingRows.length >= 300 || Date.now() - started > TIME_BUDGET_MS || workerAbort.aborted) break;
          await heartbeat();
        }

        if (findingRows.length) {
          for (let i = 0; i < findingRows.length; i += 500) {
            await supabase.from('name_audit_findings').insert(findingRows.slice(i, i + 500));
          }
        }
        const { count: findingsTotal } = await supabase.from('name_audit_findings')
          .select('*', { count: 'exact', head: true }).eq('job_id', job.id);
        const pageCursor = pageKeys[pageKeys.length - 1] || cursor;
        const finishedCandidateKeys = !keys.length || cursor === keys[keys.length - 1];
        // The candidate helper answers in bounded pages, so the pool is only
        // exhausted when a page comes back empty — a short page is not the end.
        // Unsettled pairs are retried after that before the stage is closed.
        // Retries are bounded so a permanently unreachable name cannot loop.
        const retryPass = runningPending ? Number(meta.lookalikeRetryPass || 0) + 1 : Number(meta.lookalikeRetryPass || 0);
        let pendingOut = stillPending;
        if (runningPending && retryPass >= 8) pendingOut = {};
        const pendingLeft = Object.keys(pendingOut).length;
        const doneLookalike = pageEmpty && pendingLeft === 0;
        if (finishedCandidateKeys && !runningPending) cursor = pageCursor;
        await supabase.from('name_audit_jobs').update({
          stage: doneLookalike ? 'checking' : 'lookalike',
          findings_count: findingsTotal || 0,
          groups: doneLookalike
            ? { lookalikeFound: found, lookalikeDone: alreadyDone + pageKeys.length, lookalikeUpdatedAt: new Date().toISOString() }
            : { ...meta, lookalikeKey: cursor, lookalikeFound: found, lookalikePending: pendingOut, lookalikeRetryPass: retryPass, lookalikeDone: alreadyDone + pageKeys.length, lookalikeUpdatedAt: new Date().toISOString() },
        }).eq('id', job.id);
        await heartbeat();
        if (doneLookalike) {
          for (let i = 0; i < WORKER_FANOUT; i++) await invokeWorker(job.id, token);
          return json({ ok: true, stage: 'checking', lookalikeFound: found });
        }
        // Fan out multiple successors so a single dropped invocation doesn't stall the scan.
        for (let i = 0; i < WORKER_FANOUT; i++) await invokeWorker(job.id, token);
        return json({ ok: true, stage: 'lookalike', lookalikeFound: found, cursor });
      }





      // ===== Stages B/C: encyclopedia then paid consensus (parallel workers) =====
      if (job.stage === 'checking') {
        let total = job.distinct_names || 0;
        if (!total) {
          const { data: prog0 } = await supabase.rpc('name_audit_progress', { p_job_id: job.id });
          const p0 = (Array.isArray(prog0) ? prog0[0] : prog0) as { done: number; remaining: number } | null;
          total = Number(p0?.done ?? 0) + Number(p0?.remaining ?? 0);
          if (total) await supabase.from('name_audit_jobs').update({ distinct_names: total }).eq('id', job.id);
        }
        let searchesUsed = 0;
        let skippedNotMisspelled = 0;
        let exhausted = false;
        const findingRows: any[] = [];
        const workerId = token.slice(0, 8);

        // Claim our own block of names — no other worker can take these.
        const { data: claimed, error: claimErr } = await supabase.rpc('name_audit_claim_batch', {
          p_job_id: job.id, p_worker: workerId, p_limit: BATCH_NAMES, p_stale_seconds: 180,
        });
        if (claimErr) throw new Error(`claim: ${claimErr.message}`);
        const batch = ((claimed || []) as any[]).map((r) => ({
          idx: r.idx as number, k: r.person_key as string, s: (r.members || []) as Member[],
        }));

        if (!batch.length) {
          const { data: prog } = await supabase.rpc('name_audit_progress', { p_job_id: job.id });
          const p = (Array.isArray(prog) ? prog[0] : prog) as { done: number; remaining: number } | null;
          const remaining = Number(p?.remaining ?? 0);
          const doneCount = Number(p?.done ?? 0);
          if (remaining === 0) {
            await supabase.from('name_audit_jobs').update({
              status: 'done', stage: 'done', processed_names: doneCount,
              heartbeat_at: new Date().toISOString(),
            }).eq('id', job.id);
            return json({ ok: true, done: true, processed: doneCount });
          }
          // Names are claimed by peers; nothing to do right now.
          return json({ ok: true, idle: true, remaining });
        }

        const doneIdxs: number[] = [];
        const mkRows = (g: { k: string; s: Member[] }, type: string, suggestion: string, confidence: string, evidence: string, groupKey?: string, members?: any[]) =>
          g.s.map((m) => ({
            job_id: job.id, site_id: job.site_id, group_key: groupKey || g.k,
            finding_type: type, slug: m.slug, wp_post_id: m.id,
            title: titleFromSlug(m.slug), post_url: postUrl(m.slug, m.id),
            suggested_name: suggestion, confidence, evidence,
            group_members: members || g.s.map((x) => ({ slug: x.slug, url: postUrl(x.slug, x.id), status: x.status })),
          }));

        // A person who already has a post on this site and whose name is a
        // near-spelling of the wrong name ("Key Upton" -> Kate Upton). Guarded by
        // the same typo rules used everywhere else: one differing word only, and
        // a 3-edit gap allowed only on a short first name.
        const siteNearMatch = async (k: string): Promise<{ key: string; ck: string; cn: string } | null> => {
          const toks = k.split(' ');
          const surname = toks[toks.length - 1];
          if (toks.length < 2 || !surname || surname.length < 3) return null;
          const { data: sibs } = await supabase.from('name_audit_slug_keys')
            .select('person_key, canonical_key, canonical_name')
            .eq('job_id', job.id).ilike('person_key', `%${surname}`).limit(200);
          for (const r of ((sibs || []) as any[])) {
            const cand = String(r.person_key || '').split(' ');
            if (cand.length !== toks.length || cand.join(' ') === k) continue;
            const diffs = toks.map((t, i) => (t === cand[i] ? -1 : i)).filter((i) => i >= 0);
            if (diffs.length !== 1) continue;
            const i = diffs[0];
            if (!(plausibleTypo(toks[i], cand[i]) || (i === 0 && givenNameTypo(toks[i], cand[i])))) continue;
            return {
              key: String(r.person_key),
              ck: (r.canonical_key as string) || String(r.person_key),
              cn: (r.canonical_name as string) || display(String(r.person_key).split(' ')),
            };
          }
          return null;
        };

        // A wrong name belongs in the real person's group, not in a group of its
        // own: the name is folded into that person's group so its posts show up
        // beside their existing posts (Key Upton -> Kate Upton). When the
        // suggestion is the same name, or that person has no post here, nothing
        // is folded — and an identical suggestion is not reported at all.
        const pushWrongName = async (
          g: { k: string; s: Member[] }, type: string, suggestion: string, confidence: string, evidence: string,
        ): Promise<boolean> => {
          let skey = groupKeyOf(suggestion);
          if (!skey || skey === g.k) return false;  // same name after normalising: nothing to report
          // Never "correct" a name that is itself a real person's name
          // (Matt Walsh, Amy Hood, Bill Simon). Only unconfirmable names may be
          // reported as wrong. Unreachable encyclopedia (null) keeps the report.
          if (await nameIsRealPerson(g.k.split(' ')) === true) return false;
          let target: any[] | null = null;
          {
            const { data } = await supabase.from('name_audit_slug_keys')
              .select('canonical_key, canonical_name').eq('job_id', job.id).eq('person_key', skey).limit(1);
            target = (data || []) as any[];
          }
          // The outside answer names someone who has no post here. Before
          // trusting it, look for a person who DOES have a post here and is a
          // near-spelling of the wrong name ("Key Upton" -> Kate Upton, who is
          // on this site, rather than Jason Upton, who is not).
          if (!target.length) {
            const best = await siteNearMatch(g.k);
            if (!best) {
              findingRows.push(...mkRows(g, type, suggestion, confidence, evidence));
              return true;
            }
            skey = best.key;
            evidence = `${evidence} — but "${best.cn}" already has a post on this site and is a near-spelling, so this page joins that group instead`;
            target = [{ canonical_key: best.ck, canonical_name: best.cn }];
          }
          const ckey = (target[0].canonical_key as string) || skey;
          const cname = (target[0].canonical_name as string) || suggestion;
          await supabase.from('name_audit_slug_keys')
            .update({ canonical_key: ckey, canonical_name: cname })
            .eq('job_id', job.id).eq('person_key', g.k);
          await supabase.from('name_audit_aliases').upsert({
            job_id: job.id, person_key: g.k, canonical_key: ckey, canonical_name: cname,
          }, { onConflict: 'job_id,person_key' }).then(() => {}, () => {});
          const { data: groupRows } = await supabase.from('name_audit_slug_keys')
            .select('slug, wp_post_id, status').eq('job_id', job.id).eq('canonical_key', ckey).limit(200);
          const groupMembers = ((groupRows || []) as any[]).map((r) => ({
            slug: r.slug, url: postUrl(r.slug, r.wp_post_id), status: r.status,
          }));
          findingRows.push(...mkRows(g, type, cname, confidence, evidence, ckey, groupMembers));
          if (groupMembers.length > 1) {
            findingRows.push(...mkRows(
              g, 'duplicate_variant', cname, confidence,
              `Corrected to "${cname}", so it joins that person's group of ${groupMembers.length} posts`,
              ckey, groupMembers,
            ));
          }
          return true;
        };

        // Free, instant filters — no requests, no credits.
        const candidates: { idx: number; k: string; s: Member[] }[] = [];
        for (const b of batch) {
          if (!isPersonLike(b.k.split(' '))) { doneIdxs.push(b.idx); continue; }
          candidates.push(b);
        }

        // Remembered decisions: any name checked before is free. Reads both the
        // audit's own memory and the writer's, so nothing is ever paid twice.
        const cacheKeys = candidates.flatMap((c) => [`nameaudit:${c.k}`, `namefix:${c.k}`]);
        const cached = new Map<string, { value: string }>();
        for (let i = 0; i < cacheKeys.length; i += 200) {
          const { data: rows } = await supabase.from('bio_facts')
            .select('subject_key, value, source').eq('field', 'canonical_name')
            .in('source', [...NAME_CACHE_READ, WRITER_CACHE_SOURCE])
            .in('subject_key', cacheKeys.slice(i, i + 200));
          for (const r of (rows || []) as any[]) {
            // A "clean" answer from the writer came from the old stricter rule,
            // so it is not trusted here — only real corrections are reused.
            if (r.source === WRITER_CACHE_SOURCE && r.value === 'clean') continue;
            if (!cached.has(r.subject_key)) cached.set(r.subject_key, { value: r.value });

          }
        }

        // Names sitting in a duplicate group already have their answer; a paid
        // search cannot change it, so it is never spent on them.
        const groupSize = new Map<string, number>();
        {
          const keys = candidates.map((c) => c.k);
          const canonOf = new Map<string, string>();
          for (let i = 0; i < keys.length; i += 200) {
            const { data: rows } = await supabase.from('name_audit_slug_keys')
              .select('person_key, canonical_key').eq('job_id', job.id)
              .in('person_key', keys.slice(i, i + 200));
            for (const r of (rows || []) as any[]) {
              canonOf.set(r.person_key, r.canonical_key || r.person_key);
            }
          }
          const canonKeys = [...new Set(canonOf.values())];
          const counts = new Map<string, number>();
          for (let i = 0; i < canonKeys.length; i += 200) {
            const { data: rows } = await supabase.from('name_audit_slug_keys')
              .select('canonical_key, person_key').eq('job_id', job.id)
              .in('canonical_key', canonKeys.slice(i, i + 200));
            for (const r of (rows || []) as any[]) {
              const ck = r.canonical_key || r.person_key;
              counts.set(ck, (counts.get(ck) || 0) + 1);
            }
          }
          for (const [pk, ck] of canonOf.entries()) groupSize.set(pk, counts.get(ck) || 1);
        }

        const toCheck: { idx: number; k: string; s: Member[] }[] = [];
        for (const g of candidates) {
          const hit = cached.get(`nameaudit:${g.k}`) || cached.get(`namefix:${g.k}`);
          if (!hit) { toCheck.push(g); continue; }
          if (hit.value && hit.value !== 'clean') {
            await pushWrongName(g, 'misspelling', hit.value, 'high',
              `Remembered earlier check: "${display(g.k.split(' '))}" resolves to "${hit.value}"`);
          }
          doneIdxs.push(g.idx);
        }

        await heartbeat();
        console.log('checking worker', workerId, 'claimed', batch.length, 'to check', toCheck.length, 'cached', cached.size);

        const cacheWrites: any[] = [];
        const paidFirst = !!((job.groups as any) || {}).paidFirst;
        const unresolved: { idx: number; k: string; s: Member[] }[] = [];

        if (paidFirst) {
          // Paid-first mode: no encyclopedia stages at all. Names already inside
          // a duplicate group keep their answer for free; everything else goes
          // straight to the paid consensus check below.
          for (const g of toCheck) {
            if (g.s.length > 1 || (groupSize.get(g.k) || 1) > 1) { doneIdxs.push(g.idx); continue; }
            unresolved.push(g);
          }
        } else {
        // Stage B1 — bulk encyclopedia lookup: 40 names in one request.
        const bulk = await wikiBulkExact(toCheck.map((g) => g.k), workerAbort);
        const afterBulk: { idx: number; k: string; s: Member[] }[] = [];
        for (const g of toCheck) {
          const v = bulk.get(g.k);
          if (!v) { afterBulk.push(g); continue; }
          if (v.kind === 'misspelling') {
            await pushWrongName(g, 'misspelling', v.suggestion, 'high',
              `Wikipedia person page "${v.suggestion}" is a close spelling of "${display(g.k.split(' '))}"`);
          }
          cacheWrites.push({ subject_key: `nameaudit:${g.k}`, subject_name: display(g.k.split(' ')), field: 'canonical_name', source: NAME_CACHE_SOURCE, value: v.kind === 'misspelling' ? v.suggestion : 'clean' });
          doneIdxs.push(g.idx);
        }

        // Stage B2 — per-name encyclopedia search for whatever the bulk pass missed.
        await runPool(afterBulk, WIKI_CONC, 6000, async (g) => {
          const nameTokens = g.k.split(' ');
          const wiki = await wikiCheck(nameTokens, workerAbort);
          if (workerAbort.aborted) return;
          if (!wiki) return; // request failed: not marked done, so a later worker retries
          if (wiki.kind === 'clean') {
            cacheWrites.push({ subject_key: `nameaudit:${g.k}`, subject_name: display(nameTokens), field: 'canonical_name', source: NAME_CACHE_SOURCE, value: 'clean' });
            doneIdxs.push(g.idx);
            return;
          }
          if (wiki.kind === 'misspelling') {
            await pushWrongName(g, 'misspelling', wiki.suggestion, 'high',
              `Wikipedia person page "${wiki.suggestion}" is a close spelling of "${display(nameTokens)}"`);
            cacheWrites.push({ subject_key: `nameaudit:${g.k}`, subject_name: display(nameTokens), field: 'canonical_name', source: NAME_CACHE_SOURCE, value: wiki.suggestion });
            doneIdxs.push(g.idx);
            return;
          }
          // A name already inside a duplicate/variant group has its answer; a
          // paid search cannot change it, so no credit is spent.
          if (g.s.length > 1 || (groupSize.get(g.k) || 1) > 1) { doneIdxs.push(g.idx); return; }
          // Only names that look genuinely misspelled are worth paying for.
          if (!looksMisspelled(nameTokens, wiki.persons)) {
            skippedNotMisspelled++;
            cacheWrites.push({ subject_key: `nameaudit:${g.k}`, subject_name: display(nameTokens), field: 'canonical_name', source: NAME_CACHE_SOURCE, value: 'clean' });
            doneIdxs.push(g.idx);
            return;
          }
          unresolved.push(g);
        }, () => Date.now() - started > TIME_BUDGET_MS, () => { heartbeat().then(() => {}, () => {}); });
        }

        // Stage C — paid consensus, wider pool with step-down on rate limits.
        
        let searloConc = paidFirst ? SEARLO_CONC_PAID_FIRST : SEARLO_CONC;
        await runPool(unresolved, searloConc, 28000, async (g) => {
          if (exhausted || workerAbort.aborted) return;
          const nameTokens = g.k.split(' ');
          searchesUsed++;
          const consensus = await searloConsensus(nameTokens, workerAbort);
          if (consensus && 'error' in consensus) {
            if (consensus.error === 'search_credits_exhausted') { exhausted = true; return; }
            if (/_http_(403|429|5\d\d)/.test(consensus.error)) {
              searloConc = Math.max(1, searloConc - 1);
              console.log('search provider throttled', consensus.error, 'stepping down to', searloConc);
              await new Promise((r) => setTimeout(r, 3000));
              return; // retried in a later batch
            }
            console.log(`searlo issue for "${g.k}": ${consensus.error}`);
            // The search failed, so fall back to the free same-site check: a
            // person already published here whose name is a near-spelling wins.
            const near = await siteNearMatch(g.k);
            if (near) {
              await pushWrongName(g, 'wrong_person', near.cn, 'medium',
                `Search unavailable; "${near.cn}" already has a post on this site and is a near-spelling of "${display(nameTokens)}"`);
              cacheWrites.push({ subject_key: `nameaudit:${g.k}`, subject_name: display(nameTokens), field: 'canonical_name', source: NAME_CACHE_SOURCE, value: near.cn });
            }
          } else if (consensus && 'suggestion' in consensus) {
            if (acceptSuggestion(nameTokens, consensus.suggestion)) {
              // Folds the wrong name into the real person's group as well.
              await pushWrongName(g, 'wrong_person', consensus.suggestion, 'medium', consensus.evidence);
            }
            cacheWrites.push({ subject_key: `nameaudit:${g.k}`, subject_name: display(nameTokens), field: 'canonical_name', source: NAME_CACHE_SOURCE, value: consensus.suggestion });
          } else {
            const near = await siteNearMatch(g.k);
            if (near) {
              await pushWrongName(g, 'wrong_person', near.cn, 'medium',
                `No search answer; "${near.cn}" already has a post on this site and is a near-spelling of "${display(nameTokens)}"`);
              cacheWrites.push({ subject_key: `nameaudit:${g.k}`, subject_name: display(nameTokens), field: 'canonical_name', source: NAME_CACHE_SOURCE, value: near.cn });
            } else {
              // No answer at all: remember it so this name is never paid for again.
              cacheWrites.push({ subject_key: `nameaudit:${g.k}`, subject_name: display(nameTokens), field: 'canonical_name', source: NAME_CACHE_SOURCE, value: 'clean' });
            }
          }
          doneIdxs.push(g.idx);
        }, () => Date.now() - started > TIME_BUDGET_MS, () => { heartbeat().then(() => {}, () => {}); });


        if (findingRows.length) {
          for (let i = 0; i < findingRows.length; i += 500) {
            await supabase.from('name_audit_findings').insert(findingRows.slice(i, i + 500));
          }
        }
        if (cacheWrites.length) {
          for (let i = 0; i < cacheWrites.length; i += 300) {
            await supabase.from('bio_facts').upsert(cacheWrites.slice(i, i + 300), { onConflict: 'subject_key,field' }).then(() => {}, () => {});
          }
        }
        if (doneIdxs.length) {
          await supabase.rpc('name_audit_mark_done', { p_job_id: job.id, p_idxs: doneIdxs });
        }

        const { data: prog } = await supabase.rpc('name_audit_progress', { p_job_id: job.id });
        const p = (Array.isArray(prog) ? prog[0] : prog) as { done: number; remaining: number } | null;
        const doneCount = Number(p?.done ?? 0);
        const remaining = Number(p?.remaining ?? 0);
        const { count: findingsTotal } = await supabase.from('name_audit_findings')
          .select('*', { count: 'exact', head: true }).eq('job_id', job.id);

        await supabase.rpc('name_audit_bump', {
          p_job_id: job.id, p_searches: searchesUsed,
          p_processed: doneCount, p_findings: findingsTotal || 0,
        });

        // Counters for the Settings panel: names we paid to check vs names we
        // deliberately did not pay for because they were not misspelled.
        {
          const { data: cur } = await supabase.from('name_audit_jobs')
            .select('groups').eq('id', job.id).maybeSingle();
          const meta = ((cur?.groups as any) || {}) as Record<string, unknown>;
          await supabase.from('name_audit_jobs').update({
            groups: {
              ...meta,
              paidChecks: Number(meta.paidChecks || 0) + searchesUsed,
              skippedNotMisspelled: Number(meta.skippedNotMisspelled || 0) + skippedNotMisspelled,
            },
          }).eq('id', job.id);
        }

        if (exhausted) {
          await supabase.from('name_audit_jobs').update({
            status: 'paused', error: 'Search provider reported no credits (LiteScrape) — top up and resume',
          }).eq('id', job.id);
          return json({ ok: false, error: 'search_credits_exhausted' });
        }

        if (remaining === 0) {
          await supabase.from('name_audit_jobs').update({ status: 'done', stage: 'done' }).eq('id', job.id);
          return json({ ok: true, done: true, processed: doneCount });
        }
        await invokeWorker(job.id, token);   // one successor per worker keeps the pool alive
        return json({ ok: true, processed: doneCount, total, remaining, searches: searchesUsed });
      }



      return json({ ok: true, stage: job.stage });
    }

    return json({ error: `Unknown action "${action}"` }, 400);
  } catch (e) {
    console.error('name-audit error:', e);
    const message = (e as Error)?.message || String(e);
    const failedJobId = String(body?.jobId || '');
    if (failedJobId) {
      // Keep the job retryable, but expose the actual failure instead of
      // allowing a fresh heartbeat to make stalled work look healthy.
      await supabase.from('name_audit_jobs').update({ error: message }).eq('id', failedJobId);
    }
    return json({ error: message }, 500);
  }
});

// Fire-and-forget self-invocation: kick the next batch, don't wait for it.
async function invokeWorker(jobId: string, leaseToken?: string) {
  const url = `${Deno.env.get('SUPABASE_URL')}/functions/v1/name-audit`;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 1500);
  try {
    await fetch(url, {
      method: 'POST',
      signal: ctl.signal,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
        'apikey': Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      },
      body: JSON.stringify({ action: 'work', jobId, token: leaseToken }),
    });
  } catch { /* expected: we abort before the worker finishes */ } finally { clearTimeout(t); }
}