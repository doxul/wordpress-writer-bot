// Layout helpers for the "Listicle Template with 3 Best Products" (type listicle_top3).
// The original listicle layout lives in index.ts and is untouched.

export interface Top3Product {
  title: string;
  imageUrl: string;
  url: string;
  price?: string;
  rating?: number;
  reviewCount?: number;
}

export interface ProductExtras {
  long: string;
  pros: string[];
  cons: string[];
}

export function parsePrice(price?: string): number | null {
  if (!price) return null;
  const m = price.replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
  if (!m) return null;
  const n = parseFloat(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Amazon popularity score: stars weighted by log of review count; null when unrated. */
export function reviewScore(rating?: number, reviewCount?: number): number | null {
  if (!rating || rating <= 0) return null;
  return rating * Math.log10(1 + Math.max(0, reviewCount || 0));
}

/** Indexes [editorsPick, bestOverall, alsoGood] = [2nd, 1st, 3rd] best rated/reviewed.
 *  Unrated products rank after rated ones in list order; price is ignored. */
export function pickTop3ByReviews(items: { rating?: number; reviewCount?: number }[]): number[] {
  const ranked = items
    .map((p, i) => ({ i, v: reviewScore(p.rating, p.reviewCount) }))
    .sort((a, b) => {
      if (a.v === null && b.v === null) return a.i - b.i;
      if (a.v === null) return 1;
      if (b.v === null) return -1;
      return b.v - a.v || a.i - b.i;
    })
    .slice(0, 3)
    .map((r) => r.i);
  if (ranked.length < 3) return ranked;
  return [ranked[1], ranked[0], ranked[2]];
}

/** Same output order as pickTop3ByReviews, but ranks by position in Amazon's
 *  "highest customer reviews" sorted results (ASINs). Products not found there
 *  fall back to pickTop3ByReviews ordering. */
export function pickTop3ByReviewOrder(items: { asin?: string; rating?: number; reviewCount?: number }[], reviewOrder: string[]): number[] {
  const pos = new Map<string, number>();
  reviewOrder.forEach((a, k) => { const u = (a || '').toUpperCase(); if (u && !pos.has(u)) pos.set(u, k); });
  const fallback = pickTop3ByReviews(items);
  const fbRank = fallback.length >= 3 ? [fallback[1], fallback[0], fallback[2]] : fallback;
  const ranked = items.map((p, i) => ({ i, k: pos.get((p.asin || '').toUpperCase()) }))
    .filter((r) => r.k !== undefined).sort((a, b) => a.k! - b.k!).map((r) => r.i);
  for (const i of fbRank) if (!ranked.includes(i)) ranked.push(i);
  for (let i = 0; i < items.length && ranked.length < 3; i++) if (!ranked.includes(i)) ranked.push(i);
  const top = ranked.slice(0, 3);
  if (top.length < 3) return top;
  return [top[1], top[0], top[2]];
}

/** Returns indexes [editorsPick, bestOverall, alsoGood] = [2nd, 1st, 3rd] most expensive. */
export function pickTop3ByPrice(prices: (string | undefined)[]): number[] {
  const ranked = prices
    .map((p, i) => ({ i, v: parsePrice(p) }))
    .sort((a, b) => {
      if (a.v === null && b.v === null) return a.i - b.i;
      if (a.v === null) return 1;
      if (b.v === null) return -1;
      return b.v - a.v || a.i - b.i;
    })
    .slice(0, 3)
    .map((r) => r.i);
  if (ranked.length < 3) return ranked;
  return [ranked[1], ranked[0], ranked[2]];
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const BADGES = ["Editor's Pick", 'Best Overall', 'Also Good'];
const SCORES = ['9.4', '9.6', '9.2'];

/** CSS that recolours every "Buy on Amazon" button; empty when no valid #hex colour is chosen. */
export function amazonButtonStyle(color?: string | null): string {
  const c = (color || '').trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(c)) return '';
  return `<style>.amzbutton{background:${c} !important;background-color:${c} !important;border-color:${c} !important;}</style>`;
}

/** Google font link + CSS applying the chosen font inside `.top3-post`; empty for missing/unsafe names. */
export function top3FontStyle(font?: string | null): string {
  const f = (font || '').trim();
  if (!/^[A-Za-z][A-Za-z ]{1,39}$/.test(f)) return '';
  return `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${encodeURIComponent(f)}:wght@400;600;700&display=swap"><style>.top3-post,.top3-post h2,.top3-post h3,.top3-post p,.top3-post li,.top3-post a{font-family:'${f}',sans-serif !important;}</style>`;
}

export function buildTop3Section(topic: string, cards: Top3Product[]): string {
  if (cards.length < 3) return '';
  const items = cards.map((p, k) => {
    const center = k === 1;
    return `<div class="top3-card${center ? ' top3-best' : ''}" style="flex:1 1 0;min-width:0;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;padding:20px 16px;text-align:center;">
  <div style="display:inline-block;background:${center ? '#FA5FAA' : '#1a202c'};color:#ffffff;font-size:13px;font-weight:700;padding:4px 12px;border-radius:999px;margin-bottom:12px;">${BADGES[k]}</div>
  ${p.imageUrl ? `<img src="${p.imageUrl}" alt="${esc(p.title)}" style="max-width:100%;height:170px;object-fit:contain;box-shadow:none !important;" />` : ''}
  <p style="font-weight:700;font-size:1rem;margin:12px 0 6px 0;line-height:1.35;color:#1a202c;">${esc(p.title)}</p>
  <p style="font-size:1.1rem;font-weight:700;color:#FA5FAA;margin:0 0 12px 0;">${SCORES[k]}/10</p>
  <a href="${p.url}" target="_blank" rel="noopener noreferrer nofollow" class="amzbutton" style="text-decoration:none !important;">Buy on Amazon</a>
</div>`;
  });
  return `<style>
.top3-row{display:flex;gap:30px;align-items:center;padding:24px 12px;}
.top3-card{transition:transform .2s ease,box-shadow .2s ease;box-shadow:0 6px 18px rgba(0,0,0,.10);position:relative;}
.top3-card{transform:scale(.9);}
.top3-card:hover{transform:scale(.95);box-shadow:0 10px 26px rgba(0,0,0,.14);}
.top3-best{transform:scale(1.08);z-index:1;box-shadow:0 10px 28px rgba(0,0,0,.16);}
.top3-best:hover{transform:scale(1.13);box-shadow:0 14px 34px rgba(0,0,0,.20);}
.top3-img{transition:transform .2s ease;}
.top3-img:hover{transform:scale(1.05);}
@media (max-width:768px){
  .top3-row{overflow-x:auto;scroll-snap-type:x mandatory;-webkit-overflow-scrolling:touch;padding-bottom:8px;}
  .top3-row .top3-card{transform:none;}
  .top3-row .top3-card{flex:0 0 85% !important;scroll-snap-align:center;}
  .top3-row .top3-best{order:-1;transform:none;}
  .top3-row .top3-best:hover{transform:scale(1.05);}
}
</style>
<h2 style="font-size:1.6rem;font-weight:700;color:#1a202c;margin:40px 0 20px 0;text-align:center;">Our Top 3 Picks</h2>
<div class="top3-row">
${items.join('\n')}
</div>`;
}

export function buildTop3ProductBlock(
  num: number,
  p: Top3Product,
  shortDesc: string,
  extras?: ProductExtras,
): string {
  const paras = (t: string) =>
    t.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean).map((x) => `<p style="margin:0 0 15px 0;">${x}</p>`).join('');
  // One description paragraph under the button (the template's Product Prompt writes it).
  const oneParagraph = (t: string) => {
    // Keep the writer's own paragraph breaks (the template prompt may ask for 2 small paragraphs).
    return t.split(/\n\s*\n/).map((y) => y.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean)
      .map((y) => `<p style="margin:0 0 15px 0;">${y}</p>`).join('');
  };
  const list = (label: string, items: string[]) =>
    items.length
      ? `<p class="top3-proscons" style="font-size:1.1rem;font-weight:700;margin:18px 0 8px 0;line-height:1.5em;">${label}:</p><ul style="margin:0 0 15px 20px;line-height:1.8;">${items.map((i) => `<li style="line-height:1.8;">${esc(i)}</li>`).join('')}</ul>`
      : '';
  return `
<div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:8px;padding:25px;margin:30px 0;">
  <h3 class="amztitle" style="font-size:1.3rem;font-weight:700;color:#1a202c;margin:0 0 20px 0;">${num}. ${esc(p.title)}</h3>
  ${p.imageUrl ? `<div style="display:flex;justify-content:center;text-align:center;margin:0 auto 18px auto;"><img class="amznimage top3-img" src="${p.imageUrl}" alt="${esc(p.title)}" style="display:block;margin:0 auto;max-width:500px;width:100%;height:auto;box-shadow:none !important;transition:transform .2s ease;" onmouseover="this.style.transform='scale(1.05)'" onmouseout="this.style.transform='scale(1)'" /></div>` : ''}
  <div style="display:flex;justify-content:center;text-align:center;margin:0 auto 20px auto;"><a href="${p.url}" target="_blank" rel="noopener noreferrer nofollow sponsored" class="amzbutton" style="display:inline-block;margin:0 auto;text-decoration:none !important;">Buy on Amazon</a></div>
  ${oneParagraph(shortDesc)}
  ${extras ? list('Pros', extras.pros) + list('Cons', extras.cons) : ''}
</div>`;
}

/** True when a product description is the writer refusing or commenting on the
 *  task ("does not match the topic… Skipping this product") instead of prose. */
export function isRefusalDescription(text: string): boolean {
  const t = (text || '').toLowerCase();
  return /\b(does not|doesn't|do not|don't) (match|fit|align with|relate to) (the|this) (topic|keyword|recipient)|\bskipping (this|the) (product|item)|\b(i can(?:'t|not)|i'm unable to|i am unable to|as an ai)\b|\bthis product (is not|isn't) (suitable|relevant|appropriate) for\b|\binstead of ["']?best gift/.test(t);
}

/** Description groups for listicle_top3: small batches so a small writer model
 *  describes each item instead of blending or copying text across 10 products. */
export const TOP3_DESC_CHUNK = 2;
export function chunkIndexes(count: number, size = TOP3_DESC_CHUNK): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < count; i += size) out.push(Array.from({ length: Math.min(size, count - i) }, (_, k) => i + k));
  return out;
}

