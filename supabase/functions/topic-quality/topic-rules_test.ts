import { assertEquals } from 'jsr:@std/assert@1';
import { applyRules, keepsMeaning, stripDates, safeAiRewrite } from './topic-rules.ts';

Deno.test('years and dates are removed', () => {
  assertEquals(stripDates('gifts for mom 2025').trim(), 'gifts for mom');
  const [r] = applyRules(['Best Gifts For Dad 2024/2025']);
  assertEquals(r.cleaned, 'best gifts for dad');
  assertEquals(r.verdict, 'fixed');
  assertEquals(applyRules(['christmas gifts december 2026'])[0].cleaned, 'christmas gifts');
});

Deno.test('common typos are fixed', () => {
  assertEquals(applyRules(['gifs for girfriend'], 'gifts')[0].cleaned, 'gifts for girlfriend');
  assertEquals(applyRules(['aniversary gifts'])[0].cleaned, 'anniversary gifts');
});

Deno.test('junk and length rules remove bad lines', () => {
  assertEquals(applyRules(['www.amazon.com gifts'])[0].verdict, 'removed');
  assertEquals(applyRules(['gifts'])[0].reason, 'too short');
  assertEquals(applyRules(['gifts gifts for mom'])[0].cleaned, 'gifts for mom');
  assertEquals(applyRules(['one two three four five six seven eight nine ten eleven twelve thirteen'])[0].reason, 'review: unusual wording');
  assertEquals(applyRules(['gifts for her'])[0].verdict, 'keep');
});

Deno.test('duplicates created by cleanup are removed', () => {
  const r = applyRules(['gifts for mom', 'gifts for mom 2025', 'mom gifts for']);
  assertEquals(r.map((x) => x.verdict), ['keep', 'removed', 'fixed']);
});

Deno.test('AI fixes must keep the meaning', () => {
  assertEquals(keepsMeaning('gift for boyfrend birthday', 'birthday gifts for boyfriend'), true);
  assertEquals(keepsMeaning('warframe 1999 gifts', 'gifts for gamers'), false);
});

Deno.test('compound recipients are normalized without removal', () => {
  assertEquals(applyRules(['gifts for step dads'])[0].cleaned, 'gifts for stepdads');
  assertEquals(keepsMeaning('gifts for step dads', 'gifts for stepdads'), true);
});

Deno.test('additional corrections found in the last bulk review are safe', () => {
  for (const [before, after] of [
    ['gifts for co workers', 'gifts for coworkers'],
    ['best gifts for inlaws', 'best gifts for in-laws'],
    ['great gifts for woman', 'great gifts for women'],
    ['gifts for 5yr olds', 'gifts for 5-year-olds'],
    ['gifts for a guys car', "gifts for a guy's car"],
    ['gifts for fire fighters', 'gifts for firefighters'],
    ['gifts for new home owners', 'gifts for new homeowners'],
    ['gifts for god mom', 'gifts for godmom'],
  ]) assertEquals(keepsMeaning(before, after), true, before);
});

Deno.test('pet birthday possessives retain meaning', () => {
  assertEquals(keepsMeaning('gifts for dogs birthday', "gifts for dog's birthday"), true);
});

Deno.test('plural parents are not incorrectly made possessive', () => {
  assertEquals(applyRules(['gifts for new mothers'])[0].cleaned, 'gifts for new mothers');
  assertEquals(applyRules(['gifts for fathers'])[0].cleaned, 'gifts for fathers');
});

Deno.test('valid acronyms and accented names survive free checks', () => {
  for (const name of ['gf recipes', 'gifs for discord', 'gifts for LGBTQ friends', 'gifts for Beyoncé fans', 'gifts for DND players']) {
    assertEquals(applyRules([name])[0].verdict, 'keep');
  }
});

Deno.test('AI cannot drop recipients, numbers or change relationship direction', () => {
  assertEquals(keepsMeaning('gifts for boyfriend birthday', 'gifts for birthday'), false);
  assertEquals(keepsMeaning('gifts for 13 year old boy', 'gifts for 14 year old boy'), false);
  assertEquals(keepsMeaning('gifts from daughter', 'gifts for daughter'), false);
  assertEquals(keepsMeaning('gifts for sister', 'gifts for sitter'), false);
});

Deno.test('ages, budgets and anniversaries are not calendar dates', () => {
  for (const name of ['gifts for 25 year olds', 'gifts under $2025', 'gifts for 50th anniversary']) {
    assertEquals(applyRules([name])[0].cleaned, name);
  }
});

Deno.test('reported keyword cases', () => {
  const r = applyRules(['gifts for mothers on mothers day', "gifts for mother on mother's day", 'gifts for daughter', 'gifts from daughter', 'gifts for boyfriend', 'gifts for girlfriend'], 'gifts');
  assertEquals(r.map((x) => x.verdict), ['keep', 'removed', 'keep', 'keep', 'keep', 'keep']);
  assertEquals(applyRules(['teacher gifts for teacher appreciation'])[0].cleaned, 'gifts for teacher appreciation');
  assertEquals(applyRules(['man gifts for men'])[0].cleaned, 'gifts for men');
  assertEquals(applyRules(['how to make a bow ribbon for gifts'])[0].reason, 'question / how-to');
  assertEquals(applyRules(['best gifts for mother inlaw'])[0].cleaned, 'best gifts for mother-in-law');
  assertEquals(applyRules(['gifts for in laws'])[0].cleaned, 'gifts for in-laws');
  assertEquals(applyRules(['gifts for step dads'])[0].cleaned, 'gifts for stepdads');
  assertEquals(applyRules(['carakitonline surgery recovery luxe gifts for recovery'])[0].reason, 'review: brand prefix');
});

