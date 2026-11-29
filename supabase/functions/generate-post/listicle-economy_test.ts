import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { ECONOMY_CHUNK, economyModel, economyTokenLimit, economyPrompts, economyRows } from './listicle-economy.ts';

Deno.test('Option C keeps prose on 8B', () => {
  assertEquals(economyModel('l27-prose'), 'meta-llama/Meta-Llama-3.1-8B-Instruct');
});
Deno.test('Option C puts grouped titles and extras on 1B', () => {
  assertEquals(economyModel('l27-structured'), 'meta-llama/Llama-3.2-1B-Instruct');
});
Deno.test('Repairs retain 8B quality and other templates are not rerouted', () => {
  assertEquals(economyModel('l27-repair'), 'meta-llama/Meta-Llama-3.1-8B-Instruct');
  assertEquals(economyModel('product'), undefined);
});
Deno.test('Step 1 uses six product chunks and bounded generation', () => {
  assertEquals(ECONOMY_CHUNK, 6);
  assertEquals(economyTokenLimit('l27-prose'), 1800);
  assertEquals(economyTokenLimit('l27-structured'), 1600);
});
Deno.test('Shared description instructions and product facts remain in grouped prompts', () => {
  const prompts = economyPrompts('Gifts for Dad', 'Write four sentences about {product_title} for {topic}.', [{ id: 7, title: 'Coffee Mug', facts: 'Ceramic, 12 ounces' }]);
  assertEquals(prompts.prose.includes('Write four sentences about the corresponding Amazon item for Gifts for Dad.'), true);
  assertEquals(prompts.prose.includes('Ceramic, 12 ounces'), true);
  assertEquals(prompts.structured.includes('Ceramic, 12 ounces'), true);
});
Deno.test('Out of order structured results stay bound to original product IDs', () => {
  const result = economyRows('{"items":[{"id":5,"title":"Ceramic Coffee Mug"},{"id":2,"title":"Wool Throw Blanket"}]}', [2, 5]);
  assertEquals(result.get(2)?.title, 'Wool Throw Blanket');
  assertEquals(result.get(5)?.title, 'Ceramic Coffee Mug');
});
Deno.test('Duplicate IDs, missing rows, unknown IDs and malformed JSON cannot pass', () => {
  const result = economyRows('{"items":[{"id":2,"title":"A"},{"id":2,"title":"B"},{"id":99,"title":"C"}]}', [2, 5]);
  assertEquals(result.size, 0);
  assertEquals(economyRows('bad json', [2]).size, 0);
});