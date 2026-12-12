import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { deepinfraRoute } from "./deepinfra-route.ts";
Deno.test("recipe stays on the batch path", () => assertEquals(deepinfraRoute('deepinfra', 'recipe', false), 'batch'));
Deno.test("Listicle 2027 Economy stays on the batch path", () => assertEquals(deepinfraRoute('deepinfra', 'listicle_2027', true), 'batch'));
Deno.test("Info List writes live", () => assertEquals(deepinfraRoute('deepinfra', 'infolist', false), 'live'));
Deno.test("article, joke and classic listicle write live", () => {
  for (const t of ['article', 'joke', 'listicle', 'listicle_top3', 'listicle_2027']) assertEquals(deepinfraRoute('deepinfra', t, false), 'live');
});
Deno.test("unknown template never enters the recipe batch", () => assertEquals(deepinfraRoute('deepinfra', undefined, false), 'live'));
Deno.test("other providers are untouched", () => assertEquals(deepinfraRoute('mistral', 'infolist', false), 'none'));
