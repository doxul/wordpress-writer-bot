import { assertEquals, assert } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { priceTier, tagFor, normalizeCategory, parseCategories, l27ItemCount, build2027FilterBar, priceBandOf, pickByPriceBands, buildStars, estimateRating, brandPalette, build2027Card, reviewsUrl, build2027Styles, build2027Script } from './listicle-2027.ts';

Deno.test('priceTier maps price to 1-5 dollar signs', () => {
  assertEquals(priceTier('$12.99'), 1);
  assertEquals(priceTier('$25.00'), 2);
  assertEquals(priceTier('$75'), 3);
  assertEquals(priceTier('$1,200.00'), 5);
  assertEquals(priceTier('$250'), 4);
  assertEquals(priceTier('Price not available'), null);
});
Deno.test('tagFor uses Amazon category, Gifts otherwise', () => {
  assertEquals(tagFor('Apparel'), 'Fashion');
  assertEquals(tagFor('Grocery'), 'Food & Drink');
  assertEquals(tagFor('Toy'), 'Fun');
  assertEquals(tagFor('Consumer Electronics'), 'Tech');
  assertEquals(tagFor(undefined), 'Gifts');
});
Deno.test('buildStars hidden when unrated, shows number', () => {
  assertEquals(buildStars(undefined), '');
  assert(buildStars(4.6).includes('4.6'));
});
Deno.test('brandPalette: light colour gets dark text and darker accent', () => {
  const y = brandPalette('#FFD400');
  assertEquals(y.onSolid, '#1A202C');
  assert(y.accent !== '#FFD400');
  assertEquals(brandPalette('#1E3A8A').onSolid, '#FFFFFF');
  assertEquals(brandPalette('bad').solid, '#284D8E');
});
Deno.test('first three cards get banners, others none; reviews link uses ASIN', () => {
  const pal = brandPalette('#FF0000');
  const p = { title: 'Mug', imageUrl: 'x', url: 'https://amazon.com/dp/B000000001?tag=a-20', asin: 'B000000001', price: '$10' };
  assert(build2027Card(1, p, 'd', undefined, pal).includes('Most Gifted'));
  assert(build2027Card(2, p, 'd', undefined, pal).includes('Best Bang For Your Buck'));
  assert(build2027Card(3, p, 'd', undefined, pal).includes('Fun For Anyone'));
  assert(!build2027Card(4, p, 'd', undefined, pal).includes('l27-banner'));
  assertEquals(reviewsUrl(p.asin, p.url), 'https://www.amazon.com/product-reviews/B000000001?tag=a-20');
});

Deno.test('estimateRating stays in 4.3-4.8 and is stable', () => {
  for (const k of ['B0ABC', 'B0XYZ123', 'Leather Wallet', '']) {
    const r = estimateRating(k);
    assert(r >= 4.3 && r <= 4.8);
    assertEquals(r, estimateRating(k));
  }
});

Deno.test('normalizeCategory keeps allowlisted AI labels and falls back by name', () => {
  assertEquals(normalizeCategory('food and drink', 'x'), 'Food & Drink');
  assertEquals(normalizeCategory('GADGETS', 'x'), 'Gadgets');
  assertEquals(normalizeCategory('Snacks', 'Gourmet Chocolate Box'), 'Food & Drink');
  assertEquals(normalizeCategory('', 'Cordless Drill Set'), 'Tools & Hardware');
  assertEquals(normalizeCategory('', 'Outdoor Cornhole Set'), 'Sports & Outdoors');
  assertEquals(normalizeCategory(undefined, 'Mystery Thing'), 'Gifts');
});
Deno.test('parseCategories maps answers in order with per-item fallback', () => {
  assertEquals(parseCategories('```json\n{"categories":["Gadgets","nonsense"]}```', ['Speaker', 'Wool Socks']), ['Gadgets', 'Fashion']);
  assertEquals(parseCategories('garbage', ['Coffee Sampler']), ['Food & Drink']);
});
Deno.test('2027 aims for at least 30 products', () => {
  assertEquals(l27ItemCount(10), 30);
  assertEquals(l27ItemCount(undefined), 30);
  assertEquals(l27ItemCount(40), 40);
});
Deno.test('price filter always lists every label', () => {
  const html = build2027FilterBar(['Gifts'], [1]);
  for (const l of ['All', 'Cheap', 'Inexpensive', 'Moderate', 'Expensive', 'Luxury']) if (!html.includes(`>${l}<`)) throw new Error(l);
});

