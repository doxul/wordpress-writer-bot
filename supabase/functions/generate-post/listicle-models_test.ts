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
