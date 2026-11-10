import { assertEquals } from 'jsr:@std/assert';
import { LISTICLE_LLAMA, LISTICLE_MISTRAL, modelForListicleStep, needsListicleRepair } from './listicle-models.ts';

Deno.test('product picking and pros/cons use Mistral Small 24B', () => {
  assertEquals(modelForListicleStep('amazon-query'), LISTICLE_MISTRAL);
  assertEquals(modelForListicleStep('top3-extras'), LISTICLE_MISTRAL);
});

Deno.test('intro and product descriptions use Llama 3.1 8B', () => {
  assertEquals(modelForListicleStep('intro'), LISTICLE_LLAMA);
  assertEquals(modelForListicleStep('product'), LISTICLE_LLAMA);
});

Deno.test('short or looping Llama output is repaired; Mistral output never is', () => {
  assertEquals(needsListicleRepair(LISTICLE_LLAMA, 'ok'), true);
  const loop = 'This blender is great for smoothies. '.repeat(6);
  assertEquals(needsListicleRepair(LISTICLE_LLAMA, loop), true);
  assertEquals(needsListicleRepair(LISTICLE_LLAMA, 'A sturdy blender with a quiet motor and easy cleanup for daily use.'), false);
  assertEquals(needsListicleRepair(LISTICLE_MISTRAL, ''), false);
});

import { resolveListicleModel, listicleRepairModel, isListicleLlamaOnly, LISTICLE_LLAMA as L2, LISTICLE_MISTRAL as M2 } from './listicle-models.ts';
Deno.test('llama-only forces Llama on every step and repair', () => {
  if (!isListicleLlamaOnly('llama-only')) throw new Error('flag');
  if (isListicleLlamaOnly('meta-llama/Meta-Llama-3.1-8B-Instruct')) throw new Error('flag2');
  for (const s of ['amazon-query', 'top3-extras', 'intro', 'product', 'other']) {
    if (resolveListicleModel(s, M2, true) !== L2) throw new Error(s);
  }
  if (listicleRepairModel(true) !== L2) throw new Error('repair');
  if (listicleRepairModel(false) !== M2) throw new Error('repair default');
  if (resolveListicleModel('amazon-query', undefined, false) !== M2) throw new Error('default');
});

import { isListicleMistralOnly as _mo, resolveListicleModel as _rm, LISTICLE_MISTRAL as _M } from './listicle-models.ts';
Deno.test('mistral-only writes every step with Mistral Small 24B', () => {
  if (!_mo('mistral-only') || _mo('llama-only')) throw new Error('flag');
  for (const step of ['intro', 'product', 'top3-extras', 'amazon-query']) if (_rm(step, undefined, false, true) !== _M) throw new Error(step);
});

import { LISTICLE_QWEN, isListicleLlamaQwen } from './listicle-models.ts';
Deno.test('llama-qwen: Llama prose, Qwen for Amazon parsing, pros/cons, names, repairs', () => {
  if (!isListicleLlamaQwen('llama-qwen') || isListicleLlamaQwen('llama-only')) throw new Error('flag');
  const L = 'meta-llama/Meta-Llama-3.1-8B-Instruct';
  const want: Record<string, string> = { intro: L, product: L, other: L, 'amazon-query': LISTICLE_QWEN, 'top3-extras': LISTICLE_QWEN, 'top3-title': LISTICLE_QWEN };
  for (const [k, v] of Object.entries(want)) if (resolveListicleModel(k, undefined, false, false, true) !== v) throw new Error(k);
  if (listicleRepairModel(false, true) !== LISTICLE_QWEN) throw new Error('repair');
});
