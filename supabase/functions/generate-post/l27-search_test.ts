import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { l27FallbackQueries, l27KeepProduct } from "./l27-search.ts";

const ok = { imageUrl: "x.jpg", detailPageUrl: "https://www.amazon.com/dp/B000000001" };

Deno.test("fallback phrases loosen a thin keyword, exact keyword never repeated", () => {
  const q = l27FallbackQueries("gifts for nurses");
  assert(q.includes("nurses gifts"));
  assert(q.includes("gifts for nurse"));
  assert(!q.includes("gifts for nurses"));
});

Deno.test("recipient-only and theme-only fallbacks for led keywords", () => {
  const q = l27FallbackQueries("anniversary gifts for her");
  assert(q.includes("anniversary gifts for women"));
  assert(q.includes("anniversary gifts for wife"));
  assert(q.includes("gifts for her"));
  assert(q.includes("anniversary gifts"));
});

Deno.test("age keywords drop or bucket the age first", () => {
  const q = l27FallbackQueries("gifts for 70 year old woman");
  assertEquals(q[0], "gifts for elderly woman");
  assert(q.includes("gifts for woman"));
});

Deno.test("keep: similar products allowed, unusable ones rejected", () => {
  assert(l27KeepProduct({ ...ok, title: "Nurse Coffee Mug 11oz" }, null, null));
  assert(l27KeepProduct({ ...ok, title: "Nurse Coffee Mug 15oz Funny" }, null, null));
  assert(!l27KeepProduct({ ...ok, title: "Amazon.com Gift Card in a Box" }, null, null));
  assert(!l27KeepProduct({ ...ok, title: "Apple Watch (Renewed)" }, null, null));
  assert(!l27KeepProduct({ title: "Mug", imageUrl: "", detailPageUrl: ok.detailPageUrl }, null, null));
  assert(!l27KeepProduct({ ...ok, title: "Mug", detailPageUrl: "https://amazon.com/s?k=x" }, null, null));
});
