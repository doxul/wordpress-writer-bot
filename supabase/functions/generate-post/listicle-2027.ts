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

/** Five star glyphs (full/half/empty, half at .25-.74) plus the number; '' when unrated. */
export function buildStars(rating?: number | null, color = DEFAULT_COLOR): string {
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
  return `<span class="l27-stars" aria-label="Rated ${v.toFixed(1)} out of 5">${stars}<b>${v.toFixed(1)}</b></span>`;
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
  const tag = tagFor(p.productGroup);
  const banner = num <= 3 ? `<div class="l27-banner"><span>${BANNERS[num - 1]}</span></div>` : '';
  const rating = Number(p.rating) > 0 ? Number(p.rating) : estimateRating(p.asin || p.title);
  const tagIcon = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="margin-right:5px;"><path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><circle cx="7" cy="7" r="1.5"/></svg>';
  const paras = String(desc || '').split(/\n\s*\n/).map((y) => y.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean)
    .map((y) => `<p style="margin:0 0 14px 0;">${y}</p>`).join('');
  const list = (label: string, items: string[]) => items.length
    ? `<p class="l27-pc" style="font-weight:700;margin:16px 0 6px 0;">${label}:</p><ul style="margin:0 0 12px 20px;line-height:1.7;">${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : '';
  const dollars = tier ? `<span class="l27-pill" title="${PRICE_LABELS[tier - 1]}">${[1, 2, 3, 4, 5].map((k) => `<span style="color:${k <= tier ? pal.accent : '#CBD2DB'};">$</span>`).join('')}</span>` : '';
  return `
<div class="l27-card${num <= 3 ? ' l27-top' : ''}" data-name="${esc(p.title.toLowerCase())}" data-price="${tier ?? 0}" data-tag="${esc(tag)}" data-pos="${num}">
  ${banner}
  <div class="l27-body">
  <h3 class="l27-title"><span class="l27-num">#${num}</span> ${esc(p.title)}</h3>
  ${p.imageUrl ? `<a href="${p.url}" target="_blank" rel="noopener noreferrer nofollow sponsored" class="l27-imgbox"><img src="${p.imageUrl}" alt="${esc(p.title)}" loading="lazy" /></a>` : ''}
  <div style="text-align:center;margin:0 0 14px 0;"><a href="${p.url}" target="_blank" rel="noopener noreferrer nofollow sponsored" class="l27-buy">Buy on Amazon</a></div>
  <div class="l27-divider"></div>
  <div class="l27-pills">${buildStars(rating, pal.accent)}${dollars}<span class="l27-pill">${tagIcon}${esc(tag)}</span><a class="l27-pill l27-rev" href="${reviewsUrl(p.asin, p.url)}" target="_blank" rel="noopener noreferrer nofollow sponsored">Read Reviews</a></div>
  ${paras}
  ${extras ? list('Pros', extras.pros) + list('Cons', extras.cons) : ''}
  </div>
</div>`;
}

export function build2027FilterBar(tags: string[], tiers: number[]): string {
  const btn = (group: string, val: string, label: string, on = false) => `<button type="button" class="l27-f${on ? ' on' : ''}" data-g="${group}" data-v="${esc(val)}">${esc(label)}</button>`;
  const priceBtns = [btn('price', '0', 'All', true), ...PRICE_LABELS.map((l, i) => tiers.includes(i + 1) ? btn('price', String(i + 1), l) : '').filter(Boolean)];
  const tagBtns = [btn('tag', '', 'All', true), ...[...new Set(tags)].sort().map((t) => btn('tag', t, t))];
  return `<div class="l27-filters">
  <div class="l27-row"><span class="l27-lab">Price</span>${priceBtns.join('')}</div>
  <div class="l27-row"><span class="l27-lab">Tags</span>${tagBtns.join('')}</div>
  <div class="l27-row"><span class="l27-lab">Sort by</span>${btn('sort', 'pos', 'Our order', true)}${btn('sort', 'az', 'A - Z')}${btn('sort', 'za', 'Z - A')}<input type="search" class="l27-search" placeholder="Search" aria-label="Search products" /></div>
  <p class="l27-empty" style="display:none;">No results found. <button type="button" class="l27-clear">Clear the filters?</button></p>
</div>`;
}

export function build2027Styles(pal: Palette, font?: string | null): string {
  const f = (font || '').trim();
  const fontOk = /^[A-Za-z][A-Za-z ]{1,39}$/.test(f);
  return `${fontOk ? `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${encodeURIComponent(f)}:wght@400;600;700&display=swap">` : ''}<style>
.l27-post{${fontOk ? `font-family:'${f}',sans-serif;` : ''}}
.l27-post *{${fontOk ? `font-family:'${f}',sans-serif !important;` : ''}box-sizing:border-box;}
.l27-filters{background:${pal.tint};border:1px solid ${pal.border};border-radius:14px;padding:16px 18px;margin:10px 0 26px 0;}
.l27-row{display:flex;align-items:center;gap:8px;margin:6px 0;overflow-x:auto;-webkit-overflow-scrolling:touch;white-space:nowrap;}
.l27-lab{font-size:.8rem;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:${pal.dark};min-width:78px;}
.l27-f{border:1px solid ${pal.border};background:#fff;color:${pal.dark};border-radius:999px;padding:6px 14px;font-size:.88rem;line-height:1.3;cursor:pointer;transition:all .15s ease;}
.l27-f:hover{border-color:${pal.solid};}
.l27-f.on{background:${pal.solid};border-color:${pal.solid};color:${pal.onSolid};}
.l27-search{border:1px solid #8A94A3;border-radius:3px;background:#fff;padding:6px 8px;font-size:.88rem;min-width:170px;margin-left:auto;}
.l27-clear{background:none;border:0;color:${pal.dark};text-decoration:underline;cursor:pointer;}
.l27-list{display:flex;flex-direction:column;gap:28px;max-width:720px;margin:0 auto;}
.l27-card{position:relative;background:#fff;border:1px solid #E6E9EE;border-radius:16px;overflow:hidden;box-shadow:0 4px 16px rgba(16,24,40,.06);width:100%;}
.l27-top{border-color:${pal.border};box-shadow:0 8px 24px rgba(16,24,40,.10);}
.l27-banner{padding:16px 0 0 16px;}
.l27-banner span{display:inline-block;background:${pal.solid};color:${pal.onSolid};font-weight:700;font-size:.85rem;letter-spacing:.03em;padding:7px 16px;border-radius:6px;box-shadow:0 2px 8px rgba(16,24,40,.12);}
.l27-body{padding:22px 24px;}
.l27-title{font-size:1.3rem;font-weight:700;color:#1A202C;margin:0 0 16px 0;text-align:center;line-height:1.3;}
.l27-num{color:${pal.accent};font-size:.95rem;margin-right:4px;}
.l27-imgbox{display:flex;align-items:center;justify-content:center;height:300px;margin:0 0 16px 0;background:#fff;}
.l27-imgbox img{max-height:300px;max-width:100%;width:auto;height:auto;object-fit:contain;box-shadow:none !important;transition:transform .2s ease;}
.l27-imgbox img:hover{transform:scale(1.04);}
.l27-buy{display:inline-block;background:${pal.solid};color:${pal.onSolid} !important;font-weight:700;text-decoration:none !important;padding:12px 34px;border-radius:999px;transition:transform .15s ease,box-shadow .15s ease;box-shadow:0 4px 12px rgba(16,24,40,.12);}
.l27-buy:hover{transform:translateY(-1px);box-shadow:0 6px 16px rgba(16,24,40,.18);}
.l27-divider{border-top:2px dotted #CBD2DB;margin:4px 0 16px 0;}
.l27-pills{display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:10px;margin:0 0 20px 0;}
.l27-pill,.l27-stars{display:inline-flex;align-items:center;gap:2px;background:#fff;border:1px solid #D5DAE1;color:#2D3748;border-radius:999px;padding:7px 16px;font-size:.95rem;font-weight:600;line-height:1.4;}
.l27-stars span{font-size:1.05rem;}
.l27-stars b{margin-left:5px;font-weight:700;}
.l27-rev{text-decoration:none !important;transition:all .15s ease;}
.l27-rev:hover{background:${pal.solid};border-color:${pal.solid};color:${pal.onSolid} !important;}
@media (max-width:600px){.l27-body{padding:18px 16px;}.l27-imgbox{height:220px;}.l27-imgbox img{max-height:220px;}.l27-search{margin-left:0;}}
</style>`;
}

/** Inline filter/sort/search; posts render fine without it if WordPress strips scripts. */
export function build2027Script(): string {
  return `<script>(function(){var r=document.currentScript&&document.currentScript.closest('.l27-post');if(!r)return;var L=r.querySelector('.l27-list');if(!L)return;var s={price:'0',tag:'',sort:'pos',q:''};var cards=[].slice.call(L.querySelectorAll('.l27-card'));function apply(){var n=0;cards.slice().sort(function(a,b){if(s.sort==='az')return a.dataset.name.localeCompare(b.dataset.name);if(s.sort==='za')return b.dataset.name.localeCompare(a.dataset.name);return a.dataset.pos-b.dataset.pos;}).forEach(function(c){L.appendChild(c);var ok=(s.price==='0'||c.dataset.price===s.price)&&(!s.tag||c.dataset.tag===s.tag)&&(!s.q||c.dataset.name.indexOf(s.q)>-1);c.style.display=ok?'':'none';if(ok)n++;});r.querySelector('.l27-empty').style.display=n?'none':'';}r.addEventListener('click',function(e){var b=e.target.closest('.l27-f');if(b){s[b.dataset.g]=b.dataset.v;[].forEach.call(r.querySelectorAll('.l27-f[data-g="'+b.dataset.g+'"]'),function(x){x.classList.toggle('on',x===b);});apply();}if(e.target.closest('.l27-clear')){s={price:'0',tag:'',sort:'pos',q:''};r.querySelector('.l27-search').value='';[].forEach.call(r.querySelectorAll('.l27-f'),function(x){x.classList.toggle('on',(x.dataset.g==='sort'?x.dataset.v==='pos':x.dataset.v===''||x.dataset.v==='0'));});apply();}});var q=r.querySelector('.l27-search');if(q)q.addEventListener('input',function(){s.q=q.value.trim().toLowerCase();apply();});})();</script>`;
}
