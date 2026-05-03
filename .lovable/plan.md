## Why `bryan-the-diamond-net-worth` has zero socials

Edge function logs for that exact run show:

```
Bio final data: { fullName:"Unknown", ... instagram:"Unknown", facebook:"Unknown", ... }
Bio source map: {}
Bio socials cascade: instagram=Unknown, facebook=Unknown, twitter=Unknown, youtube=Unknown, tiktok=Unknown
Google social: collected 0 candidate URLs
Firecrawl: FIRECRAWL_API_KEY not set, skipping
```

`Bio source map: {}` means **every** source in the cascade (Google KP → Bing → DDG → Wikipedia → Wikidata → Wikipedia infobox → Searlo) returned nothing for "bryan the diamond". That's expected for the first six (he has no Wikipedia page, no Knowledge Panel). The one that *should* have helped is Searlo — and it didn't, because Searlo itself is broken.

### The real bug: Searlo is returning empty results even for huge names

In the same log batch, the Tom Cruise run shows:
```
Searlo: items=0 for query="tom cruise"
```

Tom Cruise. Zero items. So the Searlo call is reaching the API (no 404 anymore — that part of the previous fix worked), but the response body has an empty `items` array. The cause is one of:

1. **Wrong response shape** — Searlo's actual response key may not be `items`. It could be `results`, `organic`, `data.results`, etc. Our extractor (`fetchSearloWeb` → `j.items`) returns 0 even when results exist.
2. **Wrong query parameter** — the endpoint may expect `query=` instead of `q=`, or require `engine=google`, or reject `limit=10`/`safe=off`.
3. **Plan/region restriction** — `gl=us` or missing required params silently returns empty results on the free tier.

Either way: Searlo never contributes anything, so anyone *not* on Wikipedia ends up with the all-Unknown bio + no socials block — exactly what you see on Bryan the Diamond.

A secondary contributor: Bryan the Diamond is a niche YouTube personality. The Google socials helper (`Searching Google for social profiles`) also returned 0 URLs because Google scraping without an API is unreliable and gets blocked. Searlo was supposed to be the safety net for exactly this case.

## Fix plan (one file: `supabase/functions/generate-post/index.ts`)

### 1. Diagnose Searlo's actual response shape
Add a one-time debug log in `fetchSearloWeb` that logs `Object.keys(j)` and the first 300 chars of the response when `items` is empty. This tells us in the next run whether the data is under `results`, `organic`, `data`, etc. Strip the diagnostic after we confirm.

### 2. Make the Searlo response parser shape-tolerant
Update `fetchSearloWeb` and the three extractors (`extractSearloKnowledge`, `extractSearloSnippets`, `extractSearloSocials`) to look for results in any of these locations:
- `j.items`
- `j.results`
- `j.organic`
- `j.data.results`
- `j.data.organic`
- `j.web.results`

Normalize to a single `items[]` shape `{ title, link, snippet }` before extraction. Each item field also has aliases — `link`/`url`/`href`, `snippet`/`description`/`text`.

### 3. Always run the dedicated socials query when handles are missing
Currently the dedicated `${name} instagram twitter facebook youtube tiktok` Searlo query only fires when **3+ socials** are missing. Lower the threshold to **1+ missing** so Bryan-the-Diamond-class profiles (where Wikipedia gave us nothing) actually get a socials probe. We're already capped at 3 Searlo calls per generation, so cost is bounded.

### 4. Add a Searlo fallback query for socials specifically
For each missing platform, run targeted `site:` queries via Searlo (single call, OR'd):
`bryan the diamond (site:instagram.com OR site:tiktok.com OR site:youtube.com OR site:x.com OR site:facebook.com)`
Then bucket the returned `link` URLs through the existing `normalizeSocialUrl` + reserved-handle filter. This is the highest-yield Searlo query for niche YouTubers/influencers who have no Wikipedia presence.

### 5. Last-resort: Perplexity socials prompt (only if Perplexity quota is restored)
Logs show `Perplexity: 401 insufficient_quota` on every run, so Perplexity is dead right now. Once you top it up, add a single Perplexity call asking specifically for the five social URLs as a strict JSON object — used only when Searlo also returns nothing. (No code change needed today; just note for later.)

## Validation after deploy

- Regenerate **bryan the diamond net worth** (with `skip_duplicate_check=true`). Expect at least his TikTok/Instagram to populate via `searlo-socials`.
- Regenerate **tom cruise net worth**. Watch the new debug log: confirm we now see `items > 0` (or identify the actual response key and patch).
- Confirm `Searlo: items=N` is non-zero for at least 5 consecutive generations on known figures.

## Out of scope

- No template, prompt, DB, UI, bulk, Listicle, Recipe, or Info List changes.
- Not republishing existing posts.
- No Perplexity changes (quota is exhausted; separate billing issue).
