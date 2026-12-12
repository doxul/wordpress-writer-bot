import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { infolistChunkSizes, parseInfolistNames, splitInfolistNames, infolistChunkPrompt, mergeInfolistChunks } from "./infolist-chunks.ts";

Deno.test("10 items split into even groups of at most 3", () => assertEquals(infolistChunkSizes(10), [3, 3, 2, 2]));
Deno.test("20 items keep every item", () => assertEquals(infolistChunkSizes(20).reduce((a, b) => a + b, 0), 20));
Deno.test("names are cleaned, de-duplicated and capped", () => {
  assertEquals(parseInfolistNames('```json\n{"names":["1. Alpha","alpha","**Beta**",{"name":"Gamma"},""]}\n```', 2), ['Alpha', 'Beta']);
  assertEquals(parseInfolistNames('not json', 5), []);
});
Deno.test("groups preserve the original order", () => assertEquals(splitInfolistNames(['a', 'b', 'c', 'd']), [['a', 'b'], ['c', 'd']]));
Deno.test("group prompt keeps the article prompt and narrows only count and FAQs", () => {
  const main = 'Intro\n- Include exactly 10 items in the list\n- Each item should have 3-5 features\n- FAQs should have 5-7 questions\n- Tone';
  const p = infolistChunkPrompt(main, 10, ['A', 'B'], false);
  assertEquals(p.includes('exactly these 2 items, in this order, with these exact names: A; B'), true);
  assertEquals(p.includes('Include exactly 10 items'), false);
  assertEquals(p.includes('FAQs should have 5-7'), false);
  assertEquals(p.includes('- Each item should have 3-5 features'), true);
  assertEquals(infolistChunkPrompt(main, 10, ['A'], true).includes('- FAQs should have 5-7 questions'), true);
});
Deno.test("merge keeps order, drops repeats and takes FAQs once", () => {
  const m = mergeInfolistChunks([{ items: [{ name: 'A' }, { name: 'B' }], faqs: [] }, null, { items: [{ name: 'a' }, { name: 'C' }], faqs: [{ question: 'q', answer: 'x' }] }]);
  assertEquals(m.items.map((i: any) => i.name), ['A', 'B', 'C']);
  assertEquals(m.faqs.length, 1);
});
