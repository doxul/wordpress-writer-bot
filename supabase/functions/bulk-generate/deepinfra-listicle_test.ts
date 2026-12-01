import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { isL27BatchJob, l27Line, l27MergeRepairs, l27Texts, l27Usage } from "./deepinfra-listicle.ts";
import { l27BatchPrompt, l27RepairLabel, ECONOMY_PROSE, ECONOMY_STRUCTURED } from "../generate-post/listicle-economy.ts";

Deno.test("only DeepInfra economy Listicle 2027 jobs use batch", () => {
  assertEquals(isL27BatchJob('deepinfra', 'listicle_2027', 'llama-only'), true);
  assertEquals(isL27BatchJob('deepinfra', 'listicle_2027', 'deepseek-only'), false);
  assertEquals(isL27BatchJob('deepinfra', 'listicle_top3', 'llama-only'), false);
  assertEquals(isL27BatchJob('mistral', 'listicle_2027', 'llama-only'), false);
});

Deno.test("batch lines keep live model routing and ids", () => {
  const prose = JSON.parse(l27Line('r1', l27BatchPrompt('l27-prose-0', 'P')));
  const st = JSON.parse(l27Line('r1', l27BatchPrompt('l27-structured-2', 'S')));
  const rep = JSON.parse(l27Line('r1', l27BatchPrompt(l27RepairLabel(0, 4, 's'), 'R')));
  assertEquals(prose.custom_id, 'r1::l27-prose-0');
  assertEquals([prose.body.model, prose.body.max_tokens, prose.body.temperature], [ECONOMY_PROSE, 1800, 0.7]);
  assertEquals([st.body.model, st.body.temperature, st.body.presence_penalty], [ECONOMY_STRUCTURED, 0.3, undefined]);
  assertEquals([rep.body.model, rep.body.temperature], [ECONOMY_PROSE, 0.3]);
  assertEquals(prose.url, '/v1/chat/completions');
});

Deno.test("texts and usage ignore the repair marker; repairs merge by label", () => {
  const res = { intro: { text: 'Hi', promptTokens: 10, completionTokens: 5 }, 'l27-prose-0': { text: '' } };
  const { merged, missing } = l27MergeRepairs(res, { 'r1::l27-repair-0-1-d': { text: 'fixed', promptTokens: 3, completionTokens: 2 } }, 'r1', ['l27-repair-0-1-d', 'l27-repair-0-2-s']);
  assertEquals(missing, 1);
  assertEquals(l27Texts(merged), { intro: 'Hi', 'l27-repair-0-1-d': 'fixed' });
  assertEquals(l27Usage(merged), { prompt: 13, completion: 7, calls: 3 });
});

import { uniqueLines } from "./deepinfra-listicle.ts";
Deno.test("duplicate custom ids are removed before submission", () => {
  const a = l27Line('r1', l27BatchPrompt('l27-repair-0-3-d', 'x'));
  const b = l27Line('r1', l27BatchPrompt('l27-repair-0-4-d', 'y'));
  assertEquals(uniqueLines([a, b, a]).length, 2);
});

Deno.test('llama-turbo Listicle 2027 jobs use the batch path', () => {
  assertEquals(isL27BatchJob('deepinfra', 'listicle_2027', 'llama-turbo'), true);
  assertEquals(isL27BatchJob('deepinfra', 'listicle_top3', 'llama-turbo'), false);
});
