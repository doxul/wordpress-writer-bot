## Problem

Job `8dd2482e…` (Shakira + Rihana) is not actually stuck — both topics blew past the 2-minute per-topic soft timeout in `bulk-generate`, auto-retried, and succeeded on attempt 2. The wasted attempt-1 work doubles the perceived wall-clock and makes the dashboard feel frozen.

From the logs the slow legs inside `generate-post` are:
- **Image search** runs 11 queries (Pass A 6 + Pass B 5) × 3 engines (Google scrape → Bing → DDG) **sequentially**.
- **Searlo** uses 2 baseline retries with 2.5s/5s/7.5s backoff and 8–12s timeouts, so a single missing-key/429 call burns 25–35s.
- The per-topic timeout (`GENERATE_POST_TIMEOUT = 120000`) is too tight for net-worth research mode.

## Fix

### 1. `supabase/functions/bulk-generate/index.ts`
- Raise `GENERATE_POST_TIMEOUT` from `120000` → `180000` (3 min). One attempt is enough; eliminates the duplicate attempt-1 cost.
- Leave `MAX_EXECUTION_TIME`, `MAX_RETRIES`, `PARALLEL_BATCH_SIZE` unchanged.

### 2. `supabase/functions/generate-post/index.ts` — `searchFeaturedImage`
- Cap **Pass A** at 4 queries (drop `press photo` and `interview` variants — they rarely beat the year-qualified queries and add ~10 round-trips).
- Cap **Pass B** at 2 queries (`portrait`, `biography`) — drop `face close up`, plain name, and `celebrity`/`actor` variants.
- Short-circuit Pass B entirely as soon as Pass A returns ≥ 2 fresh on-subject hits (currently early-exits at 3; lowering to 2 trims the long tail on quiet subjects).
- Run the 3 engines (Google scrape, Bing, DDG) **in parallel** per query via `Promise.all` instead of awaiting each in sequence; first fresh on-subject hit wins, others become alternates.

### 3. `supabase/functions/generate-post/index.ts` — `fetchSearloWeb` (line 5995)
- Remove the forced `Math.max(opts.retries ?? 0, 2)` floor — honor caller-provided `retries` instead. Bio cascade callers already pass `retries: 0` or `1`; the floor of 2 silently triples their work.
- Reduce default `timeoutMs` from `8000` → `6000` and the per-attempt growth from `+4000` → `+2000`.
- Keep the 600ms inter-call gap and 2.5s × attempt backoff.

### 4. Build tag + redeploy
- Bump `BUILD_TAG` in both functions to `v2026-06-03-faster-bulk-generation` and let them redeploy.

### 5. Verification
- Trigger a fresh 2-topic net-worth bulk job and confirm in edge logs:
  - Each topic completes in **< 150s**.
  - No `Generation timed out after 3 minutes` entries.
  - `Image chosen: pass=A` appears within the first 30s of each topic.
  - No `Searlo: no response (attempt 3/3 …)` lines for callers that passed `retries: 0`.

## Out of scope
- No template, prompt, bio cascade order, or At a Glance changes.
- No changes to the image hot-linking / weserv proxy logic.
- No changes to publish/WordPress flow.
