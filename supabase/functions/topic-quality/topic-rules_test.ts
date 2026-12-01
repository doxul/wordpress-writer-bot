import { assertEquals } from 'jsr:@std/assert@1';
import { applyRules, keepsMeaning, stripDates } from './topic-rules.ts';

Deno.test('years and dates are removed', () => {
  assertEquals(stripDates('gifts for mom 2025').trim(), 'gifts for mom');
  const [r] = applyRules(['Best Gifts For Dad 2024/2025']);
  assertEquals(r.cleaned, 'best gifts for dad');
  assertEquals(r.verdict, 'fixed');
  assertEquals(applyRules(['christmas gifts december 2026'])[0].cleaned, 'christmas gifts');
});

Deno.test('common typos are fixed', () => {
  assertEquals(applyRules(['gifs for girfriend'])[0].cleaned, 'gifts for girlfriend');
  assertEquals(applyRules(['aniversary gifts'])[0].cleaned, 'anniversary gifts');
});

Deno.test('junk and length rules remove bad lines', () => {
  assertEquals(applyRules(['www.amazon.com gifts'])[0].verdict, 'removed');
  assertEquals(applyRules(['gifts'])[0].reason, 'too short');
  assertEquals(applyRules(['gifts gifts for mom'])[0].reason, 'repeated word');
  assertEquals(applyRules(['one two three four five six seven eight nine ten eleven twelve thirteen'])[0].reason, 'too long');
  assertEquals(applyRules(['gifts for her'])[0].verdict, 'keep');
});

Deno.test('duplicates created by cleanup are removed', () => {
  const r = applyRules(['gifts for mom', 'gifts for mom 2025', 'mom gifts for']);
  assertEquals(r.map((x) => x.verdict), ['keep', 'removed', 'removed']);
});

Deno.test('AI fixes must keep the meaning', () => {
  assertEquals(keepsMeaning('gift for boyfrend birthday', 'birthday gifts for boyfriend'), true);
  assertEquals(keepsMeaning('warframe 1999 gifts', 'gifts for gamers'), false);
});
