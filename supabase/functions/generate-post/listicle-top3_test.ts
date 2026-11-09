import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { pickTop3ByPrice, parseExtras, buildTop3Section } from "./listicle-top3.ts";

Deno.test("top 3 are the most expensive, Best Overall (priciest) in the middle", () => {
  const prices = ["$10.00", "$55.99", "$20", "$1,200.50", "$80", "$5"];
  // order = [Editor's Pick (2nd), Best Overall (1st), Also Good (3rd)]
  assertEquals(pickTop3ByPrice(prices), [4, 3, 1]);
});

Deno.test("products without prices rank after priced ones", () => {
  assertEquals(pickTop3ByPrice(["Price not available", "$30", "$40", undefined]), [1, 2, 0]);
});

Deno.test("no prices at all falls back to first 3 in list order", () => {
  // list #1 becomes Best Overall (middle), #2 Editor's Pick, #3 Also Good
  assertEquals(pickTop3ByPrice([undefined, undefined, undefined, undefined]), [1, 0, 2]);
});

Deno.test("badges: Editor's Pick, Best Overall, Also Good", () => {
  const p = { title: "A", imageUrl: "", url: "u" };
  const html = buildTop3Section("drills", [p, p, p]);
  const a = html.indexOf("Editor's Pick"), b = html.indexOf("Best Overall"), c = html.indexOf("Also Good");
  assertEquals(a > 0 && a < b && b < c, true);
});

Deno.test("unreadable extras leave products without pros/cons", () => {
  assertEquals(parseExtras("garbage", 2), [undefined, undefined]);
  const r = parseExtras('[{"pros":["a","b"],"cons":["c","d","e"],"long":"x"}]', 2);
  assertEquals(r[0]?.cons, ["c", "d"]);
  assertEquals(r[1], undefined);
});