Deno.test('commercial-only rules from user examples', () => {
  const r = applyRules(['fun ways to give cash gifts for christmas', 'aldi is releasing new grocery items and gifts for december', 'baskets for gifts', 'gifts for best friend (woman)', 'gift baskets for her', 'gifts for dogs birthday', 'gifts for step dads'], 'gifts');
  assertEquals(r.slice(0, 3).map((x) => x.verdict), ['removed', 'removed', 'removed']);
  assertEquals(r[3].cleaned.includes('('), false);
  assertEquals(r[3].verdict === 'removed', false);
  assertEquals(r.slice(4).map((x) => x.verdict === 'removed'), [false, false, false]);
});

Deno.test('non-US currency budgets are removed before the AI review', () => {
  for (const name of ['under 50 rupees gifts for friends', 'gifts under ₹500', 'gifts under rs 50 for friends', 'gifts for friends under 2000 yen', 'gifts under 50 euros']) {
    const r = applyRules([name], 'gifts')[0];
    assertEquals(r.verdict, 'removed', name);
    assertEquals(r.reason, 'non-US currency / non-US budget', name);
  }
  assertEquals(applyRules(['gifts for php developers'], 'gifts')[0].verdict, 'keep');
  assertEquals(applyRules(['gifts under $50 for friends'], 'gifts')[0].verdict, 'keep');
});

Deno.test('bare numeric gift recipients require age or birthday context', () => {
  for (const name of ['gifts for 86', 'gifts for 12']) {
    const r = applyRules([name], 'gifts')[0];
    assertEquals(r.verdict, 'removed', name);
    assertEquals(r.reason, 'bare number has no clear recipient, age or occasion', name);
  }
  for (const name of ['gifts for 13 year old boy', 'gifts for 5-year-olds', 'gifts for 50th anniversary', 'birthday gifts for 50th woman']) {
    assertEquals(applyRules([name], 'gifts')[0].verdict === 'removed', false, name);
  }
});

Deno.test('safeAiRewrite accepts trade stem clarifications', () => {
  assertEquals(safeAiRewrite('gifts for trades', 'gifts for tradesmen'), true);
  assertEquals(safeAiRewrite('gifts for trades', 'gifts for tradespeople'), true);
});

Deno.test('single-theme simplification drops one leading modifier only', () => {
  assertEquals(safeAiRewrite('hostess gifts for people who have everything', 'gifts for people who have everything'), true);
  assertEquals(safeAiRewrite("football valentine's gifts for him", "valentine's gifts for him"), true);
  assertEquals(safeAiRewrite('gifts for football', 'gifts for football lovers'), true);
  assertEquals(safeAiRewrite('football gifts', 'gifts for football lovers'), true);
  assertEquals(safeAiRewrite('mom gifts for daughter', 'gifts for daughter'), false);
  assertEquals(safeAiRewrite('hostess gifts', 'gifts'), false);
  assertEquals(safeAiRewrite('gifts for him from mom', 'gifts from mom'), false);
});

import { applyRules as ar2, safeAiRewrite as sar2 } from './topic-rules.ts';
Deno.test('names, vague audiences, occasion materials, slang, short acronym expansions', () => {
  const r = (s: string) => ar2([s], 'gifts')[0];
  if (r('gifts for barbara').verdict !== 'removed' || r('gifts for barbera').verdict !== 'removed') throw new Error('name kept');
  if (r('gifts for followers').verdict !== 'removed') throw new Error('vague kept');
  if (r("pearl gifts for valentine's day").cleaned !== "valentine's day gifts") throw new Error(r("pearl gifts for valentine's day").cleaned);
  if (r('pearl anniversary gifts').cleaned !== 'pearl anniversary gifts') throw new Error('anniversary changed');
  if (r('gifts for glama').cleaned !== 'gifts for grandma') throw new Error('slang');
  if (r('gifts for mom').verdict === 'removed') throw new Error('mom removed');
  if (!sar2('gifts for pmhnp', 'gifts for nurse practitioners')) throw new Error('short expansion rejected');
  if (sar2('gifts for pmhnp', 'gifts for psychiatric mental health nurse practitioners')) throw new Error('long expansion accepted');
});

Deno.test('spreadsheet v2 examples are fixed locally', () => {
  const c = (x: string) => applyRules([x], 'gifts')[0];
  assertEquals(c('gifts for top hat hello kitty').verdict, 'removed');
  assertEquals(c('gifts for friends hello kitty island adventure').verdict, 'removed');
  assertEquals(c('gifts for srna').cleaned, 'gifts for nurse anesthetist');
  assertEquals(c('gifts for him 40').cleaned, '40th birthday gifts for him');
  assertEquals(c('gifts for him accessories').cleaned, 'accessory gifts for him');
  assertEquals(c('gifts for quinces').cleaned, 'gifts for quinceanera');
  assertEquals(c('ldr valentine\'s day gifts for him').cleaned, "long distance valentine's day gifts for him");
  assertEquals(c("running gifts for father's day").cleaned, "father's day gifts for runners");
  assertEquals(c('wood wedding anniversary gifts for her').cleaned, 'wooden wedding anniversary gifts for her');
  assertEquals(c('canvas gifts for him').cleaned, 'canvas art gifts for him');
  assertEquals(c('gifts for closings').cleaned, 'real estate closing gifts');
  assertEquals(safeAiRewrite('texas gifts for him', 'gifts for him in texas'), false);
});
