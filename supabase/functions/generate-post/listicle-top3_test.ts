import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { pickTop3ByPrice, parseExtras, buildTop3Section, buildTop3ProductBlock, stripIntroPreamble } from "./listicle-top3.ts";

Deno.test("top 3 are the most expensive, Best Overall (priciest) in the middle", () => {
  const prices = ["$10.00", "$55.99", "$20", "$1,200.50", "$80", "$5"];
  // order = [Editor's Pick (2nd), Best Overall (1st), Also Good (3rd)]
  assertEquals(pickTop3ByPrice(prices), [4, 3, 1]);
});

Deno.test("products without prices rank after priced ones", () => {
  assertEquals(pickTop3ByPrice(["Price not available", "$30", "$40", undefined]), [1, 2, 0]);
});

Deno.test("no prices at all falls back to first 3 in list order", () => {
  // list #1 becomes Best Overall (middle), #2 Editor's Pick, #3 Also Good
  assertEquals(pickTop3ByPrice([undefined, undefined, undefined, undefined]), [1, 0, 2]);
});

Deno.test("badges: Editor's Pick, Best Overall, Also Good", () => {
  const p = { title: "A", imageUrl: "", url: "u" };
  const html = buildTop3Section("drills", [p, p, p]);
  const a = html.indexOf("Editor's Pick"), b = html.indexOf("Best Overall"), c = html.indexOf("Also Good");
  assertEquals(a > 0 && a < b && b < c, true);
});

Deno.test("unreadable extras leave products without pros/cons", () => {
  assertEquals(parseExtras("garbage", 2), [undefined, undefined]);
  const r = parseExtras('[{"pros":["a","b"],"cons":["c","d","e"],"long":"x"}]', 2);
  assertEquals(r[0]?.cons, ["c", "d"]);
  assertEquals(r[1], undefined);
});

Deno.test('layout: only buttons link to Amazon, new headline, no best border', () => {
  const p = (n: number) => ({ title: `P${n}`, imageUrl: `https://img/${n}.jpg`, url: `https://amzn.to/${n}?tag=x` });
  const sec = buildTop3Section('Gifts', [p(1), p(2), p(3)]);
  const block = buildTop3ProductBlock(1, p(1), 'short', { long: 'l', pros: ['a'], cons: ['b'] });
  for (const html of [sec, block]) {
    const links = html.match(/<a [^>]*>[\s\S]*?<\/a>/g) ?? [];
    for (const l of links) assertEquals(l.includes('Buy on Amazon'), true);
  }
  assertEquals(sec.includes('>Our Top 3 Picks</h2>'), true);
  assertEquals(sec.includes('#FA5FAA;border-radius:10px'), false);
  assertEquals(sec.includes('2px solid'), false);
});

Deno.test('stripIntroPreamble removes AI lead-in lines', () => {
  assertEquals(stripIntroPreamble('Here are the two intro paragraphs:\n\nReal intro.'), 'Real intro.');
  assertEquals(stripIntroPreamble('Here are two intro paragraphs on gift ideas for an 80-year-old woman:\nText'), 'Text');
  assertEquals(stripIntroPreamble('Here is why grandmas love gifts.'), 'Here is why grandmas love gifts.');
});

Deno.test('Pros/Cons labels are bold paragraphs, not headings (kept out of TOC)', () => {
  const b = buildTop3ProductBlock(1, { title: 'P', imageUrl: '', url: 'u' }, 's', { long: '', pros: ['a'], cons: ['b'] });
  assertEquals(/<h[1-6][^>]*>\s*(Pros|Cons):/.test(b), false);
  assertEquals(b.includes('font-weight:700;margin:18px 0 8px 0;line-height:1.5em;">Pros:</p>'), true);
});

import { pickTop3ByReviews, pickTop3ByReviewOrder } from "./listicle-top3.ts";
Deno.test("top 3 are best rated/reviewed, not priciest; many reviews beat a tiny 5.0", () => {
  const items = [
    { rating: 5.0, reviewCount: 3 },      // 0 tiny sample
    { rating: 4.7, reviewCount: 12000 },  // 1 best
    { rating: 4.5, reviewCount: 3000 },   // 2 second
    {},                                   // 3 unrated
    { rating: 4.2, reviewCount: 800 },    // 4 third
  ];
  assertEquals(pickTop3ByReviews(items), [2, 1, 4]);
});
Deno.test("no ratings at all keeps Amazon order", () => {
  assertEquals(pickTop3ByReviews([{}, {}, {}, {}]), [1, 0, 2]);
});

