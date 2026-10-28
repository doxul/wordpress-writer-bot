import { assertEquals } from "jsr:@std/assert@1";
import { spreadParagraphs, stepLinesHtml } from "./recipe-spacing.ts";

const sents = (n: number) => Array.from({ length: n }, (_, i) => `Sentence ${i + 1}.`).join(' ');

Deno.test("long intro becomes 6 paragraphs", () => {
  assertEquals(spreadParagraphs(sents(24), 5, 6).length, 6);
});
Deno.test("10-sentence intro becomes 5 paragraphs", () => {
  assertEquals(spreadParagraphs(sents(10), 5, 6).length, 5);
});
Deno.test("conclusion becomes 3-4 paragraphs", () => {
  assertEquals(spreadParagraphs(sents(12), 3, 4).length, 4);
  assertEquals(spreadParagraphs(sents(6), 3, 4).length, 3);
});
Deno.test("direction step puts each sentence on its own line", () => {
  assertEquals(stepLinesHtml("Preheat oven. Mix well."), "Preheat oven.<br>Mix well.");
});

import { flattenSteps as _fs } from './recipe-spacing.ts';
Deno.test('flattenSteps: each sentence becomes its own numbered step', () => {
  const r = _fs([{ text: 'Preheat oven to 350°F. Grease a pan. Mix 1.5 cups flour with sugar.' }, { text: 'Bake for 20 mins. until golden. Let it cool completely.' }]);
  if (r.length !== 5) throw new Error(JSON.stringify(r));
  if (r.map(s => s.step).join() !== '1,2,3,4,5') throw new Error('numbering');
  if (r[2].text !== 'Mix 1.5 cups flour with sugar.') throw new Error(r[2].text);
  if (r[3].text !== 'Bake for 20 mins. until golden.') throw new Error(r[3].text);
});