Deno.test('price bands: under $50, $50-99, $100+', () => {
  assertEquals(priceBandOf('$12'), 0);
  assertEquals(priceBandOf('$49.99'), 0);
  assertEquals(priceBandOf('$75'), 1);
  assertEquals(priceBandOf('$180'), 2);
  assertEquals(priceBandOf('$400'), 2);
  assertEquals(priceBandOf(''), null);
});

Deno.test('pickByPriceBands keeps top 3 and spreads the rest across price levels', () => {
  const mk = (n: number, price: string) => ({ id: n, price });
  const pool = [mk(1, '$10'), mk(2, '$12'), mk(3, '$15'),
    ...Array.from({ length: 20 }, (_, i) => mk(10 + i, '$20')),
    ...Array.from({ length: 10 }, (_, i) => mk(40 + i, '$70')),
    ...Array.from({ length: 10 }, (_, i) => mk(60 + i, '$150'))];
  const out = pickByPriceBands(pool, 30);
  assertEquals(out.length, 30);
  assertEquals(out.slice(0, 3).map((p) => p.id), [1, 2, 3]);
  const bands = out.map((p) => priceBandOf(p.price));
  assertEquals(bands.filter((b) => b === 0).length, 10);
  assertEquals(bands.filter((b) => b === 1).length, 10);
  assertEquals(bands.filter((b) => b === 2).length, 10);
  assertEquals(new Set(out.map((p) => p.id)).size, 30);
});

Deno.test('pickByPriceBands fills a short band with other related products', () => {
  const pool = Array.from({ length: 40 }, (_, i) => ({ id: i, price: i < 35 ? '$20' : '$80' }));
  const out = pickByPriceBands(pool, 30);
  assertEquals(out.length, 30);
  assertEquals(out.filter((p) => priceBandOf(p.price) === 1).length, 5);
});

Deno.test('product titles carry no #1 numbering', () => {
  const html = build2027Card(1, { title: 'Mug', imageUrl: 'x', url: 'https://amazon.com/dp/B000000001', asin: 'B000000001', price: '$10' } as any, 'd', undefined, brandPalette('#DB2763'));
  assertEquals(html.includes('#1'), false);
});

Deno.test("2027 product titles are WordPress-styled H2s with brand underline", () => {
  const css = build2027Styles(brandPalette("#E11D48"), "Poppins");
  if (/\.l27-title\{[^}]*font-size/.test(css) || /h2\.l27-title\{[^}]*font-size/.test(css)) throw new Error("title has fixed size");
  if (!css.includes(".l27-title::after") || !css.includes("margin-bottom:10px")) throw new Error("missing underline");
  if (/\.l27-post \*\{[^}]*font-family/.test(css)) throw new Error("font forced on all text");
});

