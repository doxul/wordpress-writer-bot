// Creator Connections product tagging: one Llama 3.1 8B call per product on import; rules fallback.
export const CREATOR_TAG_MODEL = 'meta-llama/Meta-Llama-3.1-8B-Instruct';
export interface CreatorTags { audience_tags: string[]; keywords: string[] }
const GENDERS = ['men', 'women', 'unisex'];
const AGES = ['baby', 'kid', 'teen', 'adult', 'senior'];
const RECIPIENTS = new Set('dad father husband boyfriend brother son uncle grandpa grandfather nephew mom mother wife girlfriend sister daughter aunt grandma grandmother niece coworker boss teacher friend'.split(' '));
const clean = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim();
const uniq = (xs: string[]) => [...new Set(xs.filter((x) => x && x.length <= 30))];

export function normalizeTags(raw: unknown): CreatorTags | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const arr = (k: string) => (Array.isArray(r[k]) ? (r[k] as unknown[]) : typeof r[k] === 'string' ? [r[k]] : []).map(clean);
  const gender = arr('gender').map((g) => g === 'man' || g === 'male' || g === 'mens' ? 'men' : g === 'woman' || g === 'female' || g === 'womens' ? 'women' : g).filter((g) => GENDERS.includes(g));
  const age = arr('age').map((a) => a === 'kids' || a === 'child' || a === 'children' ? 'kid' : a === 'adults' ? 'adult' : a).filter((a) => AGES.includes(a));
  const recipients = arr('recipients').filter((x) => RECIPIENTS.has(x));
  const keywords = uniq([...arr('product_type'), ...arr('themes')]).slice(0, 12);
  if (!gender.length && !age.length && !keywords.length) return null;
  return { audience_tags: uniq([...gender, ...age, ...recipients]), keywords };
}

export function parseTagReply(text: string): CreatorTags | null {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return normalizeTags(JSON.parse(m[0])); } catch { return null; }
}

const TYPES = 'watch wallet bag backpack necklace bracelet ring earring perfume cologne headphone earbud speaker mug tumbler knife lamp blanket pillow shirt hoodie jacket sock shoe sneaker belt hat sunglass toy puzzle game book camera drone charger massager grill tool kit set candle'.split(' ');
export function ruleTags(title: string, category = ''): CreatorTags {
  const t = ` ${clean(`${title} ${category}`)} `;
  const audience: string[] = [];
  const men = /\b(men|mens|man|male|him|dad|father|husband|boyfriend)\b/.test(t);
  const women = /\b(women|womens|woman|female|her|mom|mother|wife|girlfriend|ladies)\b/.test(t);
  if (men && !women) audience.push('men'); else if (women && !men) audience.push('women'); else if (/\bunisex\b/.test(t)) audience.push('unisex');
  if (/\b(baby|infant|toddler)\b/.test(t)) audience.push('baby'); else if (/\b(kid|kids|child|children|boys|girls)\b/.test(t)) audience.push('kid'); else if (/\b(teen|teens)\b/.test(t)) audience.push('teen'); else if (audience.length) audience.push('adult');
  const keywords = TYPES.filter((w) => new RegExp(`\\b${w}e?s?\\b`).test(t));
  for (const w of ['luxury', 'waterproof', 'leather', 'gold', 'fitness', 'golf', 'travel', 'gaming', 'kitchen', 'office', 'outdoor']) if (t.includes(` ${w} `)) keywords.push(w);
  return { audience_tags: uniq(audience), keywords: uniq(keywords).slice(0, 12) };
}

export function tagPrompt(p: { title: string; category?: string; features?: string[] }) {
  return `Classify this Amazon product for gift-guide matching. Reply with ONLY JSON:
{"gender":["men"|"women"|"unisex"],"age":["baby"|"kid"|"teen"|"adult"|"senior"],"recipients":["dad","husband",...],"product_type":["watch",...],"themes":["luxury","golf",...]}
Use short lowercase words. product_type = what the item is (1-3 words). themes = interests/occasions it suits (max 6).
Title: ${p.title}
Category: ${p.category || ''}
Features: ${(p.features || []).slice(0, 5).join(' | ').slice(0, 800)}`;
}
