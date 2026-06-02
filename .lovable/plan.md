## Three fixes — all in edge function code

### 1) Shahrukh Khan featured image not showing on WordPress

**Root cause:** the published HTML on the live page shows our `<img class="hotlinked-featured" src="https://images.indianexpress.com/...">` has been rewritten by a WordPress lazy-load plugin into:

```
<img data-lazyloaded="1"
     src="data:image/svg+xml;base64,...transparent SVG..."
     data-src="https://images.indianexpress.com/...shah-rukh-khan-riyadh.jpg?w=1600"
     class="hotlinked-featured" ...>
```

The image hot-links fine via curl (HTTP 200, no referer protection). The plugin replaces `src` with a transparent placeholder and never swaps it back. The fix is to make the featured image opt out of lazy loading.

**Fix:** in the three places we emit the `<img class="hotlinked-featured">` tag, add the standard skip-lazy attributes used by every major WP lazy plugin (a3 Lazy Load, WP Rocket, Smush, Optimole, Jetpack):
- `loading="eager"`
- `fetchpriority="high"`
- `decoding="async"`
- `data-skip-lazy="1"`
- add `skip-lazy no-lazyload` to the class list

Files: `supabase/functions/publish-post/index.ts` (line 170), `supabase/functions/bulk-generate/index.ts` (lines 381, 829, 1065). One-line change per site.

### 2) Tom Cruise net worth showing $348.75M instead of the widely-cited $600M

**Root cause:** `extractNetWorthFromTopic` in `generate-post/index.ts` (lines 4272–4399) asks the LLM to pick the **median** of every dollar figure found in the search snippets, then applies a sanity check that further pulls outliers toward the median. For Tom Cruise the snippets mix recent flagship figures ($600M from celebritynetworth.com, Forbes) with older / lower estimates from gossip sites, so the median collapses to ~$348M.

**Fix:** introduce a source-priority bias before the median step.

Inside `runRound` we already keep the citation URL per snippet. Use that to:
1. Tag each candidate dollar figure with the host it came from.
2. If 1+ figures come from a "trusted" host (`celebritynetworth.com`, `wikipedia.org`, `forbes.com`, `wealthypersons.com`, `idolnetworth.com`, `thethings.com`), restrict the median pool to those trusted figures only.
3. Fall back to the existing all-snippet median only when no trusted-host figure was found.

To make the LLM cooperate, change the extraction prompt to label each listed figure with its source host (e.g. `"$600 Million — celebritynetworth.com"`) and add a deterministic post-parse pass that:
- regex-extracts `"$X (Million|Billion|…) — <host>"` lines,
- groups by trusted vs non-trusted,
- prefers the trusted group's median (rounded to a clean figure),
- only falls back to the existing all-snippet sanity median when the trusted group is empty.

Keep `lastNetWorthCandidateCount`, the unknown-fallback path, and the suspicion-retry untouched. No DB or frontend changes.

### 3) Jackie Chan "At a Glance" birthplace says "Hong Kong" — should be "Victoria Peak, Hong Kong" (and in general: City, State/Region, Country)

**Root cause:** the bio cascade (Wikidata P19) often returns just the top-level place (e.g. `"Hong Kong"`), and the table renderer prints whatever it gets. The body paragraph, sourced from Wikipedia plaintext, correctly says "Victoria Peak, Hong Kong" — proving the richer string is available somewhere in the cascade, just not picked for the table.

**Fix:** in `generate-post/index.ts`, immediately after the bio cascade finishes and before the At-a-Glance table is built, run a **birthplace enrichment pass**:

1. If `birthPlace` is a single token (no comma) AND the article body or any cascade source (`wikipediaPlaintext`, `wikidataNarrowLocation`, `imdbBio`, `famousBirthdaysBio`) contains a phrase of the form `"born … in <City>, <Region/State>, <Country>"` or `"born … in <City>, <Country>"` whose tail matches the current single-token value, replace it with the longer match.
2. Apply the existing normalization aliases (`Victoria Peak, …` → `Victoria Peak, Hong Kong`, `British Hong Kong` → `Hong Kong`, etc.) that already live around lines 7707–7710.
3. Add a generic "city completion" step keyed off Wikidata claims we already fetch: if the cascade has both a P19 (city) and a P17 (country) for that city, build `"<City>, <Country>"`; if a known administrative region is in the same Wikidata response, use `"<City>, <Region>, <Country>"`.

Net effect: known-city birthplaces always print as `City, [Region,] Country`. Unknowns are unchanged.

## Out of scope

- No template, frontend, or DB migration changes.
- No changes to dedupe, scheduling, skip-topic logic, image search order, or the bio cascade order itself — only the post-cascade enrichment for birthplace and the post-extraction trusted-source bias for net worth.
- No retroactive update of the three already-published posts; the user can republish them to pick up the fixes.