Deno.test('pickTop3ByReviewOrder ranks by Amazon review-sorted position, not list order', () => {
  const items = ['A1','B2','C3','D4','E5'].map((asin) => ({ asin }));
  // Best reviewed: D4, then B2, then E5 → [editorsPick=2nd, bestOverall=1st, alsoGood=3rd]
  assertEquals(pickTop3ByReviewOrder(items, ['ZZ', 'D4', 'B2', 'E5', 'A1']), [1, 3, 4]);
});

Deno.test('pickTop3ByReviewOrder fills from list order when few matches', () => {
  const items = ['A1','B2','C3','D4'].map((asin) => ({ asin }));
  assertEquals(pickTop3ByReviewOrder(items, ['c3']), [0, 2, 1]);
});

import { top3AmazonQuery, pickTop3ByAmazonOrder } from './listicle-top3.ts';
Deno.test('top3AmazonQuery keeps the exact gift phrase', () => {
  if (top3AmazonQuery('Best Gifts For Grandpa Who Loves Gardening') !== 'gifts for grandpa who loves gardening') throw new Error('gardening');
  if (top3AmazonQuery('Best Gifts For Mom Who Loves Yoga') !== 'gifts for mom who loves yoga') throw new Error('yoga');
  if (top3AmazonQuery('Top 10 Gifts For Dad Who Loves Woodworking 2026') !== 'gifts for dad who loves woodworking') throw new Error('woodworking');
});
Deno.test('top3 uses Amazon first 3, #1 as best overall', () => {
  if (JSON.stringify(pickTop3ByAmazonOrder(10)) !== '[1,0,2]') throw new Error('order');
});

import { audienceGender, productConflictsAudience } from './listicle-top3.ts';
Deno.test('grandpa topics drop women products', () => {
  const g = audienceGender('Best Gifts For Grandpa Who Loves Gardening');
  if (g !== 'male') throw new Error('gender');
  if (!productConflictsAudience('Personalized Garden Tools Set for Women', g)) throw new Error('women kept');
  if (productConflictsAudience('Gardening Socks for Men', g)) throw new Error('men dropped');
  if (!productConflictsAudience('Yoga Mat for Him', audienceGender('Best Gifts For Mom Who Loves Yoga'))) throw new Error('him kept');
  if (audienceGender('Best Gifts For Teen Who Loves Painting') !== null) throw new Error('neutral');
});

import { nameFromAmazonTitle } from './listicle-top3.ts';
Deno.test('product names must come from the Amazon name', () => {
  const t = 'Onebttl Gardening Gifts for Men, Stainless Steel Insulated Travel Tumbler for Gardeners, 20oz';
  if (nameFromAmazonTitle('Stainless Steel Insulated Travel Tumbler for Gardeners', t) !== 'Stainless Steel Insulated Travel Tumbler for Gardeners') throw new Error('accept');
  if (nameFromAmazonTitle('My Green Thumb Companion', t) !== null) throw new Error('reject');
  if (nameFromAmazonTitle('TRAVEL TUMBLER', t) !== 'Travel Tumbler') throw new Error('caps');
});

Deno.test('product names get Title Case and drop for men', () => {
  const t = 'Onebttl Gardening Gifts for Men, 20oz Stainless Steel Insulated Travel Tumbler for Gardeners';
  if (nameFromAmazonTitle('20oz stainless steel insulated travel tumbler for gardeners', t) !== 'Stainless Steel Insulated Travel Tumbler for Gardeners') throw new Error(nameFromAmazonTitle('20oz stainless steel insulated travel tumbler for gardeners', t) || 'null');
  if (nameFromAmazonTitle('Gardening Tumbler for Men', t) !== 'Gardening Tumbler') throw new Error('men');
});

Deno.test('amazonButtonStyle uses chosen hex colour, ignores invalid', async () => {
  const { amazonButtonStyle } = await import('./listicle-top3.ts');
  if (!amazonButtonStyle('#FF9900').includes('background:#FF9900 !important')) throw new Error('missing colour');
  if (amazonButtonStyle('') !== '' || amazonButtonStyle('red;}') !== '') throw new Error('invalid accepted');
});

Deno.test('top3FontStyle loads chosen font, rejects unsafe names', async () => {
  const { top3FontStyle } = await import('./listicle-top3.ts');
  if (!top3FontStyle('Open Sans').includes("font-family:'Open Sans'")) throw new Error('missing font');
  if (top3FontStyle('') !== '' || top3FontStyle("x';}body{") !== '') throw new Error('unsafe accepted');
});

