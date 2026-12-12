import { assertEquals, assert } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { itemNameTokens, topicHint, infolistImageQueries, hostMatchesItem, ogImageFromHtml, scoreItemCandidate, rankItemCandidates, itemVisionPrompt, bannerFileName, ITEM_TRUSTED_SCORE } from "./infolist-images.ts";

Deno.test("name tokens drop filler words", () => assertEquals(itemNameTokens('The Pocketbook App'), ['pocketbook']));
Deno.test("topic hint is the singular core phrase", () => {
  assertEquals(topicHint('Best Day Trading Platforms for beginners'), 'day trading platform');
  assertEquals(topicHint('top 10 budgeting apps'), 'budgeting app');
});
Deno.test("queries ask for the product and its logo, never a headshot", () => {
  const q = infolistImageQueries('Quicken', 'best budgeting apps');
  assertEquals(q, ['Quicken budgeting app', 'Quicken logo']);
  assert(!q.some((x) => /headshot|press photo/i.test(x)));
});
Deno.test("official site must carry the item name", () => {
  assert(hostMatchesItem('https://www.getpocketbook.com/', 'Pocketbook'));
  assert(hostMatchesItem('https://td-ameritrade.com', 'TD Ameritrade'));
  assert(!hostMatchesItem('https://example.com', 'Pocketbook'));
});
Deno.test("og:image is read in either attribute order and made absolute", () => {
  assertEquals(ogImageFromHtml('<meta property="og:image" content="/img/a.png">', 'https://x.com/p'), 'https://x.com/img/a.png');
  assertEquals(ogImageFromHtml('<meta content="https://c.dn/b.jpg?a=1&amp;b=2" name="twitter:image">', 'https://x.com'), 'https://c.dn/b.jpg?a=1&b=2');
  assertEquals(ogImageFromHtml('<p>none</p>', 'https://x.com'), '');
});
Deno.test("logos and screenshots are allowed; unrelated, stock and tiny pictures are not", () => {
  assert(scoreItemCandidate({ url: 'https://cdn.site.com/quicken-logo.png' }, 'Quicken')! >= ITEM_TRUSTED_SCORE);
  assert(scoreItemCandidate({ url: 'https://a.com/x.jpg', title: 'Quicken dashboard screenshot' }, 'Quicken') !== null);
  assertEquals(scoreItemCandidate({ url: 'https://a.com/random.jpg', title: 'Some other thing' }, 'Quicken'), null);
  assertEquals(scoreItemCandidate({ url: 'https://www.shutterstock.com/quicken.jpg' }, 'Quicken'), null);
  assertEquals(scoreItemCandidate({ url: 'https://a.com/quicken.png', width: 64, height: 64 }, 'Quicken'), null);
});
Deno.test("partial name matches rank below full matches and the official picture comes first", () => {
  const ranked = rankItemCandidates([
    { url: 'https://a.com/interactive.jpg' },
    { url: 'https://a.com/interactive-brokers.jpg' },
    { url: 'https://ibkr.com/og.png', official: true },
    { url: 'https://a.com/interactive-brokers.jpg' },
  ], 'Interactive Brokers');
  assertEquals(ranked.map((r) => r.url), ['https://ibkr.com/og.png', 'https://a.com/interactive-brokers.jpg', 'https://a.com/interactive.jpg']);
  assert(ranked[2].score < ITEM_TRUSTED_SCORE);
});
Deno.test("photo check accepts logos and screenshots and requires no person", () => {
  const p = itemVisionPrompt('Quicken', 'best budgeting apps');
  assert(/logo/i.test(p.user) && /screenshot/i.test(p.user));
  assert(!/facing the camera|head-and-shoulders/i.test(p.system + p.user));
});
Deno.test("banner file names are safe", () => assertEquals(bannerFileName('Best Buy Credit Card!', 'ab12cd'), 'banners/best-buy-credit-card-ab12cd.jpg'));
