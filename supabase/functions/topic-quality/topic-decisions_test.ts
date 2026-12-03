import { assertEquals } from 'jsr:@std/assert@1';
import { applyRules } from './topic-rules.ts';
import { applyAiReviews } from './topic-decisions.ts';

function review(name: string, overrides: Record<string, unknown> = {}) {
  return applyAiReviews(applyRules([name], 'gifts'), { reviews: [{
    n: 1, niche: true, sense: true, fix: '', reason: '', confidence: 'high', explanation: '', ...overrides,
  }] }, 'gifts').results[0];
}

Deno.test('unsafe AI edits preserve a valid original rather than changing its recipient', () => {
  const r = review('gifts for dogs birthday', { fix: 'gifts for birthday party guests' });
  assertEquals(r.verdict, 'keep');
  assertEquals(r.cleaned, 'gifts for dogs birthday');
});

Deno.test('AI may expand a recognizable abbreviation', () => {
  const r = review('gifts for qbs', { fix: 'gifts for quarterbacks' });
  assertEquals(r.verdict, 'fixed');
  assertEquals(r.cleaned, 'gifts for quarterbacks');
  assertEquals(review('gifts for xb', { fix: 'gifts for xbox' }).cleaned, 'gifts for xbox gamers');
});

Deno.test('AI may add clarifying words without dropping the original idea', () => {
  const r = review('gifts for pancreatitis', { fix: 'gifts for pancreatitis patients' });
  assertEquals(r.verdict, 'fixed');
  assertEquals(r.cleaned, 'gifts for pancreatitis patients');
  assertEquals(review('gifts for goodluck', { fix: 'good luck gifts' }).cleaned, 'good luck gifts');
});

Deno.test('AI rewrites cannot change ages or quantities', () => {
  for (const [name, fix] of [
    ['gifts for 13 year old boy', 'gifts for 14 year old boy'],
    ['gifts for 50th anniversary', 'gifts for 60th anniversary'],
    ['gifts for two mothers', 'gifts for three mothers'],
  ]) {
    const r = review(name, { fix });
    assertEquals(r.verdict, 'keep');
    assertEquals(r.cleaned, name);
  }
});

Deno.test('AI rewrites cannot reverse gift direction', () => {
  const r = review('gifts from daughter', { fix: 'gifts for daughter' });
  assertEquals(r.verdict, 'keep');
  assertEquals(r.cleaned, 'gifts from daughter');
});

Deno.test('an unsalvageable original is removed when its AI rewrite is unsafe', () => {
  const r = review('gifts for x', {
    niche: false, sense: false, fix: 'gifts for birthday party guests', reason: 'nonsense',
    explanation: 'The single-letter recipient has no interpretable meaning',
  });
  assertEquals(r.verdict, 'removed');
  assertEquals(r.reason.startsWith('nonsense:'), true);
});

Deno.test('a lone-letter gift recipient needs a valid AI rewrite', () => {
  assertEquals(review('gifts for x').verdict, 'removed');
  const fixed = review('gifts for x', { fix: 'gifts for xbox' });
  assertEquals(fixed.verdict, 'fixed');
  assertEquals(fixed.cleaned, 'gifts for xbox gamers');
});

Deno.test('repairable grammar is fixed before a false nonsense verdict', () => {
  const r = review('best gifts for white elephant office', { sense: false, fix: 'best office white elephant gifts', reason: 'nonsense' });
  assertEquals(r.verdict, 'fixed');
  assertEquals(r.cleaned, 'best office white elephant gifts');
});

Deno.test('keywords the AI is unsure about are removed', () => {
  for (const name of ['gifts for guys hard to buy', 'gifts for everyone fitness and sports']) {
    const r = review(name, { sense: false, reason: 'nonsense', confidence: 'uncertain', explanation: 'Incomplete sentence' });
    assertEquals(r.verdict, 'removed');
    assertEquals(r.reason.startsWith('removed: AI unsure'), true);
  }
  assertEquals(review('gifts for apple', { confidence: 'uncertain' }).verdict, 'removed');
});

