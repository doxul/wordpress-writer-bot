import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { resolveRecipeCardModel, resolveDeepinfraWriterModel, resolveDeepinfraRepairModel, usesHybridRecipe } from './recipe-card-model.ts';

const DEF = 'mistralai/Mistral-Small-24B-Instruct-2501';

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

Deno.test('default recipe cards use Mistral Small 24B without a job override', () => {
  assertEquals(resolveRecipeCardModel(null), 'mistralai/Mistral-Small-24B-Instruct-2501');
});

Deno.test('chosen allowlisted writers are kept', () => {
  for (const m of ['meta-llama/Meta-Llama-3.1-70B-Instruct', 'deepseek-ai/DeepSeek-V4-Flash-0731']) {
    assertEquals(resolveDeepinfraWriterModel(m), m);
    assertEquals(usesHybridRecipe(m), false);
  }
});

Deno.test('Llama 8B on non-recipe templates writes combined output', () => {
  assertEquals(usesHybridRecipe('meta-llama/Meta-Llama-3.1-8B-Instruct', 'article'), false);
});

Deno.test('unknown and legacy DeepSeek selections fall back to Mistral', () => {
  for (const model of [null, '', 'deepseek-ai/DeepSeek-V4-Flash', 'evil/model']) {
    assertEquals(resolveDeepinfraWriterModel(model), 'mistralai/Mistral-Small-24B-Instruct-2501');
  }
});

Deno.test('Llama keeps hybrid split while Mistral default writes combined output', () => {
  const llama = resolveDeepinfraWriterModel('meta-llama/Meta-Llama-3.1-8B-Instruct');
  assertEquals(llama, 'meta-llama/Meta-Llama-3.1-8B-Instruct');
  assertEquals(usesHybridRecipe(llama), true);
  assertEquals(usesHybridRecipe(DEF), false);
});

Deno.test('all DeepInfra repair kinds use Mistral Small 24B', () => {
  assertEquals(resolveDeepinfraRepairModel(), 'mistralai/Mistral-Small-24B-Instruct-2501');
});