export function buildExtrasPrompt(topic: string, titles: string[]): string {
  return `Topic: ${topic}

For each product below write: 3-4 short pros and 2 short cons. Plain conversational American English, no em dashes, no asterisks, no quotes, no prices, no invented specifications.

Return ONLY a JSON array, one object per product in the same order:
[{"pros":["..."],"cons":["..."]}]

Products:
${titles.map((t, i) => `${i + 1}. ${t}`).join('\n')}`;
}

export function parseExtras(raw: string, count: number): (ProductExtras | undefined)[] {
  const out: (ProductExtras | undefined)[] = new Array(count).fill(undefined);
  const start = raw.indexOf('[');
  const end = raw.lastIndexOf(']');
  if (start < 0 || end <= start) return out;
  try {
    const arr = JSON.parse(raw.slice(start, end + 1));
    if (!Array.isArray(arr)) return out;
    const strs = (v: unknown) =>
      Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).map((x: string) => x.replace(/\*/g, '').trim()).slice(0, 4) : [];
    for (let i = 0; i < count; i++) {
      const o = arr[i];
      if (!o || typeof o !== 'object') continue;
      const long = typeof o.long === 'string' ? o.long.replace(/\*/g, '').trim() : '';
      const pros = strs(o.pros);
      const cons = strs(o.cons).slice(0, 2);
      if (!long && !pros.length && !cons.length) continue;
      out[i] = { long, pros, cons };
    }
  } catch {
    // unreadable output: products render without extras
  }
  return out;
}

