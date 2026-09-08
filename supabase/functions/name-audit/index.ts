import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors'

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
const WORKER_FANOUT = 3;      // parallel scan workers (paid pool is shared)
const NAME_CACHE_SOURCE = 'nameaudit-v1';

const WIKI_BULK = 40;         // names per bulk encyclopedia request
const WIKI_CONC = 12;         // per-name encyclopedia fallback pool
const SEARLO_CONC = 4;        // paid consensus pool per worker (3 x 4 = 12 in flight)


const FILLER = new Set([
  'net', 'worth', 'networth', 'biography', 'bio', 'birthday', 'age', 'height',
  'weight', 'wiki', 'wikipedia', 'career', 'salary', 'income', 'earnings',
  'wealth', 'fortune', 'comedian', 'actor', 'actress', 'singer', 'rapper',
  'author', 'model', 'football', 'basketball', 'the', 'a', 'an', 'of', 'and',
  'is', 'his', 'her', 'in', 'us', 'usa', 'uk', 'jr', 'sr', 'now', 'today',
  'girlfriend', 'boyfriend', 'dating', 'married', 'wife', 'husband', 'death',
  'died', 'cause', 'house', 'cars', 'lifestyle', 'instagram', 'twitter',
  // Sentence noise that often leaks into slugs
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

const normTok = (w: string) =>
  w.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

function personKey(slug: string): string[] {
  const raw = slug.split('-').map(normTok).filter(Boolean);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of raw) {
    if (FILLER.has(t) || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out.length ? out : raw;
}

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
  }, 4000, signal);
  if (!resp) return null;
  try { return await resp.json(); } catch { return null; }
}

