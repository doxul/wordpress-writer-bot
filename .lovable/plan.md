## Goal

Stop guessing. Prove whether Searlo is returning 429 (rate-limited), returning empty results, or something else — without another full regenerate cycle.

## Why this step first

The last 3 rounds all assumed something and shipped a "fix." The current `searloWebSearch` only logs `Searlo search failed: <status>` on non-200 responses, and only logs `0 citations` on empty 200 responses. Either way, the existing logs already contain the answer — we just haven't isolated it. And we can additionally hit Searlo directly from the sandbox to get a clean, current signal independent of the edge function.

## Plan

1. **Pull the existing Searlo error/citation logs from the last regenerate** (no new run needed):
   - `supabase--edge_function_logs` for `generate-post` with search `Searlo search failed` → tells us if any non-200 (429/403/5xx) happened.
   - Same function with search `Research: query` → tells us per-query citation counts for the article research path.
   - Same function with search `Searlo data call` → tells us bio-cascade Searlo usage just before research runs.
   If logs are empty (current state suggests the log window may have rolled), proceed to step 2 — it's independent.

2. **Hit Searlo directly from the sandbox** using the same `SEARLO_API_KEY`, same endpoint, same query the research path uses:
   ```
   curl -s -o /tmp/searlo.json -w "HTTP %{http_code}\n" \
     -H "x-api-key: $SEARLO_API_KEY" -H "Accept: application/json" \
     'https://api.searlo.tech/api/v1/search/web?q=%22Pepi+Sonuga%22+net+worth+biography+career&limit=10&gl=us&safe=off'
   ```
   Then immediately fire 8 more in rapid succession to mimic the bio cascade + research burst, and watch for the first 429. Also dump response headers (`-D`) to capture any `Retry-After` / `X-RateLimit-*` headers Searlo emits.

3. **Interpret the result**:
   - **All 200, non-empty results** → Searlo is fine. The bug is downstream (filter, scraper, or prompt injection). Fix target: research helper logic, not rate-limiting.
   - **200 but empty `results` array** → Searlo doesn't know this person under these queries. Fix target: better queries (drop quotes, add "actress", "Famous in Love").
   - **429 after N calls** → confirmed rate-limit theory. Fix target: cache bio Searlo results so research reuses them, or move research to Perplexity (key already present).
   - **Other (403/5xx)** → key/account issue. Surface to you for action.

4. **Report findings back to you** with the exact HTTP codes, citation counts, and any rate-limit headers — then propose a single targeted fix based on what we actually found, not a guess.

## Out of scope

- No code changes in this step.
- No edge function redeploy.
- No regenerate request to you until we have the probe results.

## Files

None modified.
