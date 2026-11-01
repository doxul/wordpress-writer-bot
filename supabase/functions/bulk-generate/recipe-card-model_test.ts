import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { resolveRecipeCardModel } from './recipe-card-model.ts';

const DEF = 'deepseek-ai/DeepSeek-V4-Flash-0731';

Deno.test('uses default when no override', () => {
  assertEquals(resolveRecipeCardModel(null, DEF), DEF);
  assertEquals(resolveRecipeCardModel('', DEF), DEF);
});

Deno.test('uses allowlisted Mistral override', () => {
  assertEquals(resolveRecipeCardModel('mistralai/Mistral-Small-24B-Instruct-2501', DEF), 'mistralai/Mistral-Small-24B-Instruct-2501');
});

Deno.test('ignores non-allowlisted override', () => {
  assertEquals(resolveRecipeCardModel('evil/model', DEF), DEF);
});
