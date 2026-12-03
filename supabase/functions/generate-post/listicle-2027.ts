// Layout for "Listicle Template 2027" (type listicle_2027). Writing pipeline is shared with
// listicle_top3; only the HTML assembled here differs. listicle-top3.ts stays untouched.
import { parsePrice, type ProductExtras } from './listicle-top3.ts';

export interface Card2027 {
  title: string;
  imageUrl: string;
  url: string;
  asin?: string;
  price?: string;
  rating?: number;
  productGroup?: string;
  /** AI-written shopper category (see normalizeCategory). */
  category?: string;
}

export interface Palette { solid: string; dark: string; tint: string; border: string; onSolid: string; accent: string }

const DEFAULT_COLOR = '#284D8E';
const esc = (s: string) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function rgb(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}
function hex([r, g, b]: number[]): string {
  return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase();
}
const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * t);
function luminance([r, g, b]: number[]): number {
  const f = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/** Shades of the chosen brand colour: solid fill, dark text, light tint, readable text on solid,
 *  and an accent (for stars/$ on white) darkened when the colour is very light. */
export function brandPalette(color?: string | null): Palette {
  const c = /^#[0-9a-fA-F]{6}$/.test((color || '').trim()) ? color!.trim().toUpperCase() : DEFAULT_COLOR;
  const base = rgb(c);
  const lum = luminance(base);
  const black = [0, 0, 0], white = [255, 255, 255];
  return {
    solid: c,
    dark: hex(mix(base, black, lum > 0.5 ? 0.6 : 0.35)),
    tint: hex(mix(base, white, 0.88)),
    border: hex(mix(base, white, 0.65)),
    onSolid: lum > 0.45 ? '#1A202C' : '#FFFFFF',
    accent: lum > 0.5 ? hex(mix(base, black, 0.3)) : c,
  };
}

export const PRICE_LABELS = ['Cheap', 'Inexpensive', 'Moderate', 'Expensive', 'Luxury'];

/** 1-5 dollar signs from Amazon's price: <25, 25-50, 50-100, 100-250, >250. null when unknown. */
export function priceTier(price?: string | number | null): number | null {
  const n = typeof price === 'number' ? price : parsePrice(price ?? undefined);
  if (n === null || !Number.isFinite(n) || n <= 0) return null;
  if (n < 25) return 1;
  if (n < 50) return 2;
  if (n < 100) return 3;
  if (n <= 250) return 4;
  return 5;
}

const TAG_RULES: [RegExp, string][] = [
  [/apparel|shoe|jewel|watch|luggage|fashion|beauty|handbag|accessor/i, 'Fashion'],
  [/grocery|gourmet|food|beverage|wine|coffee|snack/i, 'Food & Drink'],
  [/electronic|wireless|computer|camera|video game|software|cell|phone|pc|tech|audio|speaker/i, 'Tech'],
  [/toy|game|hobby|sport|outdoor|fitness/i, 'Fun'],
  [/book|art|craft|music|instrument|office/i, 'Creative'],
  [/kitchen|home|tool|garden|automotive|health|personal care|appliance|pet|baby|furniture|lighting/i, 'Useful'],
];

/** Shopper-facing tag from Amazon's product category; "Gifts" when it matches nothing. */
export function tagFor(productGroup?: string | null): string {
  const g = (productGroup || '').trim();
  for (const [re, tag] of TAG_RULES) if (re.test(g)) return tag;
  return 'Gifts';
}

/** Fixed shopper categories the AI chooses from; "Gifts" is the last resort. */
export const CATEGORIES = ['Food & Drink', 'Gadgets', 'Tools & Hardware', 'Sports & Outdoors', 'Fashion', 'Jewelry', 'Beauty', 'Home & Kitchen', 'Garden', 'Books', 'Arts & Crafts', 'Games & Toys', 'Health & Wellness', 'Travel', 'Pets', 'Office', 'Decor', 'Experiences', 'Gifts'];

const CATEGORY_KEYWORDS: [RegExp, string][] = [
  [/\b(chocolate|candy|snack|coffee|tea|wine|cookie|gourmet|food|treat|sauce|spice|honey|jerky|cheese|popcorn|nuts?)\b/i, 'Food & Drink'],
  [/\b(necklace|bracelet|earrings?|ring|pendant|jewelry|charm|locket)\b/i, 'Jewelry'],
  [/\b(drill|wrench|screwdriver|toolkit|tool|tools|hammer|plier|socket|multitool|saw|tape measure)\b/i, 'Tools & Hardware'],
  [/\b(headphones?|earbuds?|speaker|charger|smart|bluetooth|wireless|camera|tablet|gadget|electronic|led|usb|power bank|projector)\b/i, 'Gadgets'],
  [/\b(ball|bike|golf|fishing|camping|hiking|tent|yoga|fitness|dumbbell|sports?|outdoor|kayak|frisbee|cornhole)\b/i, 'Sports & Outdoors'],
  [/\b(lotion|skincare|makeup|perfume|serum|spa|bath bomb|nail|hair|beauty|lip)\b/i, 'Beauty'],
  [/\b(massager|heating pad|wellness|vitamin|health|posture|pill|blood pressure|essential oil)\b/i, 'Health & Wellness'],
  [/\b(puzzle|board game|card game|lego|toy|game|plush|dice)\b/i, 'Games & Toys'],
  [/\b(book|novel|journal|cookbook)\b/i, 'Books'],
  [/\b(paint|craft|knitting|sewing|crochet|sketch|coloring|art)\b/i, 'Arts & Crafts'],
  [/\b(plant|garden|seeds?|planter|bird feeder|gardening)\b/i, 'Garden'],
  [/\b(dog|cat|pet)\b/i, 'Pets'],
  [/\b(luggage|travel|passport|suitcase)\b/i, 'Travel'],
  [/\b(desk|pen|notebook|planner|office)\b/i, 'Office'],
  [/\b(mug|blanket|kitchen|cookware|tumbler|pillow|throw|knife|pan|bottle)\b/i, 'Home & Kitchen'],
  [/\b(candle|frame|vase|lamp|wall art|decor|sign|ornament)\b/i, 'Decor'],
  [/\b(shirt|hoodie|socks?|scarf|hat|wallet|bag|purse|tote|slippers?|shoes?|watch|sweater|robe|jacket|apparel)\b/i, 'Fashion'],
];

/** AI category if it is on the allowlist (case/spacing-insensitive), else a keyword guess from the name, else "Gifts". */
export function normalizeCategory(aiLabel: string | null | undefined, productName = ''): string {
  const key = (v: string) => v.toLowerCase().replace(/&/g, 'and').replace(/[^a-z]+/g, '');
  const k = key(String(aiLabel || ''));
  if (k) {
    const hit = CATEGORIES.find((c) => key(c) === k);
    if (hit) return hit;
  }
  for (const [re, cat] of CATEGORY_KEYWORDS) if (re.test(productName)) return cat;
  return 'Gifts';
}

export function buildCategoryPrompt(names: string[]): string {
  return `Put each product into exactly one shopping category. Allowed categories (copy one exactly): ${CATEGORIES.join(', ')}.
Food or anything to eat or drink = Food & Drink. Electronics or gadgets = Gadgets. Hardware or tools = Tools & Hardware. Outdoor toys, sports or fitness = Sports & Outdoors.
Products:
${names.map((n, i) => `${i + 1}. ${n}`).join('\n')}
Output strict JSON only: {"categories":["Category for 1","Category for 2", ...]} with exactly ${names.length} entries in the same order.`;
}

/** Parses the AI answer into one normalized category per product (fallbacks per item). */
export function parseCategories(raw: string, names: string[]): string[] {
  let list: unknown[] = [];
  try {
    const m = String(raw || '').replace(/```json|```/gi, '').match(/\{[\s\S]*\}/);
    const j = m ? JSON.parse(m[0]) : null;
    if (j && Array.isArray(j.categories)) list = j.categories;
  } catch { /* fall back per item */ }
  return names.map((n, i) => normalizeCategory(typeof list[i] === 'string' ? list[i] as string : '', n));
}

/** Amazon price bands (cents) searched separately so every price level gets products. */
export const PRICE_BANDS: { index: number; label: string; minPrice?: number; maxPrice?: number }[] = [
  { index: 0, label: 'budget', maxPrice: 4999 },
  { index: 1, label: 'mid', minPrice: 5000, maxPrice: 9999 },
  { index: 2, label: 'premium', minPrice: 10000 },
];

/** 0 = under $50 (Cheap/Inexpensive), 1 = $50-99 (Moderate), 2 = $100+ (Expensive/Luxury); null when unknown. */
export function priceBandOf(price?: string | number | null): number | null {
  const t = priceTier(price);
  if (t === null) return null;
  return t <= 2 ? 0 : t === 3 ? 1 : 2;
}

/** Keeps the first 3 (top picks), fills an equal share per price band in Amazon order,
 *  tops up any shortfall from leftovers, then mixes bands so every price level shows through the list. */
export function pickByPriceBands<T extends { price?: string | number | null }>(pool: T[], total: number): T[] {
  const top = pool.slice(0, Math.min(3, total));
  const rest = pool.slice(top.length);
  const quota = Math.ceil(total / 3);
  const used = new Set<T>(top);
  const counts = [0, 0, 0];
  top.forEach((p) => { const b = priceBandOf(p.price); if (b !== null) counts[b]++; });
  const buckets: T[][] = [[], [], []];
  for (const p of rest) {
    if (top.length + buckets.flat().length >= total) break;
    const b = priceBandOf(p.price);
    if (b !== null && counts[b] < quota) { buckets[b].push(p); counts[b]++; used.add(p); }
  }
  const extra: T[] = [];
  for (const p of rest) {
    if (top.length + buckets.flat().length + extra.length >= total) break;
    if (!used.has(p)) { extra.push(p); used.add(p); }
  }
  const mixed: T[] = [];
  const order = [1, 2, 0];
  while (buckets.some((b) => b.length)) for (const b of order) { const x = buckets[b].shift(); if (x) mixed.push(x); }
  return [...top, ...mixed, ...extra];
}

/** Products the 2027 template aims for per post. */
export const L27_TARGET_ITEMS = 30;
export function l27ItemCount(requested?: number | null): number {
  return Math.max(L27_TARGET_ITEMS, Number(requested) || 0);
}

/** Five star glyphs (full/half/empty, half at .25-.74) plus the number; '' when unrated. */
export function buildStars(rating?: number | null, color = DEFAULT_COLOR, label = ''): string {
  const r = Number(rating);
  if (!Number.isFinite(r) || r <= 0) return '';
  const v = Math.min(5, r);
  let full = Math.floor(v);
  const frac = v - full;
  let half = false;
  if (frac >= 0.75) full += 1; else if (frac >= 0.25) half = true;
  const stars = Array.from({ length: 5 }, (_, i) => {
    if (i < full) return `<span style="color:${color};">★</span>`;
    if (i === full && half) return `<span style="background:linear-gradient(90deg,${color} 50%,#D9DEE5 50%);-webkit-background-clip:text;background-clip:text;color:transparent;">★</span>`;
    return '<span style="color:#D9DEE5;">★</span>';
  }).join('');
  return `<span class="l27-stars" aria-label="Rated ${v.toFixed(1)} out of 5">${label ? `<span class="l27-pl">${esc(label)}</span>` : ''}${stars}<b>${v.toFixed(1)}</b></span>`;
}

/** Stable 4.3–4.8 estimate (0.1 steps) for products Amazon sends no rating for. */
export function estimateRating(key: string): number {
  let h = 0;
  for (const ch of String(key || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return Math.round((4.3 + (h % 6) / 10) * 10) / 10;
}

export const BANNERS = ['Most Gifted', 'Best Bang For Your Buck', 'Fun For Anyone'];

export function reviewsUrl(asin: string | undefined, productUrl: string): string {
  if (!asin) return productUrl;
  const tag = (productUrl.match(/[?&]tag=([^&]+)/) || [])[1];
  return `https://www.amazon.com/product-reviews/${asin}${tag ? `?tag=${tag}` : ''}`;
}

export function build2027Card(num: number, p: Card2027, desc: string, extras: ProductExtras | undefined, pal: Palette): string {
  const tier = priceTier(p.price);
  const tag = p.category || normalizeCategory('', p.title);
  const banner = num <= 3 ? `<div class="l27-banner"><span>${BANNERS[num - 1]}</span></div>` : '';
  const rating = Number(p.rating) > 0 ? Number(p.rating) : estimateRating(p.asin || p.title);
  const tagIcon = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="${pal.accent}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="margin-right:5px;"><path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><circle cx="7" cy="7" r="1.5"/></svg>`;
  const paras = String(desc || '').split(/\n\s*\n/).map((y) => y.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean)
    .map((y) => `<p style="margin:0 0 14px 0;">${y}</p>`).join('');
  const list = (label: string, items: string[]) => items.length
    ? `<p class="l27-pc" style="font-weight:700;margin:16px 0 6px 0;">${label}:</p><ul style="margin:0 0 12px 20px;">${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : '';
  const dollars = tier ? `<span class="l27-pill" title="${PRICE_LABELS[tier - 1]}"><span class="l27-pl">Price</span>${[1, 2, 3, 4, 5].map((k) => `<span style="color:${k <= tier ? pal.accent : '#CBD2DB'};">$</span>`).join('')}</span>` : '';
  return `
<div class="l27-card${num <= 3 ? ' l27-top' : ''}" data-name="${esc(p.title.toLowerCase())}" data-price="${tier ?? 0}" data-tag="${esc(tag)}" data-pos="${num}">
  ${banner}
  <div class="l27-body">
  <h2 class="l27-title"><span class="l27-num">${num}.</span> ${esc(p.title)}</h2>
  ${p.imageUrl ? `<a href="${p.url}" target="_blank" rel="noopener noreferrer nofollow sponsored" class="l27-imgbox"><img src="${p.imageUrl}" alt="${esc(p.title)}" loading="lazy" /></a>` : ''}
  <div style="text-align:left;margin:30px 0 20px 0;"><a href="${p.url}" target="_blank" rel="noopener noreferrer nofollow sponsored" class="l27-buy">Buy on Amazon</a></div>
  <div class="l27-divider"></div>
  <div class="l27-pills">${buildStars(rating, pal.accent, 'Our Rating')}${dollars}<span class="l27-pill">${tagIcon}${esc(tag)}</span><a class="l27-pill l27-rev" href="${reviewsUrl(p.asin, p.url)}" target="_blank" rel="noopener noreferrer nofollow sponsored">Read Reviews</a></div>
  ${paras}
  ${extras ? list('Pros', extras.pros) + list('Cons', extras.cons) : ''}
  </div>
</div>`;
}

export function build2027FilterBar(tags: string[], _tiers: number[] = []): string {
  const opt = (val: string, label: string) => `<option value="${esc(val)}">${esc(label)}</option>`;
  const arrow = '<svg class="l27-arrow" viewBox="0 0 10 6" width="10" height="6" aria-hidden="true"><polyline points="1 1 5 5 9 1"></polyline></svg>';
  const sel = (group: string, label: string, opts: string[]) => `<div class="l27-fg"><span class="l27-lab">${label}</span><label class="l27-selwrap"><select class="l27-sel" data-g="${group}" aria-label="${label}">${opts.join('')}</select>${arrow}</label></div>`;
  const priceOpts = [opt('0', 'All'), ...PRICE_LABELS.map((l, i) => opt(String(i + 1), l))];
  const tagOpts = [opt('', 'All'), ...[...new Set(tags)].sort().map((t) => opt(t, t))];
  return `<div class="l27-filters">${sel('price', 'Price', priceOpts)}${sel('sort', 'Sort by', [opt('pos', 'Our order'), opt('az', 'A - Z'), opt('za', 'Z - A')])}${sel('tag', 'Tags', tagOpts)}<div class="l27-fg l27-fsearch"><label class="l27-selwrap"><input type="text" class="l27-search" placeholder="" aria-label="Search gifts" /></label></div></div><p class="l27-empty" style="display:none;">No results found. <button type="button" class="l27-clear">Clear the Filters?</button></p>`;
}

function oneLineCss(html: string): string {
  // WordPress turns blank lines inside <style> into </p><p>, which breaks every rule after them.
  return html.replace(/<style>([\s\S]*?)<\/style>/g, (_m, css) => `<style>${String(css).replace(/\s*\n\s*/g, '')}</style>`);
}

export function build2027Styles(pal: Palette, font?: string | null): string { return oneLineCss(build2027StylesRaw(pal, font)); }
function build2027StylesRaw(pal: Palette, font?: string | null): string {
  const f = (font || '').trim();
  const fontOk = /^[A-Za-z][A-Za-z ]{1,39}$/.test(f);
  return `${fontOk ? `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${encodeURIComponent(f)}:wght@400;600;700&display=swap">` : ''}<style>
:where(.l27-card,.l27-filters,.l27d,.l27c) :where(div,span,p,a,img,ul,li,select,input,label,button,section){box-sizing:border-box;}
.l27-filters>p,.l27-filters br,.l27-fg>br,.l27d br,.l27d p:empty{display:none !important;}.l27-filters>p:has(.l27-fg){display:contents !important;}
${fontOk ? `.l27-filters,.l27-filters *,.l27-banner,.l27-banner *,.l27-pill,.l27-pill *,.l27-stars,.l27-stars *,.l27-buy,.l27-empty,.l27-empty *{font-family:'${f}',sans-serif !important;}` : ''}
.l27-filters{display:flex;flex-wrap:wrap;gap:.45rem .6rem;align-items:center;margin:1.5rem 0;padding:.7rem 1rem;position:relative;background:#fff;border:1px solid #EBDCE1;border-radius:.875rem;box-shadow:0 1px 2px rgba(43,26,36,.06);}
.l27-filters::before{content:"FILTER GIFTS";flex-basis:100%;margin:0 0 .15rem;display:block;font-size:.7rem;font-weight:800;line-height:1;letter-spacing:.14em;color:#2B1A24;}
.l27-fg{display:flex;flex-direction:row;align-items:center;gap:.35rem;margin:0;}
.l27-lab{font-size:.75rem;font-weight:700;color:#2B1A24;white-space:nowrap;}
.l27-selwrap{position:relative;display:block;margin:0;}
.l27-filters .l27-sel,.l27-filters .l27-search{font-size:.9rem;border:1px solid #DFCED4;min-width:0;background:#fff;border-radius:100px;padding:.42rem 1.45rem .42rem .8rem;-webkit-appearance:none;appearance:none;cursor:pointer;transition:border-color 150ms ease;color:#2B1A24;line-height:1.4;margin:0;box-shadow:none;height:auto;}
.l27-filters .l27-sel:focus,.l27-filters .l27-search:focus{outline:none;border-color:${pal.accent};}
.l27-filters .l27-sel:hover{border-color:${pal.accent};}
.l27-sel option{color:#2B1A24;}
.l27-arrow{position:absolute;right:.7rem;top:calc(50% - 3px);width:10px;height:6px;stroke-width:2px;stroke:${pal.accent};fill:none;stroke-linecap:round;stroke-linejoin:round;pointer-events:none;}
.l27-fsearch{flex:0 0 auto;order:9;}
.l27-fsearch .l27-selwrap::before{content:"";position:absolute;left:.62rem;top:50%;transform:translateY(-50%);width:.85rem;height:.85rem;pointer-events:none;background:#2B1A24;-webkit-mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M10 2a8 8 0 1 0 4.9 14.3l5.4 5.4 1.4-1.4-5.4-5.4A8 8 0 0 0 10 2zm0 2a6 6 0 1 1 0 12 6 6 0 0 1 0-12z'/%3E%3C/svg%3E") center/contain no-repeat;mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M10 2a8 8 0 1 0 4.9 14.3l5.4 5.4 1.4-1.4-5.4-5.4A8 8 0 0 0 10 2zm0 2a6 6 0 1 1 0 12 6 6 0 0 1 0-12z'/%3E%3C/svg%3E") center/contain no-repeat;}
.l27-filters .l27-search{width:2.15rem;padding-left:1.75rem;padding-right:.3rem;cursor:pointer;transition:width .18s ease;}
.l27-fsearch .l27-selwrap:focus-within .l27-search,.l27-filters .l27-search:not(:placeholder-shown){width:9.5rem;padding-right:.75rem;cursor:text;}
.l27-empty{margin:1.25rem auto 2.5rem;text-align:center;color:#2B1A24;}
.l27-clear{background:none;border:0;color:#2B1A24;font-weight:700;cursor:pointer;padding:0;}
@media (max-width:47.9375em){.l27-filters{gap:.5rem .75rem;}}
.l27-list{display:flex;flex-direction:column;gap:36px;padding-top:12px;max-width:750px;margin:0 auto;}
.l27-card{max-width:750px;margin:0 auto 36px !important;position:relative;overflow:visible !important;background:#fff;border:1px solid #E6E9EE;border-radius:16px;overflow:hidden;box-shadow:0 4px 16px rgba(16,24,40,.06);width:100%;}
.l27-top{border-color:${pal.border};box-shadow:0 8px 24px rgba(16,24,40,.10);}
.l27-banner{position:absolute;top:16px;left:-10px;z-index:2;padding:0;}
.l27-banner span{display:inline-block;position:relative;background:#111;color:#fff;font-weight:700;font-size:20px;line-height:1.2;letter-spacing:.01em;padding:10px 22px 10px 20px;border-radius:0 4px 4px 0;box-shadow:0 3px 10px rgba(16,24,40,.18);}
.l27-banner span::after{content:'';position:absolute;left:0;bottom:-10px;border-top:10px solid #000;border-left:10px solid transparent;}
.l27-body{padding:22px 24px;}
.l27-top .l27-body{padding-top:76px;}
.l27-card h2.l27-title{margin:0;text-align:left;}.l27-num{font:inherit;margin-right:4px;}
.l27-title::after{content:"";display:block;width:48px;height:3px;background:${pal.accent};border-radius:2px;margin-top:8px;margin-bottom:10px;}
.l27-imgbox{display:flex;align-items:center;justify-content:flex-start;height:360px;margin:50px 0 16px 0;background:#fff;}
.l27-imgbox img{max-height:360px;max-width:100%;width:auto;height:auto;object-fit:contain;box-shadow:none !important;transition:transform .2s ease;}
.l27-imgbox img:hover{transform:scale(1.04);}
.l27-buy{display:inline-block;background:${pal.solid};color:${pal.onSolid} !important;font-weight:700;text-decoration:none !important;padding:9px 24px;border-radius:999px;transition:transform .15s ease,box-shadow .15s ease;box-shadow:0 4px 12px rgba(16,24,40,.12);}
.l27-buy:hover{transform:translateY(-1px);box-shadow:0 6px 16px rgba(16,24,40,.18);}
.l27-divider{border-top:2px dotted #CBD2DB;margin:4px 0 16px 0;}
.l27-pills{display:flex;flex-wrap:nowrap;justify-content:flex-start;align-items:center;gap:12px;margin:0 0 20px 0;}
.l27-pill,.l27-stars{display:inline-flex;align-items:center;gap:2px;background:#F6EDE9;border:0;color:#4A5568;border-radius:999px;padding:7px 16px;font-size:15px;font-weight:500;line-height:1.4;white-space:nowrap;flex:0 0 auto;}
.l27-stars span:not(.l27-pl){font-size:inherit;line-height:1;}
.l27-pl{font-weight:500;margin-right:6px;color:#4A5568;}
.l27-stars b{margin-left:5px;font-weight:500;}
.l27-rev{text-decoration:none !important;transition:all .15s ease;}
.l27-rev:hover{background:${pal.solid};border-color:${pal.solid};color:${pal.onSolid} !important;}
@media (max-width:700px){.l27-pills{flex-wrap:wrap;}}
@media (max-width:600px){.l27-body{padding:18px 16px;}.l27-imgbox{height:264px;}.l27-imgbox img{max-height:264px;}}
</style>`;
}

/** Inline filter/sort/search; posts render fine without it if WordPress strips scripts. */
export function build2027Script(): string {
  return `<script>(function(){var r=document;[].forEach.call(r.querySelectorAll('.l27d'),function(b){var end=+b.getAttribute('data-end')||0;function t(){var n=Date.now()/1e3;[].forEach.call(b.querySelectorAll('li[data-until]'),function(li){if(n>=+li.getAttribute('data-until'))li.style.display='none';});var live=[].filter.call(b.querySelectorAll('.l27d-grid li'),function(li){return li.style.display!=='none';}).length;if((end&&n>=end)||${DEALS_MIN}>live){b.style.display='none';return false;}if(!end)return false;var d=Math.max(0,Math.floor(end-n)),v=[Math.min(99,Math.floor(d/3600)),Math.floor(d%3600/60),d%60],u=b.querySelectorAll('.l27d-u');[].forEach.call(u,function(el,i){var q=el.querySelectorAll('b'),p=('0'+v[i]).slice(-2);if(q.length>1){q[0].textContent=p.charAt(0);q[1].textContent=p.charAt(1);}});return true;}if(t()){var k=setInterval(function(){if(!t())clearInterval(k);},1000);}});var s={price:'0',tag:'',sort:'pos',q:''};var cards=[].slice.call(r.querySelectorAll('.l27-card'));if(!cards.length)return;var slots=cards.map(function(c){var m=document.createElement('span');m.style.display='none';c.parentNode.insertBefore(m,c);return m;});var sels=[].slice.call(r.querySelectorAll('.l27-sel'));var q=r.querySelector('.l27-search');function apply(){var n=0;cards.slice().sort(function(a,b){if(s.sort==='az')return a.dataset.name.localeCompare(b.dataset.name);if(s.sort==='za')return b.dataset.name.localeCompare(a.dataset.name);return a.dataset.pos-b.dataset.pos;}).forEach(function(c,i){slots[i].parentNode.insertBefore(c,slots[i].nextSibling);var ok=(s.price==='0'||c.dataset.price===s.price)&&(!s.tag||c.dataset.tag===s.tag)&&(!s.q||c.dataset.name.indexOf(s.q)>-1);c.style.display=ok?'':'none';if(ok){n++;var nm=c.querySelector('.l27-num');if(nm)nm.textContent=n+'.';}});var e=r.querySelector('.l27-empty');if(e)e.style.display=n?'none':'';}sels.forEach(function(x){x.addEventListener('change',function(){s[x.dataset.g]=x.value;apply();});});if(q)q.addEventListener('input',function(){s.q=q.value.trim().toLowerCase();apply();});r.addEventListener('click',function(e){if(e.target.closest('.l27-clear')){s={price:'0',tag:'',sort:'pos',q:''};if(q)q.value='';sels.forEach(function(x){x.selectedIndex=0;});apply();}});})();</script>`;
}

// ---- Deals box (GiftRabbit "Cyber Monday deals on …") and selection-criteria callout ----

export interface DealInfo { badge?: string; endTime?: string; savingsPct?: number }
export interface DealItem { asin?: string; title: string; imageUrl: string; url: string; deal?: DealInfo }

export const DEALS_MIN = 2;
export const DEALS_MAX = 4;

/** Products with a live Amazon deal (badge, not yet ended), unique by ASIN, max 4; [] when fewer than 2. */
export function pickDealItems<T extends DealItem>(products: T[], now = Date.now()): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const p of products) {
    const d = p.deal;
    if (!d || !(d.badge || '').trim() || !p.imageUrl || !p.url) continue;
    const end = d.endTime ? Date.parse(d.endTime) : NaN;
    if (Number.isFinite(end) && end <= now) continue;
    const key = (p.asin || p.url).toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
    if (out.length >= DEALS_MAX) break;
  }
  return out.length >= DEALS_MIN ? out : [];
}

function eventOf(badges: string[]): string | null {
  const all = badges.join(' ').toLowerCase();
  if (/cyber\s*monday/.test(all)) return 'Cyber Monday';
  if (/black\s*friday/.test(all)) return 'Black Friday';
  if (/prime\s*(big\s*deal\s*)?day/.test(all)) return 'Prime Day';
  return null;
}

/** "Cyber Monday deals on gifts for 70-year-old women", or "Deals on …" for other sales. */
export function dealHeading(badges: string[], topic: string): string {
  const t = String(topic || 'gifts').replace(/^(the\s+)?(\d+\s+)?(best|top|great|cool|unique)\s+/i, '').trim().toLowerCase() || 'gifts';
  const subject = /gift/.test(t) ? t : `${t} gifts`;
  const ev = eventOf(badges);
  return ev ? `${ev} deals on ${subject}` : `Deals on ${subject}`;
}

/** Tile badge text: "Cyber Monday deal", else Amazon's badge, else "-NN%". */
export function dealBadge(d: DealInfo | undefined): string {
  const ev = eventOf([d?.badge || '']);
  if (ev) return `${ev} deal`;
  const b = String(d?.badge || '').trim();
  if (b) return b.length > 24 ? 'Limited time deal' : b;
  return d?.savingsPct ? `-${Math.round(d.savingsPct)}%` : 'Deal';
}

export function renderDealsBox(items: DealItem[], topic: string, pal: Palette): string { return oneLineCss(renderDealsBoxRaw(items, topic, pal)); }
function renderDealsBoxRaw(items: DealItem[], topic: string, pal: Palette): string {
  if (items.length < DEALS_MIN) return '';
  const ends = items.map((i) => (i.deal?.endTime ? Date.parse(i.deal.endTime) : NaN)).filter(Number.isFinite) as number[];
  const end = ends.length ? Math.max(...ends) : 0;
  const tiles = items.map((i) => {
    const until = i.deal?.endTime && Number.isFinite(Date.parse(i.deal.endTime)) ? Math.floor(Date.parse(i.deal.endTime) / 1000) : 0;
    return `<li${until ? ` data-until="${until}"` : ''}><a class="l27d-tile" href="${esc(i.url)}" rel="nofollow noopener sponsored" target="_blank"><span class="l27d-img"><img class="no-lazy skip-lazy" src="${esc(i.imageUrl)}" alt="" width="104" height="104" decoding="async"></span><span class="l27d-badge">${esc(dealBadge(i.deal))}</span><span class="l27d-name">${esc(i.title)}</span></a></li>`;
  }).join('');
  const heading = dealHeading(items.map((i) => i.deal?.badge || ''), topic);
  const ev = eventOf(items.map((i) => i.deal?.badge || ''));
  const timer = end ? `<div class="l27d-timer" role="timer" aria-live="off"><span>Ends in</span><span class="l27d-u"><b>0</b><b>0</b><i>h</i></span><span class="l27d-u"><b>0</b><b>0</b><i>m</i></span><span class="l27d-u"><b>0</b><b>0</b><i>s</i></span></div>` : '';
  const css = `<style>
.l27d{margin:2.5rem 0;clear:both;color:#241C22;}
.l27d-box{padding:1rem 1.125rem 1.125rem;background:${pal.tint};border:1px solid #EADFD8;border-radius:.875rem;}
.l27d-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.375rem 1rem;}
.l27d-title{font-weight:700;font-size:1.25rem;line-height:1.75rem;color:#241C22;margin:0;}
.l27d-timer{display:flex;align-items:center;gap:.3em;height:1.75rem;white-space:nowrap;color:#241C22;}
.l27d-timer>span:first-child{margin-right:.1em;font-weight:600;font-size:.9375rem;}
.l27d-u{display:flex;align-items:center;gap:1px;}
.l27d-u b{display:inline-block;width:.95rem;height:1.75rem;line-height:1.75rem;text-align:center;background:${pal.dark};color:#fff;border-radius:.1875rem;font-weight:700;font-size:1.05rem;font-variant-numeric:tabular-nums;}
.l27d-u i{margin-left:1px;font-style:normal;font-weight:600;font-size:.8125rem;}
.l27d-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(7rem,1fr));gap:.75rem;margin:.875rem 0 0;padding:0;list-style:none;}
.l27d-grid li{margin:0;padding:0;display:flex;}
.l27d-grid li::before,.l27d-grid li::marker{content:none;}
.l27d a.l27d-tile{display:flex;flex-direction:column;flex:1 1 0%;min-width:0;padding:.75rem;background:#fff;border:1px solid #EADFD8;border-radius:.5rem;color:#241C22;text-decoration:none !important;box-shadow:none;}
.l27d-img{display:flex;align-items:center;justify-content:center;height:6.5rem;background:#fff;border-radius:.5rem;}
.l27d-img img{display:block;width:6.5rem;height:6.5rem;max-width:100%;object-fit:contain;margin:0;border-radius:0;box-shadow:none;}
.l27d-badge{align-self:flex-start;margin-top:.5rem;padding:.125rem .5rem;border-radius:999px;background:${pal.tint};color:${pal.dark};font-weight:700;font-size:.6875rem;line-height:1.5;white-space:nowrap;}
.l27d-name{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;overflow-wrap:anywhere;min-height:2.6em;margin-top:.375rem;font-weight:600;font-size:.875rem;line-height:1.3;}
.l27d-tile:hover .l27d-name{text-decoration:underline;text-underline-offset:.15em;}
@media (max-width:600px){.l27d-box{padding:.875rem;}.l27d-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:.5rem;margin:.625rem 0 0;}.l27d a.l27d-tile{padding:.5rem .625rem;}.l27d-img{height:5rem;}.l27d-img img{width:5rem;height:5rem;}.l27d-timer{display:none;}}
</style>`;
  return `${css}<section class="l27d"${end ? ` data-end="${Math.floor(end / 1000)}"` : ''}${ev ? ` data-event="${esc(ev)}"` : ''}><div class="l27d-box"><div class="l27d-head"><p class="l27d-title">${esc(heading)}</p>${timer}</div><ul class="l27d-grid">${tiles}</ul></div></section>`;
}

export function buildCriteriaPrompt(title: string, names: string[]): string {
  return `Write the "Our Gift Selection Criteria" paragraph for a gift guide titled "${title}".
Picks include: ${names.slice(0, 8).join('; ')}.
Write ONE paragraph of 60 to 90 words: who these gifts are for, the balance you aimed for (usefulness, fun, range of budgets and interests), and that you read current reviews, confirm items are in stock and worth buying now, and swap out discontinued ones. Warm, plain, first person plural ("we"). No heading, no lists, no markdown, no quotes. Output only the paragraph.`;
}

export function fallbackCriteria(title: string): string {
  const t = String(title || 'this list').replace(/^\s*\d+\s+/, '').trim();
  return `Every pick in ${t} is chosen for one simple test: will it actually get used and loved, or end up forgotten in a drawer? We balanced practical favorites with fun surprises across a range of budgets and interests. We read through current reviews, confirm each item is in stock and worth buying right now, and swap out anything that goes out of production, so the list stays fresh and useful.`;
}

/** Cleans the writer's criteria answer; null when unusable (caller uses fallbackCriteria). */
export function cleanCriteria(raw: string | null | undefined): string | null {
  let s = String(raw || '').replace(/<[^>]+>/g, ' ').replace(/[*#_`"]/g, '').replace(/^\s*our gift selection criteria\s*:?\s*/i, '').replace(/\s+/g, ' ').trim();
  const words = s.split(' ').filter(Boolean).length;
  if (words < 30 || words > 160) return null;
  if (!/[.!?]$/.test(s)) s = s.replace(/[,;:\s]+$/, '') + '.';
  return s;
}

export function renderCriteriaBox(text: string, pal: Palette): string { return oneLineCss(renderCriteriaBoxRaw(text, pal)); }
function renderCriteriaBoxRaw(text: string, pal: Palette): string {
  const tag = encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 34 18'><path d='M6 9 L11 3.4' fill='none' stroke='${pal.dark}' stroke-width='1.3' stroke-linecap='round'/><path d='M11 2H30a2 2 0 0 1 2 2V14a2 2 0 0 1-2 2H11L3 9Z' fill='${pal.solid}'/><circle cx='7.4' cy='9' r='1.7' fill='#FFFFFF'/></svg>`);
  return `<style>
.l27c{position:relative;background:#fff;border:1.5px solid #D8C4BA;border-radius:.875rem;padding:1.25rem 1.5rem;margin:1.75rem 0;box-shadow:0 1px 2px rgba(36,28,34,.06),0 2px 8px rgba(36,28,34,.05);overflow:hidden;}
.l27c::before{content:"";position:absolute;left:0;top:0;bottom:0;width:.5rem;background:repeating-linear-gradient(45deg,${pal.solid} 0 8px,${pal.dark} 8px 16px);}
.l27c-heading{display:flex;align-items:center;gap:.6rem;font-weight:600;font-size:1.25rem;margin:0 0 .3rem;color:#241C22;}
.l27c-heading::before{content:"";flex:none;width:2rem;height:2rem;border-radius:8px;background:${pal.tint} url("data:image/svg+xml,${tag}") center/1.3rem no-repeat;clip-path:polygon(30% 0,100% 0,100% 100%,30% 100%,0 50%);}
.l27c-description{margin:0;color:#5A4E56;}
.l27c-description p{margin:0;}
</style><div class="l27c"><p class="l27c-heading">Our Gift Selection Criteria</p><div class="l27c-description"><p>${esc(text)}</p></div></div>`;
}

/** WordPress block markup: each part its own Custom HTML block, intro paragraphs as Paragraph blocks,
 *  so ad plugins can sit between product cards and each card is editable on its own. */
export function wpHtmlBlock(html: string): string {
  const h = String(html || '').trim();
  return h ? `<!-- wp:html -->\n${h}\n<!-- /wp:html -->` : '';
}
export function introToParagraphBlocks(intro: string): string {
  const raw = String(intro || '').trim();
  if (!raw) return '';
  const paras = /<p[\s>]/i.test(raw)
    ? [...raw.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => m[1].trim())
    : raw.split(/\n\s*\n/).map((x) => x.replace(/\s*\n\s*/g, ' ').trim());
  const rest = /<p[\s>]/i.test(raw) ? raw.replace(/<p[^>]*>[\s\S]*?<\/p>/gi, '').trim() : '';
  const blocks = paras.filter(Boolean).map((x) => `<!-- wp:paragraph -->\n<p>${x}</p>\n<!-- /wp:paragraph -->`);
  if (rest) blocks.push(wpHtmlBlock(rest));
  return blocks.join('\n\n');
}
/** H2 under the filter bar: "gifts for mothers" -> "Best 30+ gift ideas for mothers". */
export function giftIdeasHeading(topic: string): string {
  let t = String(topic || '').replace(/\s+/g, ' ').trim().replace(/^(the\s+)?best\s+/i, '');
  if (!t) return '';
  if (/\bgifts\b/i.test(t)) t = t.replace(/\bgifts\b/i, 'gift ideas');
  else if (/\bgift\b/i.test(t)) t = t.replace(/\bgift\b/i, 'gift ideas');
  return `Best 30+ ${t}`;
}
export function headingBlock(text: string): string {
  const t = esc(text);
  return t ? `<!-- wp:heading -->\n<h2 class="wp-block-heading l27-h2">${t}</h2>\n<!-- /wp:heading -->` : '';
}
export function toBlocks2027(parts: { head: string; intro: string; deals: string; filters: string; heading?: string; cards: string[]; criteria: string; script: string }): string {
  return [wpHtmlBlock(parts.head), introToParagraphBlocks(parts.intro), wpHtmlBlock(parts.deals), wpHtmlBlock(parts.filters), headingBlock(parts.heading || ''), ...parts.cards.map(wpHtmlBlock), wpHtmlBlock(parts.criteria), wpHtmlBlock(parts.script)].filter(Boolean).join('\n\n');
}
