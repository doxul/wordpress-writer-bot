import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { DI_VISION_CHAIN, parseVisionJson, visionModelLabel } from './vision-chain.ts';

Deno.test('gemma 12b is first, 4b second', () => {
  assertEquals([...DI_VISION_CHAIN], ['google/gemma-3-12b-it', 'google/gemma-3-4b-it']);
});
Deno.test('parses plain json', () => {
  assertEquals(parseVisionJson('{"ok":true,"person":"pie"}')?.ok, true);
});
Deno.test('parses fenced json with prose', () => {
  assertEquals(parseVisionJson('Sure!\n```json\n{"ok": false, "reason": "not food"}\n```')?.reason, 'not food');
});
Deno.test('unreadable answer is null, never a pass', () => {
  assertEquals(parseVisionJson('Looks tasty!'), null);
  assertEquals(parseVisionJson('{"ok":"yes"}'), null);
  assertEquals(parseVisionJson(''), null);
});
Deno.test('labels', () => {
  assertEquals(visionModelLabel('google/gemma-3-4b-it'), 'gemma-4b');
  assertEquals(visionModelLabel('google/gemini-3.1-flash-lite'), 'lovable');
});