/** Drops AI lead-in lines like "Here are the two intro paragraphs:" from the intro. */
export function stripIntroPreamble(text: string): string {
  return text
    .split('\n')
    .filter((l) => !/^\s*(?:<p>)?\s*(?:sure[,!.]?\s*)?here(?:'s| is| are)\b[^\n]{0,160}:\s*(?:<\/p>)?\s*$/i.test(l))
    .join('\n')
    .trim();
}

/** The one Amazon search phrase for listicle_top3: the title minus editorial
 *  prefixes ("Best", "Top 10") and years, keeping "for"/"who"/"loves". */
export function top3AmazonQuery(title: string): string {
  let s = (title || '').toLowerCase().replace(/[^\w\s&'-]/g, ' ').replace(/\s+/g, ' ').trim();
  const lead = /^(the |our |my |best |top \d+ |top |\d+ best |\d+ top |ultimate (guide to )?|guide to )/;
  let prev = '';
  while (prev !== s) { prev = s; s = s.replace(lead, ''); }
  s = s.replace(/\b(19|20)\d{2}\b/g, ' ').replace(/\b(in|for)\s*$/, '').replace(/\s+/g, ' ').trim();
  return s || (title || '').toLowerCase().trim();
}

/** Top 3 = Amazon's first 3 results, returned as [editorsPick, bestOverall, alsoGood]
 *  = [2nd, 1st, 3rd] to match buildTop3Section's card order. */
/** Lower-list order: non-top products first (Amazon order), top picks last. */
export function listOrderTopLast(count: number, top3Idx: number[]): number[] {
  const top = [...new Set(top3Idx)].filter((i) => i >= 0 && i < count).sort((a, b) => a - b);
  return [...Array.from({ length: count }, (_, i) => i).filter((i) => !top.includes(i)), ...top];
}

export function pickTop3ByAmazonOrder(count: number): number[] {
  if (count >= 3) return [1, 0, 2];
  return Array.from({ length: Math.max(0, count) }, (_, i) => i);
}

const MALE_WORDS = ['grandpa','grandfather','dad','father','husband','brother','uncle','boyfriend','son','nephew','men','man','him','his','guy','guys','boy','boys','papa','grandad','granddad','fiance','groom'];
const FEMALE_WORDS = ['grandma','grandmother','mom','mother','mum','wife','sister','aunt','girlfriend','daughter','niece','women','woman','her','she','lady','ladies','girl','girls','mama','granny','fiancee','bride','womens'];
const words = (s: string) => (s || '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);

/** Who a gift topic is for: 'male', 'female' or null when unclear/mixed. */
export function audienceGender(topic: string): 'male' | 'female' | null {
  const w = words(topic);
  const m = w.some((x) => MALE_WORDS.includes(x));
  const f = w.some((x) => FEMALE_WORDS.includes(x));
  return m === f ? null : (m ? 'male' : 'female');
}

/** True when a product title is clearly for the opposite gender of the audience. */
export function productConflictsAudience(title: string, gender: 'male' | 'female' | null): boolean {
  if (!gender) return false;
  const opposite = gender === 'male' ? FEMALE_WORDS : MALE_WORDS;
  return words(title).some((x) => opposite.includes(x));
}

/** Accept a writer-picked product name only if every word comes from Amazon's own
 *  product name (no invented words) and it has 2–12 words; ALL CAPS → Title Case. */
export function nameFromAmazonTitle(candidate: string, amazonTitle: string): string | null {
  const tok = (s: string) => (s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  const c = (candidate || '').split('\n').map((l) => l.trim()).find(Boolean)?.replace(/^["'*\s]+|["'*.\s]+$/g, '') || '';
  const cw = tok(c);
  if (cw.length < 2 || cw.length > 12) return null;
  const src = new Set(tok(amazonTitle));
  if (!cw.every((w) => src.has(w))) return null;
  if (cw.some((w) => w === 'gift' || w === 'gifts')) return null;
  let out = c.replace(/\s+for\s+(men|women|him|her)\b/gi, '').replace(/^\d+(\.\d+)?\s*(oz|ft|in|inch|x\s*\d+)?\s+/i, '').replace(/\s+/g, ' ').trim();
  if (tok(out).length < 2) return null;
  const small = new Set(['a','an','and','for','of','the','to','with','in','on','or']);
  if (out === out.toUpperCase() || out === out.toLowerCase()) {
    out = out.toLowerCase().split(' ').map((w, i) => (i > 0 && small.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
  }
  return out;
}

const KID_WORDS = ['toddler','toddlers','baby','babies','infant','infants','newborn','kids','kid','preschool','preschooler','nursery','teether','teething'];
const KID_AGE_RE = /\bages?\s*[1-9]\s*(?:\+|-|to)|\b[1-9]\s*-\s*(?:[1-9]|1[0-2])\s*(?:year|yr)s?\b|\b(?:1|2|3|4|5|6|7|8|9|10|11|12)\s*(?:year|yr)s?\s*old\s*(?:boys?|girls?|kids?)/i;

/** 'adult' when a gift topic is for a teen/adult (19 year old, dad, grandpa, men, college);
 *  'kid' when it is for children; null when unclear. */
export function audienceAge(topic: string): 'adult' | 'kid' | null {
  const t = (topic || '').toLowerCase();
  const w = words(t);
  if (w.some((x) => ['toddler','toddlers','baby','babies','infant','newborn','kid','kids','child','children','preschooler'].includes(x))) return 'kid';
  const age = t.match(/\b(\d{1,3})\s*(?:-|\s)?\s*(?:year|yr)s?\s*-?\s*old\b/);
  if (age) return Number(age[1]) >= 13 ? 'adult' : 'kid';
  const adult = ['dad','father','mom','mother','grandpa','grandma','grandfather','grandmother','men','women','man','woman','husband','wife','boyfriend','girlfriend','coworker','coworkers','boss','teacher','coach','college','retirement','retired','adult','adults','teen','teens','teenager','teenagers','him','her','nurse','doctor'];
  return w.some((x) => adult.includes(x)) ? 'adult' : null;
}

/** True when a product title is clearly for babies/young kids but the audience is a teen/adult. */
export function productConflictsAge(title: string, age: 'adult' | 'kid' | null): boolean {
  if (age !== 'adult') return false;
  return words(title).some((x) => KID_WORDS.includes(x)) || KID_AGE_RE.test(title || '') || /\bbubble\s+(?:lawn\s*)?(?:mower|machine|blower|gun|wand)s?\b/i.test(title || '');
}

// Words that describe the occasion/audience but never name the item itself.
const GENERIC_NAME_WORDS = new Set(['a','an','and','for','of','the','to','with','in','on','or','by','from','your','my','our','gift','gifts','idea','ideas','birthday','bday','happy','women','woman','men','man','her','him','his','she','he','girl','girls','boy','boys','year','years','old','yr','unique','cool','funny','best','perfect','great','cute','vintage','th','st','nd','rd','mom','dad','grandma','grandpa','wife','husband','son','daughter','friend','friends','female','male','ladies','lady','guys','teens','teen','presents','present','christmas','anniversary','retirement','day','mothers','fathers','valentines','turning','fabulous','decorations','gifting']);
const tokName = (s: string) => (s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);

/** Accept a writer-rewritten product name: 3–8 words, must contain at least one
 *  item word (not occasion/audience filler) that also appears in Amazon's name,
 *  no "gift(s)", not the post title, not already used in this post. Returns the
 *  tidied name or null. */
export function acceptProductName(candidate: string, amazonTitle: string, topic: string, taken: Set<string>): string | null {
  let c = (candidate || '').split('\n').map((l) => l.trim()).find(Boolean) || '';
  c = c.replace(/^(?:product\s*name|name)\s*:\s*/i, '').replace(/^["'*\s]+|["'*.\s]+$/g, '').replace(/\s+/g, ' ').trim();
  const cw = tokName(c);
  if (cw.length < 3 || cw.length > 8) return null;
  if (cw.includes('gift') || cw.includes('gifts')) return null;
  const src = new Set(tokName(amazonTitle).map((w) => w.replace(/s$/, '')));
  const itemWords = cw.filter((w) => !GENERIC_NAME_WORDS.has(w) && !/^\d+$/.test(w) && !/^\d+(st|nd|rd|th)$/.test(w));
  if (!itemWords.some((w) => src.has(w.replace(/s$/, '')))) return null;
  const key = cw.join(' ');
  if (key === tokName(topic).join(' ') || taken.has(key)) return null;
  if (c === c.toUpperCase() || c === c.toLowerCase()) {
    const small = new Set(['a','an','and','for','of','the','to','with','in','on','or']);
    c = c.toLowerCase().split(' ').map((w, i) => (i > 0 && small.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
  }
  return c;
}
export const productNameKey = (s: string) => tokName(s).join(' ');

/** Last-resort name check for Amazon names that never say what the item is
 *  ("Birthday Gifts for Women Her Cool 80 Year Old"): 3–8 words with at least one
 *  real item word (not occasion/audience filler), no "gift(s)", unique. */
export function acceptLooseProductName(candidate: string, topic: string, taken: Set<string>): string | null {
  const c = (candidate || '').split('\n').map((l) => l.trim()).find(Boolean)?.replace(/^(?:product\s*name|name)\s*:\s*/i, '').replace(/^["'*\s]+|["'*.\s]+$/g, '').replace(/\s+/g, ' ').trim() || '';
  const cw = tokName(c);
  if (cw.length < 3 || cw.length > 8 || cw.includes('gift') || cw.includes('gifts')) return null;
  if (!cw.some((w) => !GENERIC_NAME_WORDS.has(w) && !/^\d/.test(w))) return null;
  const key = cw.join(' ');
  if (key === tokName(topic).join(' ') || taken.has(key) || c === c.toUpperCase()) return null;
  return c;
}

// ---- Product fact sheet (Amazon details for the writer) ----
export interface FactSource {
  title: string;
  features?: string[];
  brand?: string;
  productGroup?: string;
  color?: string;
  size?: string;
  unitCount?: number;
}

const FACT_FILLER = /\b((perfect|best|great|unique|ideal|cool|funny)\s+)?([\w']+\s+)?(birthday\s+)?gifts?\s+(ideas?\s+)?(for|to)\s+(her|him|[\w']+)(\s*,\s*[\w']+)*(\s+(on|for)\s+(her|his|their)\s+[\w']+)?/gi;

function cleanBullet(b: string): string {
  const stripped = b.replace(/【[^】]*】|\[[^\]]*\]/g, '');
  const out = stripped.replace(FACT_FILLER, '');
  if (out.length < stripped.length && out.replace(/\W+/g, ' ').trim().length < 35) return '';
  return out
    .replace(/[\u2600-\u27BF\u{1F300}-\u{1FAFF}]/gu, '')
    .replace(/\s+/g, ' ').replace(/^[\s:,\-–—]+/, '').trim();
}

/** Short, filler-free fact sheet so the writer knows what the item really is. */
export function productFactSheet(p: FactSource, maxChars = 450): string {
  const lines: string[] = [];
  if (p.brand) lines.push(`Brand: ${p.brand}`);
  if (p.productGroup) lines.push(`Category: ${p.productGroup}`);
  const specs = [p.color && `color ${p.color}`, p.size && `size ${p.size}`, p.unitCount && p.unitCount > 1 && `${p.unitCount} pieces`].filter(Boolean);
  if (specs.length) lines.push(`Specs: ${specs.join(', ')}`);
  const seen = new Set<string>();
  let used = lines.join('\n').length;
  for (const raw of (p.features || []).slice(0, 8)) {
    const b = cleanBullet(raw);
    const key = b.toLowerCase().slice(0, 40);
    if (b.length < 15 || seen.has(key)) continue;
    seen.add(key);
    const cut = b.length > 160 ? b.slice(0, 157).replace(/\s+\S*$/, '') + '…' : b;
    if (used + cut.length > maxChars || seen.size > 5) break;
    lines.push(`- ${cut}`); used += cut.length + 3;
  }
  return lines.join('\n');
}

const ITEM_WORDS = ['mug','tumbler','cup','glass','glasses','blanket','throw','pillow','socks','shirt','t-shirt','sweatshirt','hoodie','hat','cap','bracelet','necklace','earrings','ring','watch','wallet','bag','tote','backpack','candle','frame','album','journal','notebook','book','puzzle','game','cards','lamp','light','speaker','headphones','earbuds','charger','knife','tool','kit','set','box','basket','plaque','sign','ornament','keychain','bottle','flask','robe','slippers','scarf','gloves','apron','planter','pot','plant','towel','jar','bowl','plate','coaster','coasters','decor','statue','figurine','print','poster','canvas','tray','organizer','stand','holder','opener','shaker','grill','camera','drone','umbrella','mat','chair','jewelry','perfume','lotion','spa','makeup','brush','mirror','pen','clock'];

// ---- Product type detection (drift guard) ----
// Keyword-stuffed Amazon names carry several item words ("Charm Keychain … Cosmetology Jewelry").
// The old rule demanded the LAST one, so correct descriptions were rejected and re-billed as repairs.

/** Category words that name the product only when nothing more specific does. */
const WEAK_TYPES = new Set(['decor', 'jewelry', 'tool']);
/** Words that describe the next item word rather than name the product ("makeup bag", "jewelry box"). */
const MODIFIER_TYPES = new Set(['makeup', 'canvas', 'glass', 'jewelry', 'tool', 'pen', 'watch', 'plant', 'spa', 'book', 'game', 'camera', 'knife', 'bottle']);
/** Everything after these words is an accessory or bundled extra, not the product itself. */
const ACCESSORY_MARKERS = new Set(['with', 'includes', 'including', 'plus']);
/** Other names a writer may reasonably use for a product type (matched as whole words). */
const TYPE_SYNONYMS: Record<string, string[]> = {
  mug: ['cup'], cup: ['mug'], tumbler: ['cup', 'mug'],
  necklace: ['jewelry', 'pendant'], bracelet: ['jewelry', 'bangle'], earrings: ['jewelry'], ring: ['jewelry'],
  keychain: ['key chain', 'keyring', 'key ring'],
  'wall art': ['artwork', 'painting', 'poster', 'art print', 'canvas print'],
  poster: ['artwork', 'wall art', 'art print'], print: ['artwork', 'poster', 'wall art'],
  tote: ['bag'], backpack: ['bag', 'rucksack'], bag: ['tote', 'pouch'],
  throw: ['blanket'], journal: ['notebook', 'diary'], notebook: ['journal'],
  earbuds: ['headphones', 'earphones'], headphones: ['earbuds', 'headset'],
  flask: ['bottle'], bottle: ['flask'],
  statue: ['figurine', 'sculpture'], figurine: ['statue', 'sculpture'],
  plaque: ['sign'], sign: ['plaque'], planter: ['pot'], pot: ['planter'],
  shirt: ['tee'], 't-shirt': ['shirt', 'tee', 'tshirt'], hoodie: ['sweatshirt'], sweatshirt: ['hoodie'],
  robe: ['bathrobe'], perfume: ['fragrance', 'cologne'], hat: ['cap', 'beanie'], cap: ['hat'],
};

/** Previous rule, kept as the safe fallback: the last item word in the name, else in the first bullets. */
function lastItemWord(p: FactSource): string | null {
  const scan = (t: string) => {
    const words = t.toLowerCase().replace(/[^a-z\- ]+/g, ' ').split(/\s+/);
    let hit: string | null = null;
    for (const w of words) if (ITEM_WORDS.includes(w) && w !== 'set' && w !== 'kit') hit = w;
    return hit;
  };
  return scan(p.title) || scan((p.features || []).slice(0, 2).join(' '));
}

const typeToken = (w: string): string | null => {
  if (w === 'wall-art') return 'wall art';
  if (ITEM_WORDS.includes(w)) return w;
  if (w.length > 3 && w.endsWith('es') && ITEM_WORDS.includes(w.slice(0, -2))) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && ITEM_WORDS.includes(w.slice(0, -1))) return w.slice(0, -1);
  return null;
};

/** Specific product types named in a text, in order; packaging, category, modifier and accessory words are left out. */
function specificTypes(text: string): string[] {
  const tokens = (text || '').toLowerCase().replace(/\bwall\s+art\b/g, 'wall-art').replace(/\bkey\s+(?:chain|ring)(s?)\b/g, 'keychain$1')
    .replace(/[^a-z\- ]+/g, ' ').split(/\s+/).filter(Boolean);
  const types = tokens.map(typeToken);
  const pick = (from: number, to: number) => {
    const out: string[] = [];
    for (let i = from; i < to; i++) {
      const t = types[i];
      if (!t || t === 'set' || WEAK_TYPES.has(t)) continue;
      if ((t === 'basket' || t === 'box') && tokens[i - 1] === 'gift') continue;
      if (MODIFIER_TYPES.has(t) && types[i + 1] && types[i + 1] !== 'set') continue;
      if (tokens[i - 1] === 'for') continue;
      if (!out.includes(t)) out.push(t);
    }
    return out;
  };
  const cut = tokens.findIndex((w) => ACCESSORY_MARKERS.has(w));
  const main = pick(0, cut < 0 ? tokens.length : cut);
  return main.length || cut < 0 ? main : pick(cut + 1, tokens.length);
}

/** Product types a correct description may name: `primary` for prompts/names, `accepted` for the drift guard. */
export function itemTypes(p: FactSource): { primary: string | null; accepted: string[] } {
  const last = lastItemWord(p);
  // No type under the old rule means no check, exactly as before: this change only ever removes rejections.
  if (!last) return { primary: null, accepted: [] };
  const specific = specificTypes(p.title);
  const named = specific.filter((t) => t !== 'kit');
  const primary = named.length ? named[named.length - 1] : specific.includes('kit') ? 'kit' : last;
  const accepted = [...specific];
  // The old required word always stays accepted, so this guard is never stricter than before.
  if (last && !accepted.includes(last)) accepted.push(last);
  return { primary, accepted };
}

/** The product's main item word (mug, keychain, wall art…) from the Amazon name, else from bullets. */
export function itemTypeWord(p: FactSource): string | null {
  return itemTypes(p).primary;
}

const typeEsc = (w: string) => w.replace(/[.*+?^${}()|[\]\\\-]/g, '\\$&').replace(/\s+/g, '\\s+');

/** True when the description names none of the product's own types (drifted to other gift talk). */
export function descriptionDrifts(desc: string, p: FactSource): boolean {
  const { accepted } = itemTypes(p);
  if (!accepted.length) return false;
  const text = desc || '';
  // Title words match as a prefix (mug → mugs), synonyms only as whole words (tee must not match teenager).
  if (accepted.some((w) => new RegExp(`\\b${typeEsc(w.replace(/(es|s)$/, ''))}`, 'i').test(text))) return false;
  const synonyms = accepted.flatMap((w) => (w === lastItemWord(p) && WEAK_TYPES.has(w) ? [] : TYPE_SYNONYMS[w] || []));
  return !synonyms.some((w) => new RegExp(`\\b${typeEsc(w)}(?:e?s)?\\b`, 'i').test(text));
}

// ---- Name/description consistency and copy guard ----
const stemW = (w: string) => w.replace(/(es|s)$/, '');

/** True when the name has no real item word (e.g. "Birthday Women"). */
export function isFillerOnlyName(name: string): boolean {
  return !tokName(name).some((w) => !GENERIC_NAME_WORDS.has(w) && !/^\d/.test(w));
}

/** The name's known item words (mug, tote…) must appear in the description. */
export function nameMatchesDescription(name: string, desc: string): boolean {
  if (!desc) return true;
  const items = tokName(name).filter((w) => ITEM_WORDS.includes(w) && w !== 'set' && w !== 'kit');
  if (!items.length) return true;
  const d = new Set(tokName(desc).map(stemW));
  return items.some((w) => d.has(stemW(w)));
}

/** Name from the item type plus one describing word from Amazon's name/facts. */
export function factFallbackName(p: FactSource, taken: Set<string>): string | null {
  const item = itemTypeWord(p);
  if (!item) return null;
  const words = tokName(`${p.title} ${(p.features || []).slice(0, 1).join(' ')}`);
  const idx = words.indexOf(item.split(' ')[0]);
  const descr = words.slice(0, idx >= 0 ? idx : words.length).reverse()
    .find((w) => !GENERIC_NAME_WORDS.has(w) && !/\d/.test(w) && w.length > 2 && !ITEM_WORDS.includes(w));
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const brand = p.brand && !/\d/.test(p.brand) && p.brand.length < 20 ? cap(p.brand.toLowerCase()) : '';
  const itemName = item.split(' ').map(cap).join(' ');
  const opts = [descr && `${cap(descr)} ${itemName}`, brand && descr && `${brand} ${cap(descr)} ${itemName}`, brand && `${brand} ${itemName}`, itemName].filter(Boolean) as string[];
  for (const o of opts) if (!taken.has(productNameKey(o)) && !isVagueProductName(o)) return o;
  return null;
}

// Describing words that never say what the item is or does ("Young Bag", "Package Blanket").
const VAGUE_NAME_WORDS = new Set(['young','package','packaged','gathering','take','walk','down','loved','lovely','design','designed','item','items','product','products','thing','things','stuff','special','amazing','awesome','nice','good','new','style','type','unit','piece','pcs','pc','quality','premium','great','perfect','best','cool','cute','unique','excitement','exciting','joy','joyful','happiness','delight','delightful','bliss','cheer','cheerful','vibes','vibe','wonder','wonderful','fun']);
const DANGLING_END = new Set(['and','or','for','with','to','of','the','a','an','in','on','down','take','walk','up']);

/** True when a product name doesn't clearly say what the item is: a vague describing
 *  word, a dangling last word, no known item word in a short name, or one word only. */
export function isVagueProductName(name: string): boolean {
  const w = tokName(name);
  if (w.length < 2) return true;
  if (DANGLING_END.has(w[w.length - 1])) return true;
  if (w.some((x) => VAGUE_NAME_WORDS.has(x))) return true;
  const meaningful = w.filter((x) => !GENERIC_NAME_WORDS.has(x) && !/^\d/.test(x));
  if (!meaningful.length) return true;
  return !w.some((x) => ITEM_WORDS.includes(x)) && meaningful.length < 2;
}

const SMALL_NAME_WORDS = new Set(['a','an','and','for','of','the','to','with','in','on','or','by','from','at','as']);
/** Title-case a product name: every word capitalised except small joining words (unless first);
 *  keeps numbers, ordinals (18th), mixed-case words (iPhone) and short acronyms (USB). */
export function properCaseName(name: string): string {
  const capPart = (p: string) => {
    if (!p) return p;
    if (/\d/.test(p)) return /^\d+(st|nd|rd|th|s)$/i.test(p) ? p.toLowerCase() : p.toUpperCase();
    if (/[a-z][A-Z]/.test(p)) return p;
    if (p.length <= 3 && p === p.toUpperCase() && /[A-Z]{2,}/.test(p)) return p;
    return p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
  };
  return (name || '').replace(/\s+/g, ' ').trim().split(' ').map((word, i) => {
    const bare = word.toLowerCase().replace(/[^a-z]/g, '');
    if (i > 0 && SMALL_NAME_WORDS.has(bare) && bare === word.toLowerCase()) return word.toLowerCase();
    return word.split('-').map(capPart).join('-');
  }).join(' ');
}

const RECIPIENT_LIST_RE = /\b(?:son|daughter|grandson|granddaughter|nephew|niece|brother|sister|husband|wife|dad|mom|father|mother|friend|boyfriend|girlfriend|uncle|aunt|grandpa|grandma)s?\s*,\s*(?:\w+\s*,\s*){1,}(?:or\s+|and\s+)?\w+/i;

// ---- Copy guard ----
// A copied run is 6+ consecutive words shared with Amazon's name or bullets. The run only counts as copying
// when it carries distinctive wording: the product's own name, measurements, materials, standard spec terms
// and joining words are unavoidable facts, so they never count on their own, wherever they sit in the text.

/** Joining words that carry no wording of their own. */
const COPY_STOP = new Set(['a','an','and','or','the','of','for','to','with','in','on','at','by','from','as','is','are','was','be','it','its','this','that','these','those','your','you','our','we','their','they','her','his','him','she','he','has','have','can','will','not','no','so','than','then','into','up','out','all','any','each','every','also','very','more','most','which','who','when','while','if','but','made','make','makes','comes','come','per']);
/** Measurements, materials, colours and standard specification terms a factual description cannot avoid. */
const COPY_SPEC = new Set([
  'inch','inches','oz','ounce','ounces','lb','lbs','pound','pounds','cm','mm','ml','ft','feet','foot','pcs','pc','piece','pieces','pack','count','size','sizes','sized','x','hour','hours','hrs','mah','watt','watts','volt','volts','diameter','height','width','length','weight','capacity','dimensions','measures',
  'stainless','steel','cotton','polyester','spandex','leather','wood','wooden','ebony','olive','oliver','bamboo','fleece','sherpa','flannel','ceramic','porcelain','glass','crystal','silicone','plastic','metal','gold','silver','sterling','brass','bronze','copper','aluminum','zinc','alloy','canvas','velvet','wool','linen','acrylic','nylon','resin','foam','plated','zirconia','cubic','abs','pvc','rubber','paper','titanium','tungsten','iron','marble','soy','wax','microfiber','plush','satin','silk','denim','suede','mahogany','walnut','oak','pine','rhinestone','pearl','pearls','fabric','material','materials','blend',
  'black','white','red','blue','green','pink','purple','gray','grey','brown','yellow','orange','rose','beige','navy',
  'machine','washable','wash','dishwasher','microwave','safe','bpa','free','rechargeable','battery','batteries','usb','bluetooth','led','waterproof','adjustable','included','double','needle','sleeve','sleeves','hem','collar','zipper','pocket','pockets','kangaroo',
]);
/** Recipients sellers stack into names; three or more copied together is keyword stuffing. */
const COPY_RECIPIENTS = new Set(['son','daughter','grandson','granddaughter','nephew','niece','brother','sister','husband','wife','dad','mom','father','mother','friend','boyfriend','girlfriend','uncle','aunt','grandpa','grandma','grandmother','grandfather','bestie','fiance','coworker','boss','teacher']);
/** A copied run with this many distinctive words is treated as copying. */
export const COPY_DISTINCT_MIN = 2;
/** A verbatim run longer than this is copying whatever it is made of (a pasted keyword-stuffed name). */
export const COPY_RUN_MAX = 12;

/** Copy-guard words: case and punctuation ignored, possessive 's dropped so "women's" stays one word. */
const copyTokens = (s: string) => (s || '').toLowerCase().replace(/[’‘`]/g, "'").replace(/'s\b/g, '')
  .replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);

/** The part of a keyword-stuffed Amazon name that actually names the product: the first comma/dash/bar
 *  section that says what the item is, cut after eight real words. */
export function productNameWords(title: string): string[] {
  const parts = (title || '').split(/\s+[-–—]\s+|[,|:;()\[\]【】]/).map((x) => x.trim()).filter(Boolean);
  // Sellers lead with brand + name; when that section is only occasion words, the item is named in a later one.
  const typed = parts.find((x) => specificTypes(x).length > 0) || parts.find((x) => !!lastItemWord({ title: x })) || '';
  const out: string[] = [];
  for (const part of new Set([parts[0] || '', typed])) {
    let real = 0, used = 0;
    for (const w of copyTokens(part)) {
      out.push(w);
      if (++used >= COPY_RUN_MAX || (!GENERIC_NAME_WORDS.has(w) && !COPY_STOP.has(w) && !/\d/.test(w) && ++real >= 8)) break;
    }
  }
  return [...new Set(out)];
}

type CopiedRun = { run: string; words: number; distinctive: string[]; recipients: string[] };
/** Every n-word sequence in Amazon's name and bullets. */
function copySourceRuns(p: FactSource, n: number): Set<string> {
  const src = new Set<string>();
  for (const t of [p.title, ...(p.features || [])]) {
    const w = copyTokens(t || '');
    for (let i = 0; i + n <= w.length; i++) src.add(w.slice(i, i + n).join(' '));
  }
  return src;
}
/** Words that never count as copied wording for this product: its name, brand, specs, numbers and joining words. */
function copyPlainWord(p: FactSource): (w: string) => boolean {
  const name = new Set([...productNameWords(p.title), ...copyTokens(p.brand || '')]);
  return (w) => COPY_STOP.has(w) || COPY_SPEC.has(w) || GENERIC_NAME_WORDS.has(w) || name.has(w) || /\d/.test(w) || w.length < 2;
}
const describeRun = (words: string[], plain: (w: string) => boolean): CopiedRun => ({
  run: words.join(' '), words: words.length,
  distinctive: [...new Set(words.filter((w) => !plain(w) && !COPY_RECIPIENTS.has(w)))],
  recipients: [...new Set(words.filter((w) => COPY_RECIPIENTS.has(w)))],
});
/** The one copy verdict for a shared run; the validator and the repair hints both use it. */
const isCopiedRun = (r: CopiedRun, minDistinct = COPY_DISTINCT_MIN) =>
  r.distinctive.length >= minDistinct || r.recipients.length >= 3 || r.words > COPY_RUN_MAX;

/** Runs of n+ consecutive words the description shares with Amazon's name or bullets, each with the
 *  distinctive words that make it copying (empty when the run is only name, spec and joining words). */
export function copiedRuns(desc: string, p: FactSource, n = 6): CopiedRun[] {
  const d = copyTokens(desc);
  const src = copySourceRuns(p, n);
  const plain = copyPlainWord(p);
  const out: CopiedRun[] = [];
  let start = -1;
  for (let i = 0; i <= d.length - n + 1; i++) {
    const hit = i + n <= d.length && src.has(d.slice(i, i + n).join(' '));
    if (hit) { if (start < 0) start = i; continue; }
    if (start < 0) continue;
    out.push(describeRun(d.slice(start, i - 1 + n), plain));
    start = -1;
  }
  return out;
}

/** True when the description copies distinctive wording (a 6+ word run) from Amazon's name/bullets or lists recipients. */
export function copiesAmazonWording(desc: string, p: FactSource, n = 6, minDistinct = COPY_DISTINCT_MIN): boolean {
  if (!desc) return false;
  if (RECIPIENT_LIST_RE.test(desc)) return true;
  return copiedRuns(desc, p, n).some((r) => isCopiedRun(r, minDistinct));
}

/** Phrases a rewrite must avoid: only wording the validator itself rejects as copied for this product.
 *  From each rejected run it takes the shortest stretches that are rejected on their own, so product names,
 *  specs, measurements, materials and joining words are never banned by themselves. */
export function copiedPhrases(desc: string, p: FactSource, max = 12, n = 6): string[] {
  const plain = copyPlainWord(p);
  const out: string[] = [];
  for (const r of copiedRuns(desc, p, n)) {
    if (!isCopiedRun(r)) continue;
    const w = r.run.split(' ');
    for (let len = n; len <= w.length; len++) {
      const hits: string[] = [];
      for (let i = 0; i + len <= w.length; i++) {
        const part = w.slice(i, i + len);
        if (isCopiedRun(describeRun(part, plain))) hits.push(part.join(' '));
      }
      if (hits.length) { out.push(...hits); break; }
    }
  }
  return [...new Set(out)].slice(0, max);
}

/** Looser Amazon searches for listicle_top3, tried only when the exact title
 *  phrase returns too few products. Exact-phrase results stay first. */
export function top3BroaderQueries(query: string): string[] {
  const q = (query || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const out: string[] = [];
  const add = (s: string) => { s = s.replace(/\s+/g, ' ').trim(); if (s && s !== q && !out.includes(s)) out.push(s); };
  let base = q.replace(/^gift ideas\b/, 'gifts').replace(/^unique gifts\b/, 'gifts');
  add(base);
  const age = base.match(/\b(\d{1,3})[\s-]*(?:year|yr)s?[\s-]*old\b/);
  if (age) {
    const n = Number(age[1]);
    const bucket = n >= 60 ? 'elderly' : n >= 40 ? 'middle aged' : n >= 20 ? 'young' : n >= 13 ? 'teen' : 'kids';
    add(base.replace(age[0], bucket));
    add(base.replace(age[0], ''));
  }
  const yr = base.match(/^(\d{1,3})(?:st|nd|rd|th)?[\s-]*(?:year|yr)[\s-]+/);
  if (yr) {
    const rest = base.slice(yr[0].length);
    add(rest);
    add(rest.replace(/\bfor him\b/, 'for husband').replace(/\bfor her\b/, 'for wife'));
  }
  return out.slice(0, 3);
}

/** Heading above the lower list: "N More <title without Top N/Best/The/Our> in 2026". */
export function moreHeading(topic: string, count: number, year = '2026'): string {
  let s = (topic || '').replace(/\s+/g, ' ').trim();
  const lead = /^(the|our|my|best|top\s*\d+|top|\d+\s+best|\d+\s+top|\d+\s+more|\d+)\s+/i;
  let prev = '';
  while (prev !== s) { prev = s; s = s.replace(lead, '').trim(); }
  s = s.replace(/\s*(\bin\s+)?\b(19|20)\d{2}\s*$/i, '').trim();
  return `${count} More ${s} in ${year}`;
}
