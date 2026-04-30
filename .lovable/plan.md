## Diagnosis

**The URL you opened (`/ron-paul-net-worth-2/`) is an old post**, published before the Google KP → Bing → DDG → Wikipedia cascade was deployed. The cascade IS working — the post regenerated today at 17:46 UTC (WP id 119512) has correct values: `Ron Paul / August 20, 1935 / Pittsburgh / United States / …`. It's at a different WP slug (likely `-3`) because `-2` was already taken.

**The socials row is missing on every new post** because all three social sources are dead:

1. **Perplexity Step B** — returns `401 insufficient_quota` on every call, so the JSON arrives empty.
2. **Firecrawl** — intentionally skipped (no key, by design).
3. **Google social search** — getting `HTTP 429` or returning `0 candidate URLs` (Google HTML no longer surfaces clean profile links to the current regex).

The bio cascade I added last round was scoped to *facts only* — socials were explicitly out of scope, so nothing fills them when Google fails.

## Goal

Extend the same free-source cascade to socials so the Profiles row populates without paid APIs.

Priority order (free, no new keys):

1. **Wikidata** structured properties (most reliable — exact handles)
2. **DuckDuckGo Instant Answer** infobox
3. **Bing entity card** external links
4. **Google** scrape (existing, kept as last resort)

## Scope

Single file: `supabase/functions/generate-post/index.ts`. No DB / template / prompt / UI / bulk-generate / Listicle / Recipe / Info List changes. No new secrets.

## What changes

### 1. Extend `fetchWikipedia` (Wikidata) to read social properties

The current `fetchWikipedia` already pulls the entity JSON. Add these property reads to the same call (no extra HTTP):

- `P2003` → Instagram username  → `https://www.instagram.com/<value>/`
- `P2002` → Twitter/X username   → `https://x.com/<value>`
- `P2013` → Facebook username/id → `https://www.facebook.com/<value>`
- `P2397` → YouTube channel id   → `https://www.youtube.com/channel/<value>`
- `P7085` → TikTok username      → `https://www.tiktok.com/@<value>`

Return them on the same shape as the bio fields (`instagram`, `facebook`, `twitter`, `youtube`, `tiktok`). Ron Paul's Q-id (Q170581 from logs of similar runs) has these populated for many public figures.

### 2. Extend `fetchDuckDuckGo` to harvest social links from Instant Answer

The DDG JSON `RelatedTopics[]` and `AbstractSource` URLs sometimes include `instagram.com/…` / `x.com/…` etc. Walk every URL field in the response and bucket-map by domain into the five social fields. Same shape.

### 3. Extend `fetchBingKnowledge` to read entity-card external links

Bing's `b_entityTP` block contains a `<ul class="b_vList">` of "official site / Twitter / Instagram" anchors. Extract `<a href="…">` inside that block and bucket-map by domain.

### 4. Wire socials into the merge

In the existing `runBioCascade` merge step (around lines 2380–2392), extend the field list:

```text
const socialFields = ['instagram', 'facebook', 'twitter', 'youtube', 'tiktok']
for k in socialFields:
  v = wikidata[k] || ddg[k] || bing[k]
  if v: bioData[k] = v; mergeSources[k] = ...
```

Run before the existing Google fallback, so Google only fires if all three free sources are empty for that platform.

### 5. URL normalization

All three new sources hand back full URLs (or we build them). The existing `normalizeSocialUrl` + reserved-handle guard stays as the final filter.

## Logging

Add one summary line:
`Bio socials cascade: instagram=wikidata, twitter=ddg, facebook=bing, youtube=Unknown, tiktok=Unknown`

So we can see, per generation, which free source covered which platform.

## Validation

- Regenerate Ron Paul → expect at least Instagram + X + Facebook + YouTube populated from Wikidata.
- Regenerate a less-famous topic with no Wikidata page → expect Unknowns (acceptable, no false guesses).
- Inspect logs for the new `Bio socials cascade:` line.

## Out of scope

- No re-publish of historical posts (`/ron-paul-net-worth-2/` stays as is — it predates the fix).
- No changes to Perplexity quota handling. It stays as the dead fallback it currently is.
- No new API keys, no Firecrawl, no UI/template/prompt/DB changes.
