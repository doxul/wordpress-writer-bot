// Listicle 2027 Amazon-first search helpers: Amazon's own ranking is trusted; only
// clearly unusable items are removed and looser phrases top up thin topics.
import { top3BroaderQueries, productConflictsAudience, productConflictsAge } from './listicle-top3.ts';

export const L27_POOL_GOAL = 35;

const singular = (w: string) => w.endsWith('ies') ? w.slice(0, -3) + 'y' : /(ss|us)$/.test(w) ? w : w.endsWith('s') ? w.slice(0, -1) : w;

/** Looser phrases tried in order after the exact keyword, most specific first. */
export function l27FallbackQueries(keyword: string): string[] {
  const q = (keyword || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const out: string[] = [];
  const add = (s: string) => { s = s.replace(/\s+/g, ' ').trim(); if (s && s !== q && s.split(' ').length >= 2 && !out.includes(s)) out.push(s); };
  top3BroaderQueries(q).forEach(add);
  const m = q.match(/^(.*?)\s*\bgifts?\s+for\s+(.+)$/);
  if (m) {
    const lead = m[1].trim();
    const who = m[2].trim();
    const words = who.split(' ');
    if (!lead && words.length <= 2) add(`${who} gifts`);
    if (/\bhim\b/.test(who)) { add(q.replace(/\bhim\b/, 'men')); add(q.replace(/\bhim\b/, 'husband')); }
    if (/\bher\b/.test(who)) { add(q.replace(/\bher\b/, 'women')); add(q.replace(/\bher\b/, 'wife')); }
    const last = words[words.length - 1];
    if (singular(last) !== last) add(`${lead ? lead + ' ' : ''}gifts for ${[...words.slice(0, -1), singular(last)].join(' ')}`);
    if (lead) add(`gifts for ${who}`); // recipient only
    if (lead) add(`${lead} gifts`); // occasion/theme only
    if (words.length > 1) add(`gifts for ${last}`);
  }
  return out.slice(0, 6);
}

const REJECT = /\b(gift ?cards?|e-?gift|egift|kindle edition|ebook|e-book|digital (code|download)|download code|subscription|renewed|refurbished|pre-?owned|used -)\b/i;

/** Light safety check only: real photo + product link, not a gift card/digital/used item, not for the wrong audience. */
export function l27KeepProduct(p: { title?: string; imageUrl?: string; detailPageUrl?: string }, gender: 'male' | 'female' | null, age: 'adult' | 'kid' | null): boolean {
  const t = p.title || '';
  if (!p.imageUrl || !/\/dp\//i.test(p.detailPageUrl || '')) return false;
  if (REJECT.test(t)) return false;
  if (productConflictsAudience(t, gender)) return false;
  if (age === 'adult' && productConflictsAge(t, age)) return false;
  return true;
}
