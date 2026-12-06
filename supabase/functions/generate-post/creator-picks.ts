import { audienceGender, audienceAge, productConflictsAudience, productConflictsAge } from './listicle-top3.ts';

export interface CreatorCandidate {
  id: string; asin: string; title: string; audience_tags: string[]; keywords: string[];
  active: boolean; commission_pct: number | null; ends_at: string | null;
  use_count: number; last_used_at?: string | null;
  campaign: { commission_pct: number; starts_at: string; ends_at: string; archived: boolean; site_ids: string[] };
}
const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean).map((w) => w === 'golfers' || w === 'golfer' ? 'golf' : w.endsWith('ies') ? w.slice(0, -3) + 'y' : /(ch|sh|x)es$/.test(w) ? w.slice(0, -2) : w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w).join(' ');
const AUDIENCE = new Set(('gift idea best luxury unique cool birthday christmas anniversary wedding retirement present for a an the and of to adult male female unisex year old men man woman women father dad mother mom uncle aunt grandfather grandpa grandmother grandma husband wife boyfriend girlfriend brother sister him her son daughter nephew niece boy girl kid child teen teenager friend coworker boss teacher recipient who love lover loving like enthusiast fan').split(' '));
function demographics(text: string) {
  const normalized = normalize(text);
  const gender = audienceGender(normalized) || (/\bmale\b/.test(normalized) ? 'male' : /\bfemale\b/.test(normalized) ? 'female' : null);
  const age = audienceAge(normalized) || (/\b(uncle|aunt|adult)\b/.test(normalized) ? 'adult' : /\b(boy|girl|child)\b/.test(normalized) ? 'kid' : null);
  return { gender, age };
}
export function creatorActive(p: CreatorCandidate, now: number, siteId: string): boolean {
  const c = p.campaign;
  return p.active && !c.archived && Date.parse(c.starts_at) <= now && Date.parse(c.ends_at) > now && (!p.ends_at || Date.parse(p.ends_at) > now) && (!c.site_ids.length || c.site_ids.includes(siteId));
}
export function matchCreatorProducts(topic: string, products: CreatorCandidate[], now: number, siteId: string): CreatorCandidate[] {
  const normalized = normalize(topic);
  const who = demographics(topic);
  const specific = normalized.split(' ').filter((w) => !AUDIENCE.has(w) && !/^\d+$/.test(w));
  const matched = products.filter((p) => {
    if (!creatorActive(p, now, siteId)) return false;
    // Untagged inventory must not become an unrelated high-commission catch-all.
    if (!p.audience_tags.length && !p.keywords.length) return false;
    const productWho = demographics(p.audience_tags.join(' ') || p.title);
    if (who.gender && productWho.gender && who.gender !== productWho.gender) return false;
    if (who.age && productWho.age && who.age !== productWho.age) return false;
    if (productConflictsAudience(p.title, who.gender) || productConflictsAge(p.title, who.age)) return false;
    if (who.age === 'kid' && demographics(p.title).age === 'adult') return false;
    if (!specific.length) return p.audience_tags.length > 0 && (!!who.gender || !!who.age) && (productWho.gender === who.gender || /\bunisex\b/.test(normalize(p.audience_tags.join(' '))) || productWho.age === who.age);
    const tagged = new Set(normalize(`${p.keywords.join(' ')} ${p.title}`).split(' '));
    return specific.every((word) => tagged.has(word));
  });
  matched.sort((a, b) => (b.commission_pct ?? b.campaign.commission_pct) - (a.commission_pct ?? a.campaign.commission_pct)
    || a.use_count - b.use_count || Date.parse(a.last_used_at || '1970-01-01') - Date.parse(b.last_used_at || '1970-01-01') || a.id.localeCompare(b.id));
  const seen = new Set<string>();
  return matched.filter((p) => { const asin = p.asin.toUpperCase(); if (seen.has(asin)) return false; seen.add(asin); return true; });
}
export function mergeCreatorFirst<T extends { asin: string }>(creator: T[], amazon: T[], maxCount: number): T[] {
  const seen = new Set<string>();
  return [...creator, ...amazon].filter((p) => { const asin = p.asin.toUpperCase(); if (seen.has(asin)) return false; seen.add(asin); return true; }).slice(0, maxCount);
}