import { audienceAge, productConflictsAge } from "./listicle-top3.ts";
Deno.test('age filter: adult/teen topics drop toddler toys, kid topics keep them', () => {
  assertEquals(audienceAge('Gift Ideas For 19 Year Old Boy'), 'adult');
  assertEquals(productConflictsAge('Bubble Lawn Mower for Toddlers', audienceAge('gift ideas for 19 year old boy')), true);
  assertEquals(productConflictsAge('Bubble Lawn Mower Toy', 'adult'), true);
  assertEquals(productConflictsAge('Fidget Pen for Teens', 'adult'), false);
  assertEquals(audienceAge('gifts for toddler boy'), 'kid');
  assertEquals(productConflictsAge('Bubble Lawn Mower for Toddlers', audienceAge('gifts for toddler boy')), false);
  assertEquals(audienceAge('gifts for 5 year old girl'), 'kid');
});

Deno.test('product block: button, description paragraphs, then pros and cons (no long description)', () => {
  const b = buildTop3ProductBlock(1, { title: 'P', imageUrl: '', url: 'u' }, 'Line one.\n\nLine two.', { long: 'LONGTEXT', pros: ['a'], cons: ['b'] });
  assertEquals(b.includes('<p style="margin:0 0 15px 0;">Line one.</p><p style="margin:0 0 15px 0;">Line two.</p>'), true);
  assertEquals(b.includes('LONGTEXT'), false);
  const btn = b.indexOf('Buy on Amazon'), desc = b.indexOf('Line one.'), pros = b.indexOf('Pros:'), cons = b.indexOf('Cons:');
  assertEquals(btn < desc && desc < pros && pros < cons, true);
});

import { acceptProductName } from "./listicle-top3.ts";
Deno.test('product names: rewritten names must name the real item and be unique', () => {
  const amz = '80th Birthday Gifts for Women Her Cool 80 Year Old Birthday Gifts for Women Tumbler';
  assertEquals(acceptProductName('Birthday Women', amz, 'Gift Ideas For 80 Year Old Woman', new Set()), null);
  assertEquals(acceptProductName('Birthday Women Her Cool Year Old', amz, 't', new Set()), null);
  assertEquals(acceptProductName('80th Birthday Insulated Tumbler for Her', amz, 't', new Set()), '80th Birthday Insulated Tumbler for Her');
  assertEquals(acceptProductName('Tumbler for Her Birthday', amz, 't', new Set(['tumbler for her birthday'])), null);
  assertEquals(acceptProductName('My Green Thumb Companion', 'Stainless Steel Insulated Travel Tumbler for Gardeners', 't', new Set()), null);
  assertEquals(acceptProductName('Vintage 1988 Fleece Socks', 'Plush Coral Fleece Vintage 1988 Sole Text Socks', 't', new Set()), 'Vintage 1988 Fleece Socks');
});

import { acceptLooseProductName } from "./listicle-top3.ts";
Deno.test('loose fallback name: needs a real item word', () => {
  assertEquals(acceptLooseProductName('Birthday Women Her Cool Year Old', 't', new Set()), null);
  assertEquals(acceptLooseProductName('80th Birthday Keepsake Box for Her', 't', new Set()), '80th Birthday Keepsake Box for Her');
});

import { isRefusalDescription as _isRefusal, chunkIndexes as _chunk } from './listicle-top3.ts';
Deno.test('refusal text is caught as a bad description', () => {
  if (!_isRefusal('This product does not match the topic "Best Gift Ideas For 25-Year-Old Woman Birthday". Skipping this product.')) throw new Error('missed refusal');
  if (_isRefusal('This soft throw blanket keeps her warm on cold nights and washes easily.')) throw new Error('false positive');
});
Deno.test('descriptions are written 2 products per call', () => {
  const g = _chunk(10);
  if (g.length !== 5 || g.some((x) => x.length !== 2) || g[4][1] !== 9) throw new Error(JSON.stringify(g));
});

import { productFactSheet, itemTypeWord, descriptionDrifts } from "./listicle-top3.ts";
const mug = { title: "80th Birthday Gifts for Women Decorative Mug 1946", brand: "Onebttl", productGroup: "Kitchen", features: ["【Perfect 80th Birthday Gifts for Women】 This 11 oz ceramic mug is dishwasher safe", "Great gifts for mom, grandma on her birthday", "Printed on both sides with lasting ink"] };
Deno.test('fact sheet keeps real details and drops gift filler', () => {
  const s = productFactSheet(mug);
  if (!/Brand: Onebttl/.test(s) || !/Category: Kitchen/.test(s) || !/ceramic mug/.test(s) || !/Printed on both sides/.test(s)) throw new Error(s);
  if (/gifts? for/i.test(s)) throw new Error(s);
});
Deno.test('drift check catches photo album text written for a mug', () => {
  assertEquals(itemTypeWord(mug), 'mug');
  assertEquals(descriptionDrifts('This photo album lets her keep memories of family trips.', mug), true);
  assertEquals(descriptionDrifts('This ceramic mug holds her morning coffee.', mug), false);
});

