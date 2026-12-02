import { assertEquals } from 'jsr:@std/assert@1';
import { applyRules } from './topic-rules.ts';
import { applyAiReviews } from './topic-decisions.ts';

function review(name: string, overrides: Record<string, unknown> = {}) {
  return applyAiReviews(applyRules([name], 'gifts'), { reviews: [{
    n: 1, niche: true, sense: true, fix: '', reason: '', confidence: 'high', explanation: '', ...overrides,
  }] }, 'gifts').results[0];
}

Deno.test('unsafe AI edits preserve original rather than remove it', () => {
  const r = review('gifts for dogs birthday', { fix: 'gifts for birthday party guests' });
  assertEquals(r.verdict, 'keep');
  assertEquals(r.cleaned, 'gifts for dogs birthday');
});

Deno.test('repairable grammar is fixed before a false nonsense verdict', () => {
  const r = review('best gifts for white elephant office', { sense: false, fix: 'best office white elephant gifts', reason: 'nonsense' });
  assertEquals(r.verdict, 'fixed');
  assertEquals(r.cleaned, 'best office white elephant gifts');
});

Deno.test('on-niche search fragments survive even when AI calls them nonsense', () => {
  for (const name of ['gifts for guys hard to buy', 'gifts for baptism girl', 'best gifts for tech']) {
    assertEquals(review(name, { sense: false, reason: 'nonsense', explanation: 'Incomplete sentence' }).verdict, 'keep');
  }
});

Deno.test('Amazon gift topics are not store-exclusive rejects', () => {
  assertEquals(review('amazon top gifts for men', { niche: false, reason: 'brand store', explanation: 'Amazon-specific' }).verdict, 'keep');
});

Deno.test('physical gifts for game fans are not in-game items', () => {
  assertEquals(review('gifts for dungeons and dragons players', { niche: false, reason: 'game/in-game item', explanation: 'Game name' }).verdict, 'keep');
});

Deno.test('clear irrelevant topics still get excluded with a specific reason', () => {
  for (const [name, reason] of [
    ['how to fix a leaking faucet', 'off-niche'],
    ['warframe best gifts for each character', 'game/in-game item'],
    ['aldi is releasing new grocery items and gifts for december', 'news headline'],
    ['coffee baskets for gifts delivery toronto ontario canada', 'local/store-only'],
    ['xyz blarg zzzz', 'nonsense'],
  ]) {
    assertEquals(review(name, { niche: false, sense: reason !== 'nonsense', reason, explanation: 'Clearly outside physical gift-guide intent' }).verdict, 'removed');
  }
});

Deno.test('uncertain exclusions stay selected for review', () => {
  assertEquals(review('gifts for apple', { niche: false, sense: false, reason: 'nonsense', confidence: 'uncertain', explanation: 'May refer to Apple accessories' }).verdict, 'keep');
});

Deno.test('missing malformed or duplicated numbered decisions never remove a keyword', () => {
  const base = { n: 1, niche: false, sense: false, fix: '', reason: 'nonsense', confidence: 'high', explanation: 'Bad' };
  for (const input of [null, { reviews: [] }, { reviews: [null] }, { reviews: [base, base] }, { reviews: [{ ...base, n: '1' }] }, { reviews: [{ ...base, confidence: undefined }] }]) {
    const r = applyAiReviews(applyRules(['gifts for step dads']), input, 'gifts');
    assertEquals(r.results[0].verdict, 'fixed');
    assertEquals(r.incomplete, true);
  }
});

Deno.test('final dedupe retains direction of gift relationships', () => {
  const results = applyAiReviews(applyRules(['gifts from daughter', 'gifts for daughter']), { reviews: [] }, 'gifts').results;
  assertEquals(results.map((r) => r.verdict), ['keep', 'keep']);
});
Deno.test('glued shop name may be dropped but nothing invented', () => {
  const run = (fix: string) => applyAiReviews(applyRules(['carakitonline surgery recovery luxe gifts for recovery'], 'gifts'), { reviews: [{
    n: 1, niche: true, sense: false, fix, reason: 'brand store', confidence: 'high', explanation: 'store name prefix' }] }, 'gifts').results[0];
  assertEquals(run('luxe surgery recovery gifts').cleaned, 'luxe surgery recovery gifts');
  assertEquals(run('luxe surgery recovery gifts for nurses').cleaned, 'carakitonline surgery recovery luxe gifts for recovery');
});
