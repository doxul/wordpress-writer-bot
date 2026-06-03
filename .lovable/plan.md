## Why bulk generation is slow right now

Edge function logs show the real story isn't "slow generation" — it's **OOM crashes + aggressive retries**:

```
Memory limit exceeded
WORKER_RESOURCE_LIMIT (HTTP 546)
Attempt 3 failed for topic "josh bidwell net worth"
All 3 attempts failed
```

Every time `generate-post` runs out of memory, `bulk-generate` retries the full pipeline (research + bio + image search + Mistral calls) up to 3×. A topic that should take ~60–90s burns 4–6 minutes before being marked failed, then the next topic starts and often hits the same wall.

Three things compound the memory peak:
1. Large scraped HTML blobs (Wikipedia pages up to 65 KB, multiple per topic) are held in memory across the whole pipeline instead of being released after extraction.
2. Image search now runs Pass A (4 queries) × 3 engines in parallel = up to 12 simultaneous HTML pages buffered.
3. Bio cascade, socials probe, and research scraping all fire concurrently, each holding their own scraped HTML.

Plus, Searlo gets self-DDOSed (`429 retry in 2500–7500ms`, `all 3 attempts failed`) because too many calls fire at once.

## Goal

Make bulk generation finish topics reliably in ~60–90s without OOM, and stop wasting 4–6 minutes per failed topic on pointless retries.

## Fix plan (no template/layout/prompt changes)

### 1. `supabase/functions/generate-post/index.ts` — cut memory peak

**a. Free scraped HTML immediately after extraction.**
In `gatherArticleResearch` (~line 4305) and the bio scrapers, after `text.length` extraction is done, null out / reassign the large strings before the next `await` so V8 can GC them. Today the function keeps every page's full HTML alive until the research block is assembled.

**b. Cap scrape size at 10 KB per page.**
In the research scraper (`Research: scraped 65256ch …`), slice the response body to `text.slice(0, 10_000)` before passing to the extractor. The extractor only needs the lead/infobox; the full Wikipedia page is wasted memory.

**c. Throttle image-search concurrency.**
In `searchFeaturedImage` (~line 1576), change `runPass` from "3 engines in parallel per query" to "2 engines in parallel" (Google + Bing; DDG only as fallback when both miss). Keeps current quality (Bing is the dominant successful engine in the logs) and roughly halves peak HTML buffered.

**d. Stop holding Pass A results while Pass B runs.**
Pass A populates `alternates`. When Pass B runs, drop everything from Pass A except the first chosen URL string. Currently both passes' raw HTML buffers stay alive together.

### 2. `supabase/functions/generate-post/index.ts` — Searlo global throttle

Add a tiny module-level in-flight semaphore around `fetchSearloWeb` (~line 5991): **max 2 concurrent Searlo calls**, queue the rest. Today bio, socials, family, height, DOB, and research can fire 6+ calls simultaneously, which is what triggers the `429 retry in 2500–7500ms` storms (each retry is a fresh HTTP buffer held in memory while waiting).

No behavior change for callers — they still `await` the same Promise. Just adds a queue.

### 3. `supabase/functions/bulk-generate/index.ts` — don't retry OOM

In `processSingleTopic` (~line 582, retry loop around line 670–679):

- Detect `WORKER_RESOURCE_LIMIT` / `546` / `not having enough compute resources` in `attemptError.message`.
- When detected, **do not retry** — mark the topic failed immediately and move on.
- Rationale: retrying an OOM with the same payload OOMs again. The logs prove it: 3 identical "Attempt 3 failed … WORKER_RESOURCE_LIMIT" entries per topic. Skipping these saves ~4 minutes per failed topic and lets the queue keep moving.

Keep the existing 3× retry behavior for transient errors (network, 5xx, rate-limit) — only short-circuit OOM.

Also: bump `BUILD_TAG` to `v2026-06-03-oom-guard-and-mem-trim` so we can confirm the new build is live in logs.

## Out of scope

- No prompt, template, layout, or design changes.
- No change to the bio cascade order (Wikipedia → IMDb → FamousBirthdays → Bing/DDG/Yahoo → Searlo stays).
- No change to image hot-linking or weserv proxy.
- No change to the Gutenberg-block article assembly added in the previous turn.

## Verification

1. Trigger bulk generation on 5 net-worth topics that previously OOM'd (e.g. "josh bidwell net worth", "devante parker net worth", "coral mujaes net worth").
2. In edge logs confirm:
   - `BUILD_TAG=v2026-06-03-oom-guard-and-mem-trim`
   - No `Memory limit exceeded` entries.
   - Searlo log lines never show more than 2 in-flight at the same timestamp.
   - If any topic does fail with `WORKER_RESOURCE_LIMIT`, you see exactly one `Attempt 1 failed … OOM detected, not retrying` line — not three.
3. Average per-topic wall time should drop from ~3–6 min back to ~60–90 s.
