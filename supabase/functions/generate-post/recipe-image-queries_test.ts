import { assert, assertEquals } from "jsr:@std/assert@1";
import { recipeImageQueries } from "./recipe-image-queries.ts";

Deno.test("cinnabon copycat falls back to cinnamon roll", () => {
  const q = recipeImageQueries("cinnabon copycat cinnamon roll recipe");
  assertEquals(q[0], "cinnabon copycat cinnamon roll");
  assert(q.includes("cinnamon roll"));
  assert(q.includes("rolls"));
});

Deno.test("filler words are dropped", () => {
  const q = recipeImageQueries("best easy homemade chili dip recipe");
  assert(q.includes("chili dip"));
});

Deno.test("m&ms topping never becomes the search", () => {
  const q = recipeImageQueries("peanut butter cookies with m&ms recipe");
  assert(q.includes("peanut butter cookies"));
  assert(!q.some(x => x === "ms" || x === "m ms" || x === "mss"));
  assert(q.includes("cookies"));
});