Deno.test('a flawed original whose only AI fix is unsafe is removed', () => {
  const r = review('gifts for 13 year old fitness boy', { sense: false, reason: 'nonsense', fix: 'gifts for 14 year old athletes', explanation: 'muddled' });
  assertEquals(r.verdict, 'removed');
});

Deno.test('an AI nonsense verdict on an odd theme + gender mix removes it', () => {
  assertEquals(review('boston terrier gifts for men', { sense: false, reason: 'nonsense', explanation: 'odd breed + gender mix' }).verdict, 'removed');
  assertEquals(review('golf gifts for men').verdict, 'keep');
});

Deno.test('a failed AI reply marks keywords for retry, never as checked', () => {
  const r = applyAiReviews(applyRules(['gifts for step dads'], 'gifts'), null, 'gifts');
  assertEquals(r.incomplete, true);
  assertEquals(r.results[0].reason, 'retry');
});

Deno.test('confident AI nonsense verdicts are not overridden as grammar-only', () => {
  const r = review('gifts for qma', { sense: false, reason: 'nonsense', explanation: 'qma is not a recognizable recipient or relationship' });
  assertEquals(r.verdict, 'removed');
  assertEquals(r.reason.startsWith('nonsense:'), true);
});

Deno.test('an off-niche verdict cannot be rescued by its grammar rewrite', () => {
  const r = review('gifts for coffee shop employees', {
    niche: false, fix: 'coffee shop employee gifts', reason: 'off-niche', explanation: 'Outside this site niche',
  });
  assertEquals(r.verdict, 'removed');
  assertEquals(r.cleaned, 'gifts for coffee shop employees');
  assertEquals(r.reason.startsWith('off-niche:'), true);
});

Deno.test('professional acronyms expand to a short main profession, never a long credential', () => {
  assertEquals(review('gifts for pmhnp', { fix: 'gifts for nurse practitioners' }).cleaned, 'gifts for nurse practitioners');
  assertEquals(review('gifts for pmhnp', { fix: 'gifts for psychiatric mental health nurse practitioners' }).cleaned, 'gifts for pmhnp');
  assertEquals(review('gifts for barbera', { fix: 'gifts for barbara' }).verdict, 'removed');
  assertEquals(review('gifts for bsf', { fix: 'gifts for best friends' }).cleaned, 'gifts for best friends');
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

Deno.test('user-reported keywords: US-English, clutter, gaming and acronyms', () => {
  assertEquals(review('gifts for xbox').cleaned, 'gifts for xbox gamers');
  assertEquals(review("valentine's day gifts for her sale").cleaned, "valentine's day gifts for her");
  assertEquals(review('gifts for madres').cleaned, 'gifts for mothers');
  assertEquals(review('gifts for retiros').cleaned, 'gifts for retirees');
  for (const k of ['rakhi gifts for brother and bhabhi', 'eid gifts for sister-in-law', 'diwali gifts for employees']) assertEquals(review(k).verdict, 'removed');
  assertEquals(review('gifts for qma').verdict, 'removed');
  assertEquals(review('gifts for bsf').verdict, 'removed');
  for (const k of ['gifts for mom', 'gifts for dads', 'gifts for ceo', 'gifts for kids', 'gifts for sales reps']) assertEquals(review(k).verdict === 'removed', false, k);
});

Deno.test('a flawed original takes the AI fix when only the critical guards pass', () => {
  const r = review('gifts for nurse cute cheap stuff', { sense: false, reason: 'nonsense', fix: 'cute nurse gifts' });
  assertEquals(r.verdict, 'fixed');
  assertEquals(r.cleaned, 'cute nurse gifts');
  const age = review('gifts for 13 year old fitness boy', { sense: false, reason: 'nonsense', fix: 'gifts for 14 year old athletes' });
  assertEquals(age.verdict === 'fixed', false);
  const rel = review('gifts for mom fitness yoga thing', { sense: false, reason: 'nonsense', fix: 'yoga gifts for women' });
  assertEquals(rel.verdict === 'fixed', false);
});
