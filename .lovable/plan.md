## Diagnosis — joke harvester is broken end-to-end

Looking at the last bulk run logs for the `joke` template, **every single topic** failed the harvester:

```
Reddit harvest: 0 candidates for "halloween jokes"
Searlo: 0 unique URLs to scrape for "halloween jokes"
Searlo harvest: 0 candidates for "halloween jokes"
Harvester returned 0 jokes, falling back to AI generation loop
```

Same result for `kid jokes`, `christmas jokes`, `funny jokes for kids`, `knock knock jokes for kids`, `halloween jokes`, `bad dad jokes`. The pipeline never produced a single sourced joke.

The fallback AI loop saved most of them (52–54 jokes), but for `bad dad jokes` and `knock knock jokes for kids` even the fallback returned 0 jokes → those topics ended up as hard failures in the bulk job.

### Root causes (confirmed by reading the code)

**1. Searlo response parsing is wrong in the new harvester.**
`fetchSearloJokes` (line 1330) checks only `j.organic || j.results || j.data || j.items`. But everywhere else in the file Searlo responses are parsed by `pickSearloItems` (line 2972), which has to look in 9 different shapes (`organic_results`, `data.items`, `data.results`, `data.organic`, `web.results`, `web.items`, `search.results`, …). The Searlo API in this account clearly returns one of those nested shapes — that's why every other Searlo call in the project works while the harvester gets 0 URLs every time.

**2. Searlo rate limiting is bypassed.**
The harvester fires 5 queries in parallel with no inter-call gap and no global cap. The rest of the project funnels every Searlo call through `fetchSearloWeb`, which enforces a 600ms gap and a per-request budget, with retries on 429. The harvester likely also gets 429s on bursty bulk runs, but we'd never know because errors are silent.

**3. Reddit is being blocked silently.**
`timedFetchJSON` returns `null` on any non-2xx and on any thrown error, with no log. Reddit's `www.reddit.com/*.json` endpoints heavily 403/429 cloud IPs from Deno edge runtimes when called without OAuth — that's the most likely reason every topic logs `Reddit harvest: 0 candidates`. We have no diagnostic to confirm it because status codes are swallowed.

**4. No visibility.**
Neither helper logs HTTP status, response keys, or thrown errors. Future debugging is blind.

## Fix plan (locked layout & prompt remain untouched)

### `supabase/functions/generate-post/index.ts`

**A. Replace the Searlo path in the harvester with the project's working Searlo plumbing.**
- Reuse `pickSearloItems` to parse responses (handles all 9 shapes).
- Route every harvester query through the same rate-limited Searlo fetcher pattern (600ms gap, 429-aware retries, per-call cap).
- Run the 5 queries in a small concurrency window (2 at a time) instead of full parallel, to respect the gap.
- Log items count + top-level keys when result count is 0, exactly like the working code does.

**B. Make Reddit actually work, and log when it doesn't.**
- Switch from `www.reddit.com` to `old.reddit.com` (much friendlier to non-OAuth scraping; same JSON shape).
- Send a more realistic `User-Agent` (browser-style) and `Accept-Language: en-US`.
- In `timedFetchJSON`, surface non-2xx with a one-line log: `Reddit: status=403 url=…` so we can see if it's still blocked.
- Treat 403/429 as soft-fail per URL but still try the others.
- Optional cushion: also hit `r/Jokes/hot.json` and `r/dadjokes/hot.json` (no `restrict_sr` query) which return content for any topic and let the AI dedupe step keep only on-topic ones.

**C. Add diagnostic logs to the harvester:**
- Reddit: per-URL `status` + `children count`.
- Searlo: per-query `items count` (already done in `fetchSearloWeb` — we'll inherit it once we reuse it).
- Final harvester line: `Harvest summary: reddit=X, searlo=Y, after-dedupe=Z, after-AI=N`.

**D. Tighten the AI fallback so a topic never returns 0 jokes.**
Currently when the harvester returns 0 AND the AI fallback also returns 0, the whole topic 500s and the bulk job marks it failed (that's what happened to `bad dad jokes`). Add one last-ditch retry of the AI loop with a simpler prompt before returning 500. Goal: a joke topic should never hard-fail.

### `supabase/functions/bulk-generate/index.ts`
No changes — it just calls `generate-post`.

### Database / template / UI / styling
**No changes.** The Delius font, cycling blue/red/orange borders, dadjokes card layout, localStorage votes, and the joke prompt structure all stay locked exactly as they are.

## What this should achieve
- Searlo harvester: ~50–200 candidate jokes per topic (up from 0).
- Reddit harvester: either ~30–100 candidates per topic, or a clear log telling us it's still blocked so we can decide whether to add OAuth.
- AI dedupe step then runs as designed and the post renders ~50–150 sourced jokes.
- No silent failures — every empty result will have a corresponding diagnostic log.
- No more hard topic failures: even on a worst-case empty harvest, the AI fallback now retries once before 500ing.

## Risks
- Reddit may still block even via `old.reddit.com`. If logs confirm 403s after this fix, the next step would be enabling Reddit OAuth (requires a client ID/secret in Cloud secrets) — I'll flag it explicitly rather than silently failing.
- Reusing `fetchSearloWeb` from inside the request handler means lifting a couple of helpers (`pickSearloItems`, the rate-limited fetcher) to module scope so the harvester can call them. Pure refactor, no behavior change for any other template.
