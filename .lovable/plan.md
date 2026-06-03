
# Track Searlo credits per post

Goal: count every Searlo `/search/web` HTTP call made while generating a post, persist that count on the `posts` row, and show it in the UI so you can see exactly how many Searlo credits each bulk-generated post consumed.

## 1. Database

Add one column to `public.posts`:

- `searlo_calls integer NOT NULL DEFAULT 0`

No new tables, no RLS changes (existing policies cover it). One migration.

## 2. Edge function: `generate-post`

There are 5 distinct call sites that hit `https://api.searlo.tech/api/v1/search/web`:

1. `searchSocialsViaSearlo` — `searlo()` inner helper (socials)
2. `fetchSearloJokes` — joke harvester web search
3. `searloWebSearch` — used by `generateWithSearlo`, research gather, focused net-worth lookup, and the article evidence path
4. The bio cascade Searlo step (section "5. SEARLO.TECH" at ~line 6043 in `runBioCascade`)
5. Any other direct `fetch(...api.searlo.tech...)` — will grep to confirm and unify

Implementation:

- Add a module-scoped counter `let searloCallCount = 0` reset at the **top of the request handler** for each post generation.
- Create a tiny wrapper `function bumpSearlo() { searloCallCount++; }` and call it immediately before every `fetch(... api.searlo.tech/api/v1/search/web ...)` invocation (one call = one credit, per your answer).
- Do **not** count page scrapes (`timedFetchJSON` of result URLs) — those are free per your answer.
- When the post row is inserted/updated at the end of generation, include `searlo_calls: searloCallCount`.
- Also `console.log` it: `Searlo credits used for "<topic>": N` so it shows in edge logs in real time during the bulk run.

No changes to `bulk-generate` — it just orchestrates; the counter lives per `generate-post` invocation, which already maps 1:1 to a post.

Bump `BUILD_TAG` to `v2026-06-04-searlo-credit-tracking`.

## 3. Frontend

- `src/types/index.ts`: add `searloCalls?: number` to `GeneratedPost`.
- `src/hooks/useCloudSync.ts`: map `p.searlo_calls` → `searloCalls` in the posts loader.
- `src/components/posts/AllPosts.tsx`: add a small "Searlo" column / badge showing `searloCalls` per post (read-only).
- `src/components/history/BulkJobHistory.tsx`: when expanding a job's completed posts, show the sum of `searloCalls` across that job's posts (computed client-side from the loaded posts — no schema change on `bulk_generation_jobs`).

## 4. Verification

1. Run migration → types regenerate.
2. Deploy `generate-post`.
3. Kick off a small bulk run (3–5 posts).
4. Check edge logs for `Searlo credits used for "<topic>": N` lines.
5. Open All Posts in the UI and confirm each new post shows its credit count.
6. Open BulkJobHistory and confirm the per-job total matches the sum of per-post counts.

## Out of scope

- No template/prompt/layout changes.
- No change to the bio cascade order or to which Searlo endpoints are called.
- No pricing math (credit → USD) — just raw call counts.
- Old posts will show `0` (the column default); we are not back-filling.
