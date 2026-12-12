import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { resolveDeepinfraLiveModel, deepinfraLiveError, DEEPINFRA_LIVE_DEFAULT } from "./deepinfra-live.ts";
Deno.test("job's Llama 3.1 8B is used", () => assertEquals(resolveDeepinfraLiveModel(undefined, 'meta-llama/Meta-Llama-3.1-8B-Instruct'), DEEPINFRA_LIVE_DEFAULT));
Deno.test("allowlisted job model is kept", () => assertEquals(resolveDeepinfraLiveModel(undefined, 'mistralai/Mistral-Small-24B-Instruct-2501'), 'mistralai/Mistral-Small-24B-Instruct-2501'));
Deno.test("other-vendor override falls back to the job model", () => assertEquals(resolveDeepinfraLiveModel('ministral-3b-latest', 'meta-llama/Meta-Llama-3.1-70B-Instruct'), 'meta-llama/Meta-Llama-3.1-70B-Instruct'));
Deno.test("unknown or DeepSeek-direct IDs become Llama 3.1 8B", () => {
  assertEquals(resolveDeepinfraLiveModel('deepseek-v4-flash', 'mistral-large-2512'), DEEPINFRA_LIVE_DEFAULT);
  assertEquals(resolveDeepinfraLiveModel(null, 'llama-only'), DEEPINFRA_LIVE_DEFAULT);
});
Deno.test("out of balance is not retried", () => assertEquals(deepinfraLiveError(402, '').retry, false));
Deno.test("429 and 5xx are retried, 400 is not", () => {
  assertEquals(deepinfraLiveError(429, '').retry, true);
  assertEquals(deepinfraLiveError(503, 'x').retry, true);
  assertEquals(deepinfraLiveError(400, 'bad').retry, false);
});
