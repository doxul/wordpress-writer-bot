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
