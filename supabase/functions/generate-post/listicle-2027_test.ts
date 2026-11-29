import { assertEquals, assert } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { priceTier, tagFor, normalizeCategory, parseCategories, l27ItemCount, build2027FilterBar, buildStars, estimateRating, brandPalette, build2027Card, reviewsUrl } from './listicle-2027.ts';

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
Deno.test('2027 aims for at least 20 products', () => {
  assertEquals(l27ItemCount(10), 20);
  assertEquals(l27ItemCount(undefined), 20);
  assertEquals(l27ItemCount(25), 25);
});
Deno.test('price filter always lists every label', () => {
  const html = build2027FilterBar(['Gifts'], [1]);
  for (const l of ['All', 'Cheap', 'Inexpensive', 'Moderate', 'Expensive', 'Luxury']) if (!html.includes(`>${l}<`)) throw new Error(l);
});
