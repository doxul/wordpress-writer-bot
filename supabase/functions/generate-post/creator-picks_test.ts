import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { matchCreatorProducts, mergeCreatorFirst, type CreatorCandidate } from './creator-picks.ts';
const now = Date.parse('2026-12-06T12:00:00Z');
const watch: CreatorCandidate = { id: 'watch', asin: 'B08N5WRWNW', title: 'Luxury Watch for Men', audience_tags: ['men'], keywords: ['watch'], active: true, commission_pct: null, ends_at: null, use_count: 0, campaign: { commission_pct: 20, starts_at: '2026-12-01', ends_at: '2027-01-01', archived: false, site_ids: [] } };
Deno.test('men, father and uncles all get the tagged adult-male watch', () => {
  for (const topic of ['gifts for men', 'gifts for father', 'gifts for uncles']) assertEquals(matchCreatorProducts(topic, [watch], now, 'site').length, 1);
});
Deno.test('opposite-gender and child posts never get adult male watches', () => {
  for (const topic of ['gifts for women', 'gifts for 1 year old boy', 'gifts for little girls']) assertEquals(matchCreatorProducts(topic, [watch], now, 'site').length, 0);
});
Deno.test('specific topics require matching product keywords', () => {
  assertEquals(matchCreatorProducts('gifts for golfers', [watch], now, 'site').length, 0);
  assertEquals(matchCreatorProducts('watch gifts for men', [watch], now, 'site').length, 1);
});
Deno.test('highest effective commission first, ties go to less-used item, duplicate ASIN only once', () => {
  const products = [{ ...watch, id: 'low', asin: 'B000000001', commission_pct: 5 }, { ...watch, id: 'used', asin: 'B000000002', use_count: 3 }, watch, { ...watch, id: 'dup', commission_pct: 10 }];
  assertEquals(matchCreatorProducts('gifts for men', products, now, 'site').map((p) => p.id), ['watch', 'used', 'low']);
});
Deno.test('expired, future, disabled, archived and wrong-site campaigns are excluded', () => {
  const variants = [{ ...watch, ends_at: '2026-12-05' }, { ...watch, active: false }, { ...watch, campaign: { ...watch.campaign, archived: true } }, { ...watch, campaign: { ...watch.campaign, starts_at: '2026-12-07' } }, { ...watch, campaign: { ...watch.campaign, ends_at: '2026-12-05' } }, { ...watch, campaign: { ...watch.campaign, site_ids: ['other'] } }];
  assertEquals(matchCreatorProducts('gifts for men', variants, now, 'site'), []);
});
Deno.test('campaign products can fill all 30 slots, not just the top three', () => {
  const picks = Array.from({ length: 30 }, (_, i) => ({ asin: `B${String(i).padStart(9, '0')}` }));
  assertEquals(mergeCreatorFirst(picks, [{ asin: 'B999999999' }], 30), picks);
});
Deno.test('campaign products are placed first and never repeated in Amazon fill', () => {
  assertEquals(mergeCreatorFirst([{ asin: 'B000000001' }, { asin: 'B000000002' }], [{ asin: 'B000000001' }, { asin: 'B000000003' }], 3).map((p) => p.asin), ['B000000001', 'B000000002', 'B000000003']);
});Deno.test('auto-tagged men watch reaches dad/uncle posts and watch-lover posts, never women or golf', () => {
  const olevs = { ...watch, title: 'OLEVS Watch Men Luxury Stainless Steel', audience_tags: ['men', 'adult'], keywords: ['watch', 'luxury'] };
  for (const t of ['gifts for dad', 'gifts for uncles', 'gifts for men who love watches']) assertEquals(matchCreatorProducts(t, [olevs], now, 'site').length, 1, t);
  for (const t of ['gifts for women', 'gifts for golfers']) assertEquals(matchCreatorProducts(t, [olevs], now, 'site').length, 0, t);
});
