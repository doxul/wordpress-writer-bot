import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { isTransientError, transientAction, withTransientRetry, MAX_TRANSIENT_RETRIES } from "./transient-errors.ts";

Deno.test("statement timeout is temporary", () => {
  assertEquals(isTransientError("Batch topic page 1500: canceling statement due to statement timeout"), true);
});

Deno.test("unusable content is a real failure", () => {
  assertEquals(isTransientError("Still unusable after DeepSeek repair batch"), false);
  assertEquals(transientAction("Still unusable after DeepSeek repair batch", 0), "fail");
});

Deno.test("timeouts retry, then fail visibly after the limit", () => {
  assertEquals(transientAction("statement timeout", 0), "retry");
  assertEquals(transientAction("statement timeout", MAX_TRANSIENT_RETRIES - 1), "retry");
  assertEquals(transientAction("statement timeout", MAX_TRANSIENT_RETRIES), "fail");
});

Deno.test("page reads retry a temporary timeout", async () => {
  let n = 0;
  const v = await withTransientRetry(() => { if (++n < 3) throw new Error("statement timeout"); return 7; }, 3, 1);
  assertEquals([v, n], [7, 3]);
});