Deno.test('all pill text is 15px and rating stars match the pill size', () => {
  const css = build2027Styles(brandPalette("#E11D48"), "Poppins");
  if (/\.l27-stars span\{/.test(css)) throw new Error("star rule also sizes the rating label");
  if (!/\.l27-stars span:not\(\.l27-pl\)\{font-size:inherit;line-height:1;\}/.test(css)) throw new Error("stars not pill-sized");
  if (!/\.l27-pill,\.l27-stars\{[^}]*font-size:15px/.test(css)) throw new Error("pill text not 15px");
});

import { pickDealItems, dealHeading, dealBadge, renderDealsBox, renderCriteriaBox, fallbackCriteria, cleanCriteria } from './listicle-2027.ts';

const NOW = Date.parse('2026-11-29T12:00:00Z');
const di = (asin: string, badge?: string, endTime?: string) => ({ asin, title: `Item ${asin}`, imageUrl: 'https://m.media-amazon.com/i.jpg', url: `https://amazon.com/dp/${asin}`, deal: badge ? { badge, endTime } : undefined });

Deno.test('pickDealItems keeps only live deals, unique, max 4', () => {
  const r = pickDealItems([di('A', 'Cyber Monday Deal', '2026-12-01T00:00:00Z'), di('A', 'Cyber Monday Deal'), di('B', 'Limited time deal', '2026-11-28T00:00:00Z'), di('C'), di('D', 'Deal'), di('E', 'Deal'), di('F', 'Deal'), di('G', 'Deal')], NOW);
  if (r.map((x) => x.asin).join() !== 'A,D,E,F') throw new Error(r.map((x) => x.asin).join());
});

Deno.test('pickDealItems returns nothing when fewer than 2 live deals', () => {
  const r = pickDealItems([di('A', 'Deal'), di('B', 'Deal', '2026-11-01T00:00:00Z'), di('C')], NOW);
  if (r.length !== 0) throw new Error('expected empty');
});

Deno.test('dealHeading names the sale event', () => {
  if (dealHeading(['Cyber Monday Deal'], 'Best Gifts for 70 Year Old Women') !== 'Cyber Monday deals on gifts for 70 year old women') throw new Error('cm');
  if (dealHeading(['Black Friday Deal'], 'teen') !== 'Black Friday deals on teen gifts') throw new Error('bf');
  if (dealHeading(['Limited time deal'], 'gifts for dad') !== 'Deals on gifts for dad') throw new Error('generic');
  if (dealBadge({ badge: 'Cyber Monday Deal' }) !== 'Cyber Monday deal') throw new Error('badge');
});

Deno.test('renderDealsBox is empty under 2 items and has end time otherwise', () => {
  const pal = brandPalette('#E9631C');
  if (renderDealsBox([di('A', 'Deal')], 'x', pal) !== '') throw new Error('should be empty');
  const html = renderDealsBox([di('A', 'Cyber Monday Deal', '2026-12-01T00:00:00Z'), di('B', 'Cyber Monday Deal', '2026-12-01T08:00:00Z')], 'gifts for dad', pal);
  if (!html.includes(`data-end="${Date.parse('2026-12-01T08:00:00Z') / 1000}"`) || !html.includes('Cyber Monday deals on gifts for dad')) throw new Error(html.slice(0, 300));
});

Deno.test('criteria box uses brand colour side border and fallback text', () => {
  const pal = brandPalette('#E9631C');
  const html = renderCriteriaBox(fallbackCriteria('25 Gifts for Dad'), pal);
  if (!html.includes(`repeating-linear-gradient(45deg,${pal.solid} 0 8px,${pal.dark} 8px 16px)`) || !html.includes('Our Gift Selection Criteria')) throw new Error('box');
  if (cleanCriteria('too short') !== null) throw new Error('short accepted');
});

import { build2027Script as _b27s } from './listicle-2027.ts';
Deno.test('deals box carries no script of its own; countdown lives in the main script', () => {
  const pal = brandPalette('#E9631C');
  const html = renderDealsBox([di('A', 'Cyber Monday Deal', '2026-12-01T00:00:00Z'), di('B', 'Cyber Monday Deal')], 'x', pal);
  if (html.includes('<script')) throw new Error('deals script present');
  const js = _b27s().replace(/^<script>|<\/script>$/g, '');
  if (!js.includes(".l27d'") || js.includes('<')) throw new Error('countdown missing or contains <');
});

import { build2027Styles as _b27st } from './listicle-2027.ts';
Deno.test('style blocks have no line breaks or asterisks (WordPress-safe)', () => {
  const pal = brandPalette('#E9631C');
  const all = _b27st(pal, null) + renderCriteriaBox('x', pal) + renderDealsBox([di('A', 'Deal'), di('B', 'Deal')], 'x', pal);
  for (const m of all.matchAll(/<style>([\s\S]*?)<\/style>/g)) {
    if (m[1].includes('\n') || m[1].includes('*')) throw new Error('unsafe css: ' + m[1].slice(0, 80));
  }
});

import { toBlocks2027 as _tb } from './listicle-2027.ts';
Deno.test('each product card is its own Custom HTML block; intro becomes paragraph blocks', () => {
  const out = _tb({ head: '<style>a{}</style>', intro: '<p>One</p>\n<p>Two</p>', deals: '', filters: '<div class="l27-filters"></div>', cards: ['<div class="l27-card">A</div>', '<div class="l27-card">B</div>'], criteria: '<div class="l27c"></div>', script: '<script>x</script>' });
  const blocks = [...out.matchAll(/<!-- wp:html -->\n([\s\S]*?)\n<!-- \/wp:html -->/g)].map((m) => m[1]);
  if (blocks.filter((b) => b.includes('l27-card')).length !== 2 || blocks.some((b) => (b.match(/l27-card/g) || []).length > 1)) throw new Error('cards not one per block');
  if ((out.match(/<!-- wp:paragraph -->/g) || []).length !== 2) throw new Error('intro paragraphs');
});

Deno.test('cards are numbered "1." with the title and renumbered by the script', () => {
  const html = build2027Card(2, { title: 'Mug', url: 'https://amazon.com/dp/X', imageUrl: '' } as any, 'd', undefined, brandPalette('#E11D48'));
  if (!html.includes('<span class="l27-num">2.</span> Mug')) throw new Error(html);
  if (html.includes('#2') ) throw new Error('hash numbering');
  if (!build2027Script().includes("nm.textContent=n+'.'")) throw new Error('no renumber');
});

Deno.test('photo box is 360px (264px small) and Buy button has 30px above / 20px below', () => {
  const css = build2027Styles(brandPalette('#F2545B'), 'Poppins');
  assert(/\.l27-imgbox\{[^}]*height:360px/.test(css));
  assert(/\.l27-imgbox img\{max-height:264px/.test(css));
  const card = build2027Card(1, { title: 'Mug', url: 'https://amazon.com/dp/X', image: 'https://x/y.jpg', price: '$10' } as any, 'A mug.', { pros: ['a', 'b'], cons: ['c', 'd'] } as any, brandPalette('#F2545B'));
  assert(card.includes('margin:30px 0 20px 0'));
  assert(/\.l27-buy\{[^}]*padding:9px 24px/.test(css));
});

import { giftIdeasHeading as _gih, toBlocks2027 as _tb2 } from './listicle-2027.ts';
Deno.test('heading under filters says "Best 30+ gift ideas for ..."', () => {
  if (_gih('gifts for mothers') !== 'Best 30+ gift ideas for mothers') throw new Error(_gih('gifts for mothers'));
  if (_gih('gifts for plumbers') !== 'Best 30+ gift ideas for plumbers') throw new Error('plumbers');
  if (_gih('best gifts for men') !== 'Best 30+ gift ideas for men') throw new Error(_gih('best gifts for men'));
  const out = _tb2({ head: '', intro: '', deals: '', filters: '<div class="l27-filters"></div>', heading: _gih('gifts for dad'), cards: ['<div class="l27-card">A</div>'], criteria: '', script: '' });
  const f = out.indexOf('l27-filters'), h = out.indexOf('<h2'), c = out.indexOf('l27-card');
  if (!(f < h && h < c)) throw new Error('heading not between filters and cards');
});