import { isFillerOnlyName, nameMatchesDescription, factFallbackName, copiesAmazonWording } from './listicle-top3.ts';
Deno.test('filler-only names rejected', () => {
  if (!isFillerOnlyName('Birthday Women')) throw new Error('should be filler');
  if (isFillerOnlyName('Lavender Scented Candle')) throw new Error('real item');
});
Deno.test('name must match description item', () => {
  if (nameMatchesDescription('Insulated Travel Tumbler', 'This canvas tote bag holds everything she needs.')) throw new Error('mismatch');
  if (!nameMatchesDescription('Canvas Tote Bag', 'This canvas tote bag holds everything.')) throw new Error('match');
});
Deno.test('fact fallback builds item name', () => {
  const n = factFallbackName({ title: 'Birthday Gifts for Women 80 Year Old Ceramic Mug' }, new Set());
  if (n !== 'Ceramic Mug') throw new Error(String(n));
});
Deno.test('copied amazon wording flagged', () => {
  const p = { title: 'Socks', features: ['Soft cotton crew socks suitable as a birthday gift for son grandson nephew'] };
  if (!copiesAmazonWording('These are great, suitable as a birthday gift for son grandson nephew.', p)) throw new Error('copy');
  if (!copiesAmazonWording('A fun pick for a son, grandson, nephew or friend.', { title: 'x' })) throw new Error('list');
  if (copiesAmazonWording('Soft cotton socks he will wear every day.', p)) throw new Error('fine');
});

Deno.test('isVagueProductName flags names that do not say what the item is', async () => {
  const { isVagueProductName } = await import('./listicle-top3.ts');
  for (const n of ['Young Bag', 'Package Blanket', 'Gathering Cap', 'Birthday Trivia Challenge Take Walk Down', 'Basket', 'Loved Box', 'Excitement Stand', 'Joyful Moments Set']) if (!isVagueProductName(n)) throw new Error(`should be vague: ${n}`);
  for (const n of ['Insulated Coffee Tumbler', 'Eight Decades Birthday Necklace', 'Fidget Pen with Stylus Tip', 'Sherpa Lined Slipper Socks with Non-Slip Grips', '1946 Birthday Memory Book']) if (isVagueProductName(n)) throw new Error(`should be clear: ${n}`);
});

Deno.test('properCaseName capitalises product names properly', async () => {
  const { properCaseName } = await import('./listicle-top3.ts');
  const eq = (a: string, b: string) => { if (a !== b) throw new Error(`${a} !== ${b}`); };
  eq(properCaseName('Game console throw blanket'), 'Game Console Throw Blanket');
  eq(properCaseName('Funny 18th birthday socks for guys'), 'Funny 18th Birthday Socks for Guys');
  eq(properCaseName('Tote, makeup bag, cup, and candle set'), 'Tote, Makeup Bag, Cup, and Candle Set');
  eq(properCaseName('Fidget Pen with Stylus Tip'), 'Fidget Pen with Stylus Tip');
  eq(properCaseName('non-slip USB lamp'), 'Non-Slip USB Lamp');
  eq(properCaseName('socks with 3d pop-up card'), 'Socks with 3D Pop-Up Card');
});

import { top3BroaderQueries } from './listicle-top3.ts';
Deno.test('top3BroaderQueries loosens age and anniversary phrases', () => {
  const a = top3BroaderQueries('gift ideas for 77 year old woman');
  if (!a.includes('gifts for elderly woman')) throw new Error(JSON.stringify(a));
  const b = top3BroaderQueries('10 year anniversary gifts for him');
  if (!b.includes('anniversary gifts for him') || !b.includes('anniversary gifts for husband')) throw new Error(JSON.stringify(b));
  if (top3BroaderQueries('gifts for mom who loves yoga').length !== 0) throw new Error('no-op expected');
});

import { listOrderTopLast as _lotl } from './listicle-top3.ts';
Deno.test('top picks become last 3 of the 10 list', () => {
  const o = _lotl(10, [1, 0, 2]).join(',');
  if (o !== '3,4,5,6,7,8,9,0,1,2') throw new Error(o);
});
