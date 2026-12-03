// Free, deterministic keyword cleanup that runs before the AI niche check.
export type Verdict = 'keep' | 'fixed' | 'removed';
export interface RuleResult { original: string; cleaned: string; verdict: Verdict; reason: string }

const MONTHS = 'january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec';

// Common misspellings seen in gift/recipe/celebrity keyword lists.
export const TYPOS: Record<string, string> = {
  gfits: 'gifts', giftes: 'gifts', gitfs: 'gifts', giffts: 'gifts',
  girfriend: 'girlfriend', grilfriend: 'girlfriend', girlfreind: 'girlfriend',
  boyfreind: 'boyfriend', boyfrend: 'boyfriend', aniversary: 'anniversary', anniversery: 'anniversary', annivesary: 'anniversary',
  birtday: 'birthday', birthdat: 'birthday', bday: 'birthday', 'b-day': 'birthday', brithday: 'birthday',
  chirstmas: 'christmas', christmass: 'christmas', xmas: 'christmas', chrismas: 'christmas',
  valentins: 'valentines', valentimes: 'valentines', valintines: 'valentines',
  wedding: 'wedding', weding: 'wedding', personalised: 'personalized', personlized: 'personalized',
  recieve: 'receive', freind: 'friend', freinds: 'friends', firend: 'friend', grandpa: 'grandpa',
  womens: "women's", mens: "men's", childrens: "children's",
  teh: 'the', ofr: 'for', adn: 'and', wiht: 'with',
  recipie: 'recipe', receipe: 'recipe', recipies: 'recipes', receipes: 'recipes', chiken: 'chicken',
  netowrth: 'net worth', networth: 'net worth', biograpy: 'biography',
};

const FILLERS_ONLY = /^(the|a|an|for|of|and|to|in|on|with|best|top|good|new|ideas?|gifts?)$/;

export function stripDates(s: string): string {
  let out = s;
  out = out.replace(new RegExp(`\\b(${MONTHS})\\.?\\s+\\d{1,2}(st|nd|rd|th)?,?\\s+(19|20)\\d{2}\\b`, 'gi'), ' ');
  out = out.replace(new RegExp(`\\b(${MONTHS})\\.?\\s+(19|20)\\d{2}\\b`, 'gi'), ' ');
  out = out.replace(/\b\d{1,2}[/.-]\d{1,2}[/.-](19|20)?\d{2}\b/g, ' ');
  out = out.replace(/\b(19|20)\d{2}\s*[-/–]\s*(19|20)?\d{2}\b/g, ' ');
  out = out.replace(/\b(in|for|of|from)?\s*(19[5-9]\d|20[0-4]\d)\b/gi, (match, _preposition, _year, offset: number) => {
    const before = out.slice(0, offset);
    const after = out.slice(offset + match.length);
    return /[$€£]\s*$/.test(before) || /^\s*(dollars?|bucks?|pounds?|euros?)\b/i.test(after) ? match : ' ';
  });
  out = out.replace(/\b(this|next|last) year\b/gi, ' ');
  return out;
}

