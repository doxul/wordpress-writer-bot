import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { deepinfraRecipeBody, isRecoverableDeepinfraFailure } from './deepinfra-recipe.ts';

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

Deno.test('recover previous unreadable results but do not retry published posts or failed live retries', () => {
  assertEquals(isRecoverableDeepinfraFailure({ status: 'assembled', error: 'DeepInfra returned unreadable JSON' }), true);
  assertEquals(isRecoverableDeepinfraFailure({ status: 'assembled', error: null }), false);
  assertEquals(isRecoverableDeepinfraFailure({ status: 'assembled', error: 'DeepSeek fallback failed: timeout' }), false);
});