// Free, deterministic keyword cleanup that runs before the AI niche check.
export type Verdict = 'keep' | 'fixed' | 'removed';
export interface RuleResult { original: string; cleaned: string; verdict: Verdict; reason: string }

const MONTHS = 'january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec';

// Common misspellings seen in gift/recipe/celebrity keyword lists.
export const TYPOS: Record<string, string> = {
  gifs: 'gifts', gfits: 'gifts', giftes: 'gifts', gitfs: 'gifts', giffts: 'gifts', gits: 'gifts', gift: 'gift',
  girfriend: 'girlfriend', grilfriend: 'girlfriend', girlfreind: 'girlfriend', gf: 'girlfriend',
  boyfreind: 'boyfriend', bf: 'boyfriend', aniversary: 'anniversary', anniversery: 'anniversary', annivesary: 'anniversary',
  birtday: 'birthday', birthdat: 'birthday', bday: 'birthday', 'b-day': 'birthday', brithday: 'birthday',
  chirstmas: 'christmas', christmass: 'christmas', xmas: 'christmas', chrismas: 'christmas',
  valentins: 'valentines', valentimes: 'valentines', valintines: 'valentines',
  wedding: 'wedding', weding: 'wedding', personalised: 'personalized', personlized: 'personalized',
  recieve: 'receive', freind: 'friend', freinds: 'friends', firend: 'friend', grandpa: 'grandpa',
  mothers: "mother's", fathers: "father's", womens: "women's", mens: "men's", childrens: "children's",
  teh: 'the', fro: 'for', fo: 'for', ofr: 'for', adn: 'and', nad: 'and', wiht: 'with', whit: 'with',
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
  out = out.replace(/\b(in|for|of|from)?\s*(19[5-9]\d|20[0-4]\d)\b/gi, ' ');
  out = out.replace(/\b(this|next|last) year\b/gi, ' ');
  return out;
}

function stripSymbols(s: string): string {
  return s
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/[“”"«»`]/g, ' ')
    .replace(/[‘’]/g, "'")
    .replace(/^\s*(#?\d+[.)\]:-]|[-*•]+)\s+/, '')
    .replace(/[|{}<>\[\]^~=_*\\]+/g, ' ')
    .replace(/[?!.,;:]+$/g, '')
    .replace(/\s*&\s*/g, ' and ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function fixTypos(s: string): string {
  return s.split(' ').map((w) => TYPOS[w] ?? w).join(' ');
}

export function junkReason(s: string): string | null {
  if (/https?:|www\.|\.(com|net|org|io)\b/.test(s)) return 'url';
  if (/\S+@\S+\.\S+/.test(s)) return 'email';
  if (/\d{3}[\s.-]?\d{3}[\s.-]?\d{4}/.test(s)) return 'phone number';
  if (/^[\d\s$€£.,%-]+$/.test(s)) return 'numbers only';
  if (/[^\x00-\x7F’'éèáàíóúñüç]/.test(s)) return 'non-english';
  const words = s.split(' ').filter(Boolean);
  for (let i = 1; i < words.length; i++) if (words[i] === words[i - 1] && words[i].length > 2) return 'repeated word';
  if (words.some((w) => w.length > 25)) return 'gibberish';
  if (words.some((w) => w.length > 5 && !/[aeiouy]/.test(w))) return 'gibberish';
  const real = words.filter((w) => !FILLERS_ONLY.test(w));
  if (words.length < 2 || real.length < 1) return 'too short';
  if (words.length > 12) return 'too long';
  return null;
}

export function normalizeKey(s: string): string {
  return s.toLowerCase().replace(/'s\b/g, 's').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter((w) => !/^(for|of|the|a|an|and|to|in|with|on)$/.test(w)).sort().join(' ');
}

export function applyRules(lines: string[]): RuleResult[] {
  const seen = new Set<string>();
  return lines.map((original) => {
    let cleaned = stripSymbols(stripDates(stripSymbols(original.toLowerCase())));
    cleaned = cleaned.replace(/\b(for|in|of|and|with|the)\s*$/g, '').trim();
    cleaned = fixTypos(cleaned).replace(/\s+/g, ' ').trim();
    const junk = junkReason(cleaned);
    if (junk) return { original, cleaned, verdict: 'removed' as const, reason: junk };
    const key = normalizeKey(cleaned);
    if (seen.has(key)) return { original, cleaned, verdict: 'removed' as const, reason: 'duplicate after fixing' };
    seen.add(key);
    const changed = cleaned !== original.trim().toLowerCase().replace(/\s+/g, ' ');
    return { original, cleaned, verdict: changed ? 'fixed' as const : 'keep' as const, reason: changed ? 'cleaned' : '' };
  });
}

// Accept an AI rewrite only when it keeps nearly all the original's meaningful words.
export function keepsMeaning(before: string, after: string): boolean {
  const toks = (s: string) => new Set(s.toLowerCase().replace(/'s\b/g, '').split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !FILLERS_ONLY.test(w)));
  const a = toks(before); const b = toks(after);
  if (a.size === 0 || b.size === 0) return false;
  let shared = 0;
  for (const w of a) if (b.has(w) || [...b].some((x) => x.startsWith(w.slice(0, 4)))) shared++;
  return shared / a.size >= 0.6 && b.size <= a.size + 2;
}