function stripSymbols(s: string): string {
  return s
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/[“”"«»`]/g, ' ')
    .replace(/[‘’]/g, "'")
    .replace(/^\s*(#?\d+[.)\]:-]|[-*•]+)\s+/, '')
    .replace(/[|{}<>\[\]()^~=_*\\]+/g, ' ')
    .replace(/[?!.,;:]+$/g, '')
    .replace(/\s*&\s*/g, ' and ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function fixTypos(s: string, niche = ''): string {
  let fixed = s.split(' ').map((w) => TYPOS[w] ?? w).join(' ');
  // GIFs and GF (gluten-free) are real words outside a gift-recipient query.
  if (/gift/i.test(niche) && /\b(gifs|gits) for\b/.test(fixed)) fixed = fixed.replace(/\b(gifs|gits) for\b/g, 'gifts for');
  return fixed.replace(/\bstep[ -]+(dads?|moms?|fathers?|mothers?|sons?|daughters?|parents?)\b/g, 'step$1')
    .replace(/\bco[ -]+workers?\b/g, (w) => w.replace(/[ -]/g, ''))
    .replace(/\b(home[ -]+owners?|fire[ -]+fighters?|god[ -]+moms?)\b/g, (w) => w.replace(/[ -]/g, ''))
    .replace(/\b(mother|father|son|daughter|brother|sister|parents?)[ -]*in[ -]*laws?\b/g, (w) => w.replace(/[ -]*in[ -]*law/, '-in-law'))
    .replace(/\bin[ -]*laws\b/g, 'in-laws').replace(/\binlaw\b/g, 'in-law')
    .replace(/\b(\d+)\s*yrs?\b/g, '$1 year');
}

function singular(w: string): string {
  if (w in INFLECTIONS) return INFLECTIONS[w];
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  return w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w) ? w.slice(0, -1) : w;
}

// "teacher gifts for teacher appreciation" / "man gifts for men": the recipient is said twice.
export function dropRepeatedRecipient(s: string): string {
  s = s.replace(/^(men|women|boy|girl|kid)'?s ((?:[a-z]+ )*?)(gifts?) for (men|women|boys?|girls?|kids?)\b/, (m, a: string, mid: string, g: string, b: string) =>
    singular(a) === singular(b.replace(/'s$/, '')) ? `${mid}${g} for ${b}` : m);
  return s.replace(/\b([a-z]+) (gifts?|presents?) for ([a-z]+)\b/g, (m, a: string, g: string, b: string) =>
    singular(a) === singular(b) ? `${g} for ${b}` : m);
}

// Affiliate posts need "gift(s) for X", never "X for gifts".
export function giftAfterForReason(s: string): string | null {
  const f = s.search(/\bfor\b/), g = s.search(/\bgifts?\b/);
  return f >= 0 && g > f ? 'gift after "for"' : null;
}

// US affiliate lists do not use budgets denominated in another country's currency.
const NON_US_CURRENCY_NAMES = /\b(?:rupees?|inr|pesos?|yen|yuan|rmb|euros?|naira|taka|dirhams?|riyals?)\b/i;
const NON_US_CURRENCY_CODES = 'pkr|mxn|php|jpy|cny|krw|eur|gbp|ngn|zar|aed|sar|bdt|try|vnd|cad|aud';
const CONTEXTUAL_CURRENCIES = 'won|rand|lira|pounds?';
export function nonUsCurrencyReason(s: string): string | null {
  const codeBesideAmount = new RegExp(`\\b(?:\\d+(?:\\.\\d+)?\\s*(?:${NON_US_CURRENCY_CODES}|${CONTEXTUAL_CURRENCIES})|(?:${NON_US_CURRENCY_CODES}|${CONTEXTUAL_CURRENCIES})\\s*\\d+(?:\\.\\d+)?)\\b`, 'i');
  if (/[₹€£¥₩₱₦₨]/.test(s) || NON_US_CURRENCY_NAMES.test(s) || codeBesideAmount.test(s) || /\brs\.?\s*\d/i.test(s) || /\b\d+(?:\.\d+)?\s*rs\.?\b/i.test(s)) {
    return 'non-US currency / non-US budget';
  }
  return null;
}

// "gifts for 86" has no recipient; explicit ages and ordinal occasions remain valid.
export function bareNumberGiftRecipientReason(s: string): string | null {
  const match = s.match(/\bgifts?\s+for\s+\d+(st|nd|rd|th)?\b(.*)$/);
  if (!match || match[1]) return null;
  const rest = match[2];
  if (/^\s*(?:-\s*)?(?:years?|yrs?|months?)(?:\s+old)?\b/.test(rest) || /^\s+birthday\b/.test(rest)) return null;
  return 'bare number has no clear recipient, age or occasion';
}

// News statements and idea/tip sentences are informational, not commercial keywords.
const INFO = /\b(is|are|was|were|will be)\s+(releasing|launching|announcing|coming|selling|recalling|opening|closing|offering)\b|\b(releases|announces|launches|unveils|recalls)\b|^(fun|creative|easy|simple|cute|clever|unique|cool|best)?\s*(ways?|tips|things|ideas on how|steps)\s+(to|for giving|on)\b|\bways to\b/;
export function informationalReason(s: string): string | null {
  return INFO.test(s) ? 'informational, not commercial' : null;
}

// Affiliate topics are product lists; questions and how-tos are not.
export function questionReason(s: string): string | null {
  return /^(how|why|what|when|where|who|which|can|should|is|are|do|does)\b/.test(s) ? 'question / how-to' : null;
}

// Order and prepositions stay (from ≠ for); only plurals/possessives collapse.
export function fuzzyKey(s: string): string {
  return normalizeKey(s).replace(/'/g, '').split(' ').map(singular).join(' ');
}

export function junkReason(s: string): string | null {
  if (/https?:|www\.|\.(com|net|org|io)\b/.test(s)) return 'url';
  if (/\S+@\S+\.\S+/.test(s)) return 'email';
  if (/\d{3}[\s.-]?\d{3}[\s.-]?\d{4}/.test(s)) return 'phone number';
  if (/^[\d\s$€£.,%-]+$/.test(s)) return 'numbers only';
  const words = s.split(' ').filter(Boolean);
  const real = words.filter((w) => !FILLERS_ONLY.test(w));
  if (words.length < 2 || real.length < 1) return 'too short';
  return null;
}

export function normalizeKey(s: string): string {
  // Do not sort or drop prepositions: gifts FROM a daughter is not gifts FOR her.
  return s.toLowerCase().normalize('NFKC').replace(/[‘’]/g, "'").replace(/[^\p{L}\p{N}']+/gu, ' ').replace(/\s+/g, ' ').trim();
}

// Search-platform tags are not part of a post title: "gifts for mom reddit" -> "gifts for mom".
export function stripPlatformTags(s: string): string {
  return s.replace(/\s+(?:on\s+)?(reddit|tiktok|pinterest|youtube|quora|forums?|amazon prime|amazon)\s*$/g, '').trim();
}
// "Gifts" as spiritual talents, not products to buy.
export function spiritualGiftReason(s: string): string | null {
  return /\b(scripture|bible verses?|verses? about|spiritual gifts?|gifts? (?:of|from) (?:the )?(?:holy )?(?:god|spirit)|gifts? for god)\b/.test(s) ? 'spiritual gifts, not products' : null;
}
export function applyRules(lines: string[], niche = ''): RuleResult[] {
  const seen = new Set<string>();
  return lines.map((original) => {
    let cleaned = stripSymbols(stripDates(stripSymbols(original.toLowerCase())));
    cleaned = cleaned.replace(/\b(for|in|of|and|with|the)\s*$/g, '').trim();
    cleaned = stripPlatformTags(cleaned);
    cleaned = fixTypos(cleaned, niche).replace(/\s+/g, ' ').trim();
    cleaned = dropRepeatedRecipient(cleaned.split(' ').filter((w, i, ws) => i === 0 || w !== ws[i - 1]).join(' '));
    const junk = junkReason(cleaned) ?? questionReason(cleaned) ?? informationalReason(cleaned) ?? giftAfterForReason(cleaned) ?? nonUsCurrencyReason(cleaned) ?? bareNumberGiftRecipientReason(cleaned) ?? spiritualGiftReason(cleaned);
    if (junk) return { original, cleaned, verdict: 'removed' as const, reason: junk };
    const key = fuzzyKey(cleaned);
    if (seen.has(key)) return { original, cleaned, verdict: 'removed' as const, reason: 'duplicate after fixing' };
    seen.add(key);
    const changed = cleaned !== original.trim().toLowerCase().replace(/\s+/g, ' ');
    const unusual = cleaned.split(' ').length > 8 || /[^\x00-\x7F]/.test(cleaned) || cleaned.split(' ').some((w) => w.length > 25 || (w.length > 5 && !/[aeiouy]/.test(w)));
    const brand = /^[a-z]{3,}(online|shop|store)\b/.test(cleaned);
    return { original, cleaned, verdict: changed ? 'fixed' as const : 'keep' as const, reason: brand ? 'review: brand prefix' : /[()]/.test(original) ? 'review: brackets' : unusual ? 'review: unusual wording' : changed ? 'cleaned' : '' };
  });
}

const FUNCTION_WORDS = /^(the|a|an|for|of|and|to|in|on|with|at|from|by|is|are)$/;
const INFLECTIONS: Record<string, string> = { men: 'man', women: 'woman', children: 'child', retirees: 'retired' };

function meaningTokens(s: string): string[] {
  return fixTypos(s.toLowerCase().replace(/[‘’]/g, "'")).replace(/'s\b/g, 's').replace(/'/g, '').split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !FUNCTION_WORDS.test(w))
    .map((w) => INFLECTIONS[w] ?? (w.length > 4 && w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w) ? w.slice(0, -1) : w));
}

function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 0; i < a.length; i++) {
    const next = [i + 1];
    for (let j = 0; j < b.length; j++) next.push(Math.min(next[j] + 1, row[j + 1] + 1, row[j] + (a[i] === b[j] ? 0 : 1)));
    row = next;
  }
  return row[b.length];
}

function preservesNumbersAndDirection(before: string, after: string): boolean {
  if (/\bfrom\b/i.test(before) !== /\bfrom\b/i.test(after)) return false;
  const numbers = (s: string) => (normalizeKey(s).match(/\b\d+(?:st|nd|rd|th)?/g) ?? []).sort();
  return numbers(before).join('|') === numbers(after).join('|');
}

// Require every content word and number to survive; never punish a rejected edit.
export function keepsMeaning(before: string, after: string): boolean {
  if (!preservesNumbersAndDirection(before, after)) return false;
  const a = meaningTokens(before); const b = meaningTokens(after);
  if (!a.length || a.length !== b.length) return false;
  const unmatched = [...b]; const missing: string[] = [];
  for (const w of a) {
    const idx = unmatched.indexOf(w);
    if (idx >= 0) unmatched.splice(idx, 1); else missing.push(w);
  }
  if (!missing.length) return true;
  // Only one spelling correction, not a series of semantic substitutions.
  if (missing.length !== 1 || unmatched.length !== 1) return false;
  const [x] = missing; const [y] = unmatched;
  const recipients = new Set(['sister', 'sitter', 'mother', 'father', 'daughter', 'nephew', 'niece', 'brother', 'husband', 'wife', 'boyfriend', 'girlfriend']);
  if (recipients.has(x) && recipients.has(y)) return false;
  if (/\d/.test(x + y) || Math.min(x.length, y.length) < 5) return false;
  return editDistance(x, y) <= (Math.min(x.length, y.length) >= 7 ? 2 : 1);
}

const QUANTITY_WORDS = /^(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)$/;
const RELATIONSHIP_WORDS = new Set(['mother', 'father', 'mom', 'dad', 'mum', 'mommy', 'daddy', 'son', 'daughter', 'child', 'brother', 'sister', 'sitter', 'husband', 'wife', 'boyfriend', 'girlfriend', 'grandma', 'grandpa', 'grandmother', 'grandfather', 'aunt', 'uncle', 'cousin', 'nephew', 'niece']);

// AI may expand shorthand or add a clarifier, but may not discard the original idea.
export function safeAiRewrite(before: string, after: string): boolean {
  if (safeAiRewriteCore(before, after)) return true;
  // Single-theme simplification: one modifier word before "gift(s)" may be dropped
  // when the rest still names who/what it is for (stacked recipients, mashups).
  const m = before.trim().toLowerCase().match(/^([a-z'’-]+)\s+((?:\S.*\s)?gifts?\b.*\bfor\s+\S.*)$/);
  if (!m || RELATIONSHIP_WORDS.has(m[1]) || !/^[a-z'’-]+\s+(\S+\s+)?gifts?\b/.test(before.trim().toLowerCase())) return false;
  if (meaningTokens(after).includes(m[1])) return false;

  return safeAiRewriteCore(m[2], after);
}

function safeAiRewriteCore(before: string, after: string): boolean {
  if (!preservesNumbersAndDirection(before, after)) return false;
  const quantities = (s: string) => meaningTokens(s).filter((w) => QUANTITY_WORDS.test(w)).sort().join('|');
  if (quantities(before) !== quantities(after)) return false;
  if (keepsMeaning(before, after)) return true;

  const original = meaningTokens(before);
  const unmatched = [...meaningTokens(after)];
  let abbreviationUsed = false;
  for (const word of original) {
    const exact = unmatched.indexOf(word);
    if (exact >= 0) { unmatched.splice(exact, 1); continue; }

    // Joined/split compounds are equivalent: goodluck = good luck.
    let compound = -1;
    for (let i = 0; i < unmatched.length - 1; i++) {
      if (unmatched[i] + unmatched[i + 1] === word) { compound = i; break; }
    }
    if (compound >= 0) { unmatched.splice(compound, 2); continue; }

    // Stem extensions clarify a recipient: trades -> tradesmen / tradespeople.
    const stemBase = word.replace(/s$/, '');
    const stem = word.length >= 4 && !RELATIONSHIP_WORDS.has(word)
      ? unmatched.findIndex((w) => w.length > word.length && w.startsWith(word.length > 4 ? word : stemBase) &&
        /^(s)?(men|man|women|woman|people|person|persons|folks?)$/.test(w.slice(word.length > 4 ? word.length : stemBase.length)))
      : -1;
    if (stem >= 0) { unmatched.splice(stem, 1); continue; }

    // Professional acronyms may expand when every initial lines up: pmhnp ->
    // psychiatric mental health nurse practitioners. This avoids arbitrary long guesses.
    const phraseExpansion = !abbreviationUsed && word.length >= 4 && word.length <= 6 && !RELATIONSHIP_WORDS.has(word)
      ? unmatched.findIndex((_, start) => start + word.length <= unmatched.length &&
        unmatched.slice(start, start + word.length).map((w) => w[0]).join('') === word)
      : -1;
    if (phraseExpansion >= 0) { unmatched.splice(phraseExpansion, word.length); abbreviationUsed = true; continue; }
    // Hyphenated expansions keep their small words in the initials: sahm -> stay-at-home mom.
    const acro = word.replace(/s$/, '');
    const hyphen = !abbreviationUsed && acro.length >= 3 && acro.length <= 5 && !RELATIONSHIP_WORDS.has(word)
      ? (after.toLowerCase().match(/[a-z]+(?:-[a-z]+)+\s+[a-z]+/g) ?? []).find((ph) => ph.split(/[\s-]+/).map((x) => x[0]).join('') === acro)
      : undefined;
    if (hyphen) {
      for (const part of meaningTokens(hyphen)) { const k = unmatched.indexOf(part); if (k >= 0) unmatched.splice(k, 1); }
      abbreviationUsed = true; continue;
    }
    // Decades read as ages: 70s -> 70 year olds.
    const decade = word.match(/^(\d{2})s$/);
    if (decade) {
      const k = unmatched.indexOf(decade[1]);
      if (k >= 0 && /\b\d{2}\s+years?(\s+olds?)?\b|\b\d{2}s\b/.test(after)) { unmatched.splice(k, 1); continue; }
    }

    // Permit one recognizable short-form expansion, such as qbs -> quarterbacks.
    const expansion = !abbreviationUsed && word.length <= 4 && !RELATIONSHIP_WORDS.has(word)
      ? unmatched.findIndex((w) => w.length >= 4 && w[0] === word[0]) : -1;
    if (expansion >= 0) { unmatched.splice(expansion, 1); abbreviationUsed = true; continue; }
    return false;
  }
  return true;
}
