import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { extractInternalLinks, reinsertLinks, missingLinks } from "./internal-links.ts";

const OLD = `<p>See <a href="https://www.browensgifts.com/gifts-for-dad/">gifts for dad</a> and
<a href="/gifts-for-mom/">Mom gifts</a>, <a href="https://amazon.com/x">Amazon</a>,
<a href="https://browensgifts.com/gifts-for-dad">dup</a>, <a href="https://browensgifts.com/self-post/">self</a>,
<a href="https://browensgifts.com/wp-content/uploads/a.jpg">img</a></p>`;

Deno.test("keeps only same-site links, deduped, excluding self and files", () => {
  const l = extractInternalLinks(OLD, "browensgifts.com", "https://browensgifts.com/self-post/");
  assertEquals(l.map((x) => x.href), ["https://www.browensgifts.com/gifts-for-dad/", "https://browensgifts.com/gifts-for-mom/"]);
  assertEquals(l[0].anchor, "gifts for dad");
});

Deno.test("links matching words inline and lists the rest", () => {
  const links = [{ href: "https://b.com/gifts-for-dad/", anchor: "gifts for dad" }, { href: "https://b.com/x/", anchor: "rare words" }];
  const r = reinsertLinks(`<h2>gifts for dad</h2><p>Great gifts for dad here.</p>`, links);
  assertEquals(r.inline, 1);
  assertEquals(r.listed, 1);
  assertEquals(r.html.includes(`<h2>gifts for dad</h2>`), true);
  assertEquals(r.html.includes(`Great <a href="https://b.com/gifts-for-dad/">gifts for dad</a> here.`), true);
  assertEquals(missingLinks(r.html, links).length, 0);
});

Deno.test("never links inside an existing link", () => {
  const links = [{ href: "https://b.com/y/", anchor: "Buy on Amazon" }];
  const r = reinsertLinks(`<p><a href="https://amazon.com">Buy on Amazon</a></p>`, links);
  assertEquals(r.inline, 0);
  assertEquals(r.listed, 1);
});
