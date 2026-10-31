import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { deepinfraRecipeBody, mergeHybridHits } from './deepinfra-recipe.ts';

Deno.test('empty and unreadable batch recipes use normal DeepSeek without precomputed', () => {
  for (const text of ['', '{}', '{"":""}', 'not JSON', '{"recipe":null,"blogIntro":""}']) {
    assertEquals(deepinfraRecipeBody({ text }), { aiProvider: 'deepseek', aiModel: 'deepseek-v4-flash' });
  }
});

Deno.test('valid bundled recipe passes unchanged to existing recipe assembly', () => {
  const recipe = { blogIntro: 'Intro', recipe: { title: 'Chicken soup' }, faq: '<p>FAQ</p>', conclusion: 'Finish' };
  assertEquals(deepinfraRecipeBody({ text: JSON.stringify(recipe) }), {
    aiProvider: 'deepseek', aiModel: 'deepseek-v4-flash', precomputed: recipe,
  });
});

Deno.test('batch errors and missing results use normal DeepSeek', () => {
  assertEquals(deepinfraRecipeBody({ text: '{"blogIntro":"Intro"}', error: 'Request failed' }), {
    aiProvider: 'deepseek', aiModel: 'deepseek-v4-flash',
  });
  assertEquals(deepinfraRecipeBody(), { aiProvider: 'deepseek', aiModel: 'deepseek-v4-flash' });
});

Deno.test('hybrid: recipe card comes from DeepSeek half, prose from writer half', () => {
  const prose = { text: JSON.stringify({ blogIntro: 'Intro', faq: '<p>F</p>', conclusion: 'End', recipe: { title: 'llama card' } }) };
  const recipe = { text: JSON.stringify({ recipe: { title: 'deepseek card' } }) };
  const body = deepinfraRecipeBody(mergeHybridHits(prose, recipe));
  assertEquals(body.precomputed, { blogIntro: 'Intro', recipe: { title: 'deepseek card' }, faq: '<p>F</p>', conclusion: 'End' });
});

Deno.test('hybrid: missing either half falls back to normal DeepSeek', () => {
  const prose = { text: JSON.stringify({ blogIntro: 'Intro' }) };
  const recipe = { text: JSON.stringify({ recipe: { title: 'x' } }) };
  assertEquals(deepinfraRecipeBody(mergeHybridHits(prose, { text: '{}' })).precomputed, undefined);
  assertEquals(deepinfraRecipeBody(mergeHybridHits({ text: '' }, recipe)).precomputed, undefined);
  assertEquals(deepinfraRecipeBody(mergeHybridHits(prose, undefined)).precomputed, undefined);
});

import { repairKindFor, applyRepair } from './deepinfra-recipe.ts';
const longText = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(' ');
const goodFaq = '<h3>Q?</h3><p>' + longText(30) + '</p>';

Deno.test('unreadable output goes to a full repair batch, never live DeepSeek', () => {
  assertEquals(repairKindFor(deepinfraRecipeBody({ text: 'not JSON' })), 'full');
});

Deno.test('short conclusion or FAQ goes to a prose repair batch', () => {
  const base = { blogIntro: 'Intro', recipe: { title: 'x' } };
  assertEquals(repairKindFor(deepinfraRecipeBody({ text: JSON.stringify({ ...base, faq: goodFaq, conclusion: longText(59) }) })), 'prose');
  assertEquals(repairKindFor(deepinfraRecipeBody({ text: JSON.stringify({ ...base, faq: '<p>short</p>', conclusion: longText(60) }) })), 'prose');
  assertEquals(repairKindFor(deepinfraRecipeBody({ text: JSON.stringify({ ...base, faq: goodFaq, conclusion: longText(60) }) })), null);
});

Deno.test('prose repair fills only the short parts and keeps the rest', () => {
  const base = { text: JSON.stringify({ blogIntro: 'Keep me', recipe: { title: 'x' }, faq: goodFaq, conclusion: 'too short' }), promptTokens: 1, completionTokens: 2 };
  const repair = { text: JSON.stringify({ blogIntro: 'New', faq: '<p>other</p>', conclusion: longText(70) }), promptTokens: 3, completionTokens: 4 };
  const out = applyRepair(base, repair, 'prose');
  const j = JSON.parse(out.text!);
  assertEquals([j.blogIntro, j.faq, j.conclusion], ['Keep me', goodFaq, longText(70)]);
  assertEquals([out.promptTokens, out.completionTokens], [4, 6]);
  assertEquals(repairKindFor(deepinfraRecipeBody(out)), null);
});

Deno.test('failed repair still needs repair so the post fails instead of going live', () => {
  const out = applyRepair({ text: '' }, { error: 'boom' }, 'full');
  assertEquals(repairKindFor(deepinfraRecipeBody(out)), 'full');
});
