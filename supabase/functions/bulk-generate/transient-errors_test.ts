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

Deno.test("truncated network streams are temporary and respect the recovery limit", () => {
  for (const message of ["Batch topic page 1500: TypeError: unexpected end of file", "TypeError: unexpected EOF"]) {
    assertEquals(isTransientError(message), true);
    assertEquals(transientAction(message, 0), "retry");
    assertEquals(transientAction(message, 4), "retry");
    assertEquals(transientAction(message, 5), "fail");
  }
  assertEquals(isTransientError("SyntaxError: Unexpected end of JSON input"), false);
});

Deno.test("page reads recover from a truncated network stream", async () => {
  let attempts = 0;
  const result = await withTransientRetry(() => {
    attempts++;
    if (attempts < 3) throw new Error("TypeError: unexpected end of file");
    return ["saved paid output"];
  }, 3, 1);
  assertEquals(result, ["saved paid output"]);
  assertEquals(attempts, 3);
});

Deno.test("persistent stream interruptions stop after three page attempts", async () => {
  let attempts = 0;
  let message = "";
  try {
    await withTransientRetry(() => {
      attempts++;
      throw new Error("unexpected EOF");
    }, 3, 1);
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }
  assertEquals(attempts, 3);
  assertEquals(message, "unexpected EOF");
});