// Free encyclopedia check: exact person page, close-spelling person page, or null.
async function wikiCheck(nameTokens: string[], signal?: AbortSignal): Promise<{ kind: 'clean' } | { kind: 'misspelling'; suggestion: string } | { kind: 'unknown' }> {
  const name = display(nameTokens);
  const sJson = await wikiGet(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(name)}&srlimit=3&format=json&origin=*`, signal);
  const hits: Array<{ title: string }> = sJson?.query?.search || [];
  const cands = hits.map((h) => (h.title || '').trim()).filter((t) => t && !/^(list of|index of)/i.test(t)).slice(0, 3);
  if (!cands.length) return { kind: 'unknown' };
  const eJson = await wikiGet(`https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&exintro=1&redirects=1&titles=${encodeURIComponent(cands.join('|'))}&format=json&origin=*`, signal);
  const pages: any[] = Object.values(eJson?.query?.pages || {});
  for (const p of pages) {
    const ex = String(p?.extract || '');
    const pt = String(p?.title || '').trim();
    if (!ex || ex.length < 120 || !pt) continue;
    const looksLikePerson = /\b(born|is an?|was an?)\b/i.test(ex.slice(0, 700))
      && /(actor|actress|singer|rapper|model|director|producer|writer|athlete|player|comedian|dancer|entrepreneur|businessman|businesswoman|youtuber|influencer|presenter|host|musician|songwriter|politician|chef)/i.test(ex.slice(0, 1400));
    if (!looksLikePerson) continue;
    const ptTokens = pt.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(normTok);
    const keyTokens = nameTokens.map(normTok);
    if (ptTokens.join(' ') === keyTokens.join(' ')) return { kind: 'clean' };
    // Close spelling of the same person => misspelling finding.
    if (tokensSamePerson(keyTokens, ptTokens)) return { kind: 'misspelling', suggestion: pt };
    // Different name entirely — the encyclopedia maps this name elsewhere.
    return { kind: 'unknown' };
  }
  return { kind: 'unknown' };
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
    const j = await wikiGet(
      `https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&exintro=1&redirects=1&format=json&origin=*&titles=${encodeURIComponent(titles.join('|'))}`,
      signal,
    );
    const pages: any[] = Object.values(j?.query?.pages || {});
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
  if (resp?.status === 402 || resp?.status === 403) return { error: 'searlo_credits_exhausted' };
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
  const eJson = await wikiGet(`https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&exintro=1&redirects=1&titles=${encodeURIComponent(pageCands.join('|'))}&format=json&origin=*`, signal);
  const pages: any[] = Object.values(eJson?.query?.pages || {});
  for (const p of pages) {
    const ex = String(p?.extract || '');
    const pt = String(p?.title || '').trim();
    if (!ex || ex.length < 120 || !pt || looksLikeTitle(pt)) continue;
    const looksLikePerson = /\b(born|is an?|was an?)\b/i.test(ex.slice(0, 700))
      && /(actor|actress|singer|rapper|model|director|producer|writer|athlete|player|comedian|dancer|entrepreneur|businessman|businesswoman|youtuber|influencer|presenter|host|musician|songwriter|politician|chef|personality|reality television personality|television personality|social media personality|film director|record producer|music producer|executive producer|television producer|professional|author|journalist|anchor|reporter|athlete|boxer|fighter|wrestler|golfer|tennis player|basketball player|footballer|baseball player|soccer player|swimmer|olympian|gymnast|runner|coach|manager|agent|lawyer|doctor|physician|scientist|engineer|inventor|artist|painter|designer|photographer|dancer|choreographer|musician|composer|conductor|dj|vlogger|blogger|streamer|tiktok|instagram|internet personality|content creator| OnlyFans|webcam model|pornographic actor|pornographic actress|adult film actor|adult film actress|escort|model|beauty pageant|pageant|spokesperson|activist|philanthropist|investor|trader|banker|ceo|founder|co-founder|entrepreneur|business executive|real estate|realtor|broker|salesperson|consultant|analyst|strategist|coach|speaker|motivational speaker|pastor|minister|priest|bishop|rabbi|imam|monk|nun|spiritual leader|guru|teacher|educator|professor|lecturer|researcher|academic|scholar|scientist|engineer|architect|pilot|aviator|astronaut|explorer|soldier|military officer|general|admiral|politician|senator|congressman|congresswoman|mayor|governor|president|prime minister|minister|diplomat|ambassador|judge|lawyer|attorney|prosecutor|defense attorney|criminal|mobster|gangster|outlaw|spy|detective|police officer|firefighter|paramedic|emt|nurse|doctor|surgeon|dentist|psychiatrist|therapist|psychologist|counselor|social worker|therapist|chef|cook|restaurateur|bartender|sommelier|farmer|rancher|fisherman|sailor|captain|mariner|diver|surfer|skier|snowboarder|skater|climber|hiker|cyclist|biker|motorcyclist|racer|driver|pilot|gamer|esports|streamer|youtuber|content creator|influencer|blogger|vlogger|tiktok|instagram|snapchat|twitter|x\.com|twitch|kick|onlyfans|fansly|patron|substack|medium|podcaster|radio host|television host|talk show host|news anchor|journalist|reporter|correspondent|columnist|editor|publisher|author|writer|novelist|poet|playwright|screenwriter|songwriter|lyricist|composer|musician|singer|vocalist|rapper|hip hop|rock|pop|country|jazz|blues|classical|electronic|edm|dance|reggae|latin|metal|punk|indie|folk|soul|r&b|gospel|christian|worship|oper|opera|conductor|orchestra|band|group|duo|trio|quartet|ensemble|soloist|session musician|instrumentalist|guitarist|bassist|drummer|pianist|keyboardist|saxophonist|trumpeter|violinist|cellist|vocalist|backup singer|lead singer|frontman|frontwoman|dancer|choreographer|ballet|ballerina|stripper|exotic dancer|go-go dancer|burlesque|circus|acrobat|gymnast|athlete|olympian|medalist|gold medalist|silver medalist|bronze medalist|champion|world champion|title holder|record holder|coach|trainer|manager|promoter|scout|agent|sports agent|talent agent|casting director|producer|director|filmmaker|cinematographer|editor|screenwriter|actor|actress|stunt performer|voice actor|voice actress|child actor|teen actor|leading man|leading lady|character actor|method actor|supporting actor|extra|background actor|stand-in|body double|lookalike|impersonator|tribute artist|cover band|tribute band|lookalike|impersonator|drag queen|drag king|makeup artist|hair stylist|wardrobe stylist|costume designer|set designer|production designer|art director|sound designer|composer|music supervisor|location manager|production manager|line producer|executive producer|showrunner|creator|developer|writer|story editor|script supervisor|continuity|casting|casting director|talent agent|manager|publicist|agent|lawyer|attorney|business manager|financial advisor|accountant|investor|trader|banker|analyst|consultant|strategist|coach|speaker|author|writer|blogger|columnist|journalist|reporter|anchor|host|presenter|correspondent|commentator|pundit|analyst|expert|specialist|professional|practitioner|therapist|counselor|psychologist|psychiatrist|social worker|nurse|doctor|physician|surgeon|dentist|pharmacist|optometrist|ophthalmologist|dermatologist|cardiologist|neurologist|oncologist|pediatrician|obstetrician|gynecologist|urologist|orthopedist|radiologist|pathologist|anesthesiologist|emergency physician|family physician|general practitioner|internist|geriatrician|psychiatrist|psychologist|therapist|counselor|clinical|licensed|registered|certified|practitioner|provider|specialist|expert|consultant|advisor|coach|mentor|tutor|instructor|educator|teacher|professor|lecturer|researcher|scientist|engineer|architect|designer|developer|programmer|coder|hacker|software engineer|web developer|app developer|game developer|ai|machine learning|data scientist|data analyst|statistician|mathematician|physicist|chemist|biologist|geneticist|neuroscientist|ecologist|geologist|astronomer|astrophysicist|anthropologist|archaeologist|historian|economist|sociologist|psychologist|philosopher|linguist|translator|interpreter|diplomat|ambassador|politician|senator|congressman|congresswoman|representative|mayor|governor|president|prime minister|minister|secretary|chancellor|leader|activist|organizer|advocate|lobbyist|strategist|consultant|analyst|pollster|operative|spokesperson|communications|public relations|pr|marketer|brand manager|social media manager|community manager|seo|growth|sales|account executive|account manager|salesperson|broker|realtor|agent|insurance|underwriter|loan officer|banker|teller|financial advisor|wealth manager|portfolio manager|hedge fund|private equity|venture capitalist|angel investor|entrepreneur|founder|co-founder|ceo|cto|coo|cfo|cmo|chief|president|vice president|executive|director|board member|chairman|chairwoman|owner|partner|shareholder|stakeholder|investor|trader|analyst|economist|strategist|consultant|advisor|coach|mentor|speaker|motivational|keynote|facilitator|trainer|educator|teacher|professor|lecturer|instructor|tutor|homeschool|curriculum|researcher|scientist|scholar|fellow|postdoc|graduate|undergraduate|student|intern|resident|fellow|apprentice|trainee|probationary|entry-level|junior|senior|lead|principal|staff|associate|partner|managing partner|equity partner|of counsel|general counsel|counsel|solicitor|barrister|advocate|magistrate|judge|justice|clerk|paralegal|legal assistant|court|officer|bailiff|stenographer|transcriptionist|interpreter|translator|linguist|polyglot|voice|narrator|audiobook|dubbing|subtitling|captioning|sign language|interpreter|tour guide|travel guide|docent|curator|archivist|librarian|museum|gallery|exhibition|artist|painter|sculptor|photographer|filmmaker|videographer|director|producer|editor|animator|illustrator|graphic designer|ux designer|ui designer|web designer|fashion designer|costume designer|interior designer|industrial designer|product designer|architect|landscape architect|urban planner|planner|surveyor|civil engineer|structural engineer|mechanical engineer|electrical engineer|software engineer|hardware engineer|systems engineer|aerospace engineer|biomedical engineer|chemical engineer|environmental engineer|petroleum engineer|mining engineer|marine engineer|naval architect|automotive engineer|robotics|automation|mechatronics|industrial|manufacturing|production|quality|supply chain|logistics|procurement|purchasing|buyer|merchandiser|planner|scheduler|dispatcher|coordinator|operator|technician|mechanic|electrician|plumber|carpenter|woodworker|mason|bricklayer|painter|decorator|landscaper|gardener|horticulturist|arborist|forester|conservation|environmental|wildlife|zoologist|botanist|ecologist|marine biologist|oceanographer|meteorologist|climatologist|geographer|cartographer|gis|surveyor|pilot|aviator|air traffic|flight attendant|steward|stewardess|captain|deckhand|seaman|sailor|mariner|fisherman|diver|underwater|submarine|offshore|oil rig|platform|driller|roughneck|miner|quarry|foreman|supervisor|manager|director|executive|ceo|coo|cfo|cto|cmo|chief|president|vp|vice president|senior|lead|principal|staff|associate|analyst|specialist|coordinator|administrator|assistant|secretary|receptionist|bookkeeper|accountant|auditor|tax preparer|cpa|enrolled agent|actuary|underwriter|claims|adjuster|investigator|detective|private investigator|spy|intelligence|cia|fbi|mi5|mi6|interpol|agent|operative|informant|whistleblower|journalist|reporter|correspondent|columnist|editor|publisher|broadcaster|anchor|host|presenter|producer|director|writer|blogger|vlogger|streamer|content creator|influencer|celebrity|public figure|personality|star|icon|legend|superstar|megastar|household name|a-lister|b-lister|celebrity|famous|well-known|notable|prominent|renowned|acclaimed|award-winning|nominated|critically acclaimed|chart-topping|platinum|gold|grammy|oscar|emmy|tony|bafta|golden globe|academy award|nobel|pulitzer|booker|medal|trophy|prize|honoree|laureate|fellow|member|inductee|hall of fame|walk of fame|star|handprint|signature|autograph|memorabilia|collector|enthusiast|fan|follower|supporter|donor|patron|benefactor|philanthropist|volunteer|activist|advocate|organizer|campaigner|protester|demonstrator|marcher|striker|union|labor|worker|employee|employer|boss|supervisor|manager|owner|founder|entrepreneur|self-employed|freelancer|contractor|consultant|gig worker|sole proprietor|small business|startup|scaleup|unicorn|founder|entrepreneur|inventor|patent holder|researcher|scientist|innovator|pioneer|trailblazer|visionary|thought leader|expert|authority|specialist|professional|practitioner|clinician|caregiver|provider|nurse|doctor|therapist|healer|medic|paramedic|emt|firefighter|police|law enforcement|officer|sheriff|deputy|marshal|trooper|agent|investigator|detective|forensic|criminologist|profiler|coroner|medical examiner|pathologist|mortician|funeral|embalmer|gravedigger|cemetery|crematorium|death|doula|midwife|birth|lactation|pediatric|neonatal|geriatric|hospice|palliative|chaplain|clergy|priest|minister|pastor|rabbi|imam|monk|nun|brother|sister|deacon|elder|bishop|cardinal|pope|dalai lama|lama|guru|spiritual teacher|yogi|meditation|mindfulness|wellness|coach|life coach|health coach|fitness|trainer|personal trainer|gym instructor|yoga instructor|pilates|crossfit|bodybuilder|weightlifter|powerlifter|strongman|strongwoman|athlete|olympian|competitor|contestant|participant|player|member|teammate|captain|coach|referee|umpire|official|judge|scorer|timekeeper|announcer|commentator|broadcaster|play-by-play|color commentator|sports analyst|sports writer|sports journalist|sports reporter|sports anchor|sports host|sports presenter|sports commentator|sports announcer|broadcaster|journalist|reporter|anchor|host|presenter|commentator|pundit|analyst|expert|panelist|moderator|debate|interviewer|guest|contestant|panelist|quiz|game show|reality show|reality tv|reality television|reality star|reality personality|reality contestant|cast member|housemate|survivor|contestant|bachelor|bachelorette|love island|big brother|dancing with the stars|the amazing race|american idol|the voice|x factor|got talent|america's got talent|britain's got talent|masterchef|top chef|hell's kitchen|kitchen nightmares|restaurant|bar|club|venue|promoter|event planner|wedding planner|coordinator|stylist|fashion|makeup|hair|nail|esthetician|aesthetician|cosmetologist|barber|salon|spa|tattoo|piercing|permanent|lash|brow|facial|skincare|dermatology|plastic surgery|cosmetic surgery|surgeon|dentist|orthodontist|periodontist|endodontist|oral surgeon|prosthodontist|pediatric dentist|dental hygienist|dental assistant|pharmacist|pharmacy|chemist|druggist|optician|optometrist|ophthalmologist|orthoptist|audiologist|speech|language|pathologist|occupational|physical|therapist|rehabilitation|recreational|respiratory|sleep|dietitian|nutritionist|naturopath|homeopath|acupuncturist|chiropractor|osteopath|massage|reflexology|reiki|energy|healer|shaman|witch|wizard|magician|illusionist|mentalist|escapologist|hypnotist|hypnotherapist|comedian|joke|stand-up|improv|sketch|satirist|cartoonist|animator|comic|graphic novel|manga|anime|voice|dub|fandub|abridged|parody|spoof|impersonator|lookalike|tribute|cover|band|musician|artist|performer|entertainer|show|act|performance|gig|concert|tour|festival|event|venue|club|theater|theatre|broadway|west end|off-broadway|regional|community|amateur|professional|union|equity|sag|sag-aftra|actors equity|musicians union|writers guild|directors guild|producers guild|screen actors|television|radio|broadcast|podcast|stream|vod|ott|platform|netflix|hulu|amazon|prime|disney|hbo|max|showtime|starz|apple tv|peacock|paramount|tubi|crackle|roku|pluto|freevee|youtube|tiktok|instagram|snapchat|x\.com|twitch|kick|rumble|odysee|bitchute|vimeo|dailymotion|veoh|metacafe|break|liveleak|worldstar|worldstarhiphop|balleralert|the shade room|tmz|people|us weekly|entertainment tonight|access hollywood|extra|e! news|e!|et|tmz|page six|perez hilton|radar|just jared|lainey gossip|gossip cop|celebrity|famous|net worth|richest|wealth|salary|earnings|income|fortune|assets|investments|portfolio|properties|real estate|houses|cars|yacht|jet|private jet|luxury|lifestyle|brand|endorsement|deal|contract|sponsorship|partnership|collaboration|business|venture|startup|company|firm|enterprise|corporation|llc|inc|ltd|plc|corp|foundation|nonprofit|charity|organization|association|society|club|group|collective|cooperative|union|guild|alliance|coalition|network|movement|campaign|initiative|project|program|service|product|app|website|platform|channel|show|series|podcast|blog|newsletter|publication|magazine|newspaper|journal|periodical|review|critique|essay|article|story|piece|profile|interview|feature|write-up|coverage|press|media|publicity|pr|relations|communications|marketing|advertising|branding|promotion|campaign|content|copy|copywriter|editor|proofreader|fact checker|researcher|librarian|archivist|curator|docent|educator|teacher|instructor|professor|lecturer|tutor|mentor|coach|advisor|counselor|therapist|consultant|strategist|planner|organizer|coordinator|manager|director|executive|officer|administrator|supervisor|lead|principal|chief|head|senior|junior|associate|staff|partner|owner|founder|creator|developer|designer|engineer|analyst|scientist|researcher|writer|author|journalist|reporter|anchor|host|presenter|producer|director|actor|actress|musician|singer|dancer|artist|athlete|player|coach|manager|agent|lawyer|doctor|politician|businessman|businesswoman|entrepreneur|executive|investor|banker|trader|consultant|advisor|coach|teacher|professor|researcher|scientist|engineer|architect|designer|programmer|developer|analyst|data scientist|psychologist|therapist|counselor|social worker|nurse|chef|model|photographer|filmmaker|director|producer|writer|blogger|influencer|content creator|youtuber|streamer|comedian|host|presenter|journalist|reporter|correspondent|columnist|editor|publisher|author|poet|novelist|playwright|screenwriter|songwriter|composer|musician|singer|rapper|dancer|choreographer|actor|actress|voice actor|voice actress|stunt performer|model|fashion designer|makeup artist|hair stylist|wardrobe stylist|costume designer|production designer|set designer|art director|cinematographer|director of photography|film editor|sound designer|composer|music supervisor|location manager|production manager|line producer|executive producer|showrunner|creator|writer|story editor|script|screenplay|teleplay|libretto|score|soundtrack|album|single|ep|mixtape|compilation|cover|track|song|record|recording|session|gig|concert|tour|performance|show|act|set|appearance|cameo|guest|role|character|lead|supporting|ensemble|cast|crew|staff|team|band|group|duo|trio|quartet|ensemble|orchestra|choir|chorus|opera|operetta|musical|musical theatre|theater|theatre|play|production|show|run|revival|touring|national tour|world tour|concert tour| residency|vegas|las vegas|atlantic city|broadway|west end|off-broadway|regional|touring|repertory|repertory|stock|dinner theater|community theater|amateur|student|college|university|school|conservatory|drama school|film school|acting class|workshop|master class|seminar|intensive|program|course|lesson|training|rehearsal|audition|casting|call back|callback|screen test|reading|sides|monologue|scene study|method acting|meisner|stanislavski|lee strasberg|stella adler|ucla|usc|nyu|juilliard|yale|harvard|princeton|columbia|berkeley|ucla|usc|nyu|tisch|juilliard|boston conservatory|carnegie mellon|northwestern|michigan|unc|chapel hill|texas|austin|florida|state|university|college|institute|academy|school|center|centre|studio|lab|workshop|factory|collective|company|troupe|ensemble|group|band|crew|team|squad|unit|division|branch|department|office|agency|bureau|firm|practice|partnership|llp|llc|inc|corp|ltd|plc|gmbh|sarl|sa|spa|bv|nv|pty|ab|oy|kg|kft|zrt|rt|se|aps|ivs|as|asa|ltda|sac|srl|snc|scs|scop|sca|sarl|eurl|sasu|scs|sca|sa|sas|sasu|scop|sca|sc|S\.p\.A|B\.V|N\.V|P\.T\.Y|A\.B|A/S|K/S|I/S|ApS|A/S|A/S|Oy|Kft|Zrt|Rt|SE|Aps|IVS|AS|ASA|Ltda|SAC|SRL|SNC|SCS|SCOP|SCA|SARL|EURL|SASU|SCS|SCA|SA|SAS|SASU|SCOP|SCA|SC)\b/i;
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

  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || '');
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );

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


    if (action === 'start') {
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
        .insert({ user_id: ownerId, site_id: siteId, status: 'pending', stage: 'grouping' })
        .select().single();
      if (error) return json({ error: error.message }, 500);
      await invokeWorker(job.id);
      return json({ job });
    }

    // ---- pause / resume ----------------------------------------------------
    if (action === 'pause' || action === 'resume') {
      const { data: job } = await supabase.from('name_audit_jobs').select('*').eq('id', body.jobId).maybeSingle();
      if (!job) return json({ error: 'Job not found' }, 404);
      if (action === 'pause') {
        await supabase.from('name_audit_jobs').update({ status: 'paused' }).eq('id', job.id);
      } else {
        await supabase.from('name_audit_jobs').update({ status: 'pending', error: null }).eq('id', job.id);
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

      // ===== Stage A: grouping, chunked in the database (no CPU blowup) =====
      if (job.stage === 'grouping') {
        let after: string | null = (job.groups as any)?.afterSlug ?? null;
        let loaded = job.total_slugs || 0;
        for (;;) {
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
            await invokeWorker(job.id);
            return json({ ok: true, handedOff: 'grouping', loaded });
          }
        }
        // Phase 2: build the name queue in cursor chunks.
        const cur = (job.groups || {}) as any;
        let nameCursor: string | null = cur.afterKey ?? null;
        let nextIdx: number = cur.nextIdx ?? 0;
        for (;;) {
          const { data: nc, error: nErr } = await supabase.rpc('name_audit_names_chunk', {
            p_job_id: job.id, p_after_key: nameCursor, p_start_idx: nextIdx, p_limit: 3000,
          });
          if (nErr) throw new Error(`queue chunk: ${nErr.message}`);
          const n = (nc || {}) as { inserted: number; last_key: string | null };
          if (!n.last_key) break;
          nextIdx += n.inserted || 0;
          nameCursor = n.last_key;
          await supabase.from('name_audit_jobs').update({
            distinct_names: nextIdx,
            groups: { afterSlug: after, afterKey: nameCursor, nextIdx, dupeKey: cur.dupeKey ?? null },
          }).eq('id', job.id);
          await heartbeat();
          if (Date.now() - started > TIME_BUDGET_MS) {
            await invokeWorker(job.id);
            return json({ ok: true, handedOff: 'queue', names: nextIdx });
          }
        }

        // Phase 3: duplicate-variant findings in cursor chunks.
        let dupeCursor: string | null = cur.dupeKey ?? null;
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
          dupGroups += d.groups || 0;
          dupFindings += d.findings || 0;
          await supabase.from('name_audit_jobs').update({
            groups_found: dupGroups, findings_count: dupFindings,
            groups: { afterSlug: after, afterKey: nameCursor, nextIdx, dupeKey: dupeCursor },
          }).eq('id', job.id);
          await heartbeat();
          if (Date.now() - started > TIME_BUDGET_MS) {
            await invokeWorker(job.id);
            return json({ ok: true, handedOff: 'dupes', groups: dupGroups });
          }
        }

        await supabase.from('name_audit_jobs').update({
          stage: 'checking', distinct_names: nextIdx, groups_found: dupGroups,
          findings_count: dupFindings, processed_names: 0, groups: {},
        }).eq('id', job.id);
        await heartbeat();
        for (let i = 0; i < WORKER_FANOUT; i++) await invokeWorker(job.id);
        return json({ ok: true, stage: 'checking', names: nextIdx, dupGroups });

      }




      // ===== Stages B/C: encyclopedia then paid consensus (parallel workers) =====
      if (job.stage === 'checking') {
        const total = job.distinct_names || 0;
        let searchesUsed = 0;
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
        const mkRows = (g: { k: string; s: Member[] }, type: string, suggestion: string, confidence: string, evidence: string) =>
          g.s.map((m) => ({
            job_id: job.id, site_id: job.site_id, group_key: g.k,
            finding_type: type, slug: m.slug, wp_post_id: m.id,
            title: titleFromSlug(m.slug), post_url: postUrl(m.slug, m.id),
            suggested_name: suggestion, confidence, evidence,
            group_members: g.s.map((x) => ({ slug: x.slug, url: postUrl(x.slug, x.id), status: x.status })),
          }));

        // Bounded-concurrency pool with a per-item wall-clock limit; a slow item
        // is abandoned and simply re-claimed by a later batch.
        async function pool<T>(items: T[], limit: number, itemTimeoutMs: number, fn: (item: T) => Promise<void>, tick?: () => void) {
          let i = 0;
          let completed = 0;
          await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
            while (i < items.length) {
              if (Date.now() - started > TIME_BUDGET_MS) return;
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

        // Free, instant filters — no requests, no credits.
        const candidates: { idx: number; k: string; s: Member[] }[] = [];
        for (const b of batch) {
          if (!isPersonLike(b.k.split(' '))) { doneIdxs.push(b.idx); continue; }
          candidates.push(b);
        }

        // Remembered decisions: any name checked before is free.
        const cacheKeys = candidates.map((c) => `nameaudit:${c.k}`);
        const cached = new Map<string, { value: string }>();
        for (let i = 0; i < cacheKeys.length; i += 200) {
          const { data: rows } = await supabase.from('bio_facts')
            .select('subject_key, value').eq('field', 'canonical_name').eq('source', NAME_CACHE_SOURCE)
            .in('subject_key', cacheKeys.slice(i, i + 200));
          for (const r of (rows || []) as any[]) cached.set(r.subject_key, { value: r.value });
        }

        const toCheck: { idx: number; k: string; s: Member[] }[] = [];
        for (const g of candidates) {
          const hit = cached.get(`nameaudit:${g.k}`);
          if (!hit) { toCheck.push(g); continue; }
          if (hit.value && hit.value !== 'clean') {
            findingRows.push(...mkRows(g, 'misspelling', hit.value, 'high',
              `Remembered earlier check: "${display(g.k.split(' '))}" resolves to "${hit.value}"`));
          }
          doneIdxs.push(g.idx);
        }

        await heartbeat();
        console.log('checking worker', workerId, 'claimed', batch.length, 'to check', toCheck.length, 'cached', cached.size);

        const cacheWrites: any[] = [];

        // Stage B1 — bulk encyclopedia lookup: 40 names in one request.
        const bulk = await wikiBulkExact(toCheck.map((g) => g.k), workerAbort);
        const afterBulk: { idx: number; k: string; s: Member[] }[] = [];
        for (const g of toCheck) {
          const v = bulk.get(g.k);
          if (!v) { afterBulk.push(g); continue; }
          if (v.kind === 'misspelling') {
            findingRows.push(...mkRows(g, 'misspelling', v.suggestion, 'high',
              `Wikipedia person page "${v.suggestion}" is a close spelling of "${display(g.k.split(' '))}"`));
          }
          cacheWrites.push({ subject_key: `nameaudit:${g.k}`, subject_name: display(g.k.split(' ')), field: 'canonical_name', source: NAME_CACHE_SOURCE, value: v.kind === 'misspelling' ? v.suggestion : 'clean' });
          doneIdxs.push(g.idx);
        }

        // Stage B2 — per-name encyclopedia search for whatever the bulk pass missed.
        const unresolved: { idx: number; k: string; s: Member[] }[] = [];
        await pool(afterBulk, WIKI_CONC, 6000, async (g) => {
          const nameTokens = g.k.split(' ');
          const wiki = await wikiCheck(nameTokens, workerAbort);
          if (workerAbort.aborted) return;
          if (wiki.kind === 'clean') {
            cacheWrites.push({ subject_key: `nameaudit:${g.k}`, subject_name: display(nameTokens), field: 'canonical_name', source: NAME_CACHE_SOURCE, value: 'clean' });
            doneIdxs.push(g.idx);
            return;
          }
          if (wiki.kind === 'misspelling') {
            findingRows.push(...mkRows(g, 'misspelling', wiki.suggestion, 'high',
              `Wikipedia person page "${wiki.suggestion}" is a close spelling of "${display(nameTokens)}"`));
            cacheWrites.push({ subject_key: `nameaudit:${g.k}`, subject_name: display(nameTokens), field: 'canonical_name', source: NAME_CACHE_SOURCE, value: wiki.suggestion });
            doneIdxs.push(g.idx);
            return;
          }
          // Names already reported as duplicate variants don't need a paid search.
          if (g.s.length > 1) { doneIdxs.push(g.idx); return; }
          unresolved.push(g);
        }, () => { heartbeat().then(() => {}, () => {}); });

        // Stage C — paid consensus, wider pool with step-down on rate limits.
        let searloConc = SEARLO_CONC;
        await pool(unresolved, searloConc, 28000, async (g) => {
          if (exhausted || workerAbort.aborted) return;
          const nameTokens = g.k.split(' ');
          searchesUsed++;
          const consensus = await searloConsensus(nameTokens, workerAbort);
          if (consensus && 'error' in consensus) {
            if (consensus.error === 'searlo_credits_exhausted') { exhausted = true; return; }
            if (/searlo_http_(429|5\d\d)/.test(consensus.error)) {
              searloConc = Math.max(1, searloConc - 1);
              console.log('search provider throttled', consensus.error, 'stepping down to', searloConc);
              await new Promise((r) => setTimeout(r, 3000));
              return; // retried in a later batch
            }
            console.log(`searlo issue for "${g.k}": ${consensus.error}`);
          } else if (consensus && 'suggestion' in consensus) {
            findingRows.push(...mkRows(g, 'wrong_person', consensus.suggestion, 'medium', consensus.evidence));
            cacheWrites.push({ subject_key: `nameaudit:${g.k}`, subject_name: display(nameTokens), field: 'canonical_name', source: NAME_CACHE_SOURCE, value: consensus.suggestion });
          }
          doneIdxs.push(g.idx);
        }, () => { heartbeat().then(() => {}, () => {}); });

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

        if (exhausted) {
          await supabase.from('name_audit_jobs').update({
            status: 'paused', error: 'Searlo credits exhausted — top up and resume',
          }).eq('id', job.id);
          return json({ ok: false, error: 'searlo_credits_exhausted' });
        }

        if (remaining === 0) {
          await supabase.from('name_audit_jobs').update({ status: 'done', stage: 'done' }).eq('id', job.id);
          return json({ ok: true, done: true, processed: doneCount });
        }
        await invokeWorker(job.id);   // one successor per worker keeps the pool alive
        return json({ ok: true, processed: doneCount, total, remaining, searches: searchesUsed });
      }



      return json({ ok: true, stage: job.stage });
    }

    return json({ error: `Unknown action "${action}"` }, 400);
  } catch (e) {
    console.error('name-audit error:', e);
    return json({ error: (e as Error)?.message || String(e) }, 500);
  }
});

// Fire-and-forget self-invocation: kick the next batch, don't wait for it.
async function invokeWorker(jobId: string) {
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
      body: JSON.stringify({ action: 'work', jobId }),
    });
  } catch { /* expected: we abort before the worker finishes */ } finally { clearTimeout(t); }
}
