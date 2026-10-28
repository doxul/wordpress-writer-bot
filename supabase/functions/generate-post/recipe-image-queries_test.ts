import { assert, assertEquals } from "jsr:@std/assert@1";
import { recipeImageQueries } from "./recipe-image-queries.ts";

Deno.test("cinnabon copycat falls back to cinnamon roll", () => {
  const q = recipeImageQueries("cinnabon copycat cinnamon roll recipe");
  assertEquals(q[0], "cinnabon copycat cinnamon roll");
  assert(q.includes("cinnamon roll"));
});

Deno.test("filler words are dropped", () => {
  const q = recipeImageQueries("best easy homemade chili dip recipe");
  assert(q.includes("chili dip"));
});

Deno.test("m&ms topping never becomes the search", () => {
  const q = recipeImageQueries("peanut butter cookies with m&ms recipe");
  assert(q.includes("peanut butter cookies"));
  assert(!q.some(x => x === "ms" || x === "m ms" || x === "mss"));
});

Deno.test("flavour word is never dropped to a bare dish word", () => {
  const q = recipeImageQueries("duncan hines cherry pie recipe");
  assert(q.includes("cherry pie"));
  assert(!q.includes("pies"));
});
