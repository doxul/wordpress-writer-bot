
# Reduce Searlo credits/post without touching quality

Goal: cut the **15.27 avg credits/post** measured in the last bulk run by ~30–40% with **zero changes to prompts, templates, output structure, bio cascade ORDER, or featured-image logic**. Every change is gated so behavior on hard-to-find subjects is unchanged — savings only kick in when earlier (free or cheap) calls already returned what we need.

## Where the 15 credits go today (per post)

Counting only `/search/web` calls in `generate-post`:

| Source | Typical calls |
|---|---|
| `gatherArticleResearch` (always 2 queries) | 2 |
| `extractNetWorthFromTopic` R1 (2 parallel) + optional R2 | 2–3 |
| Bio cascade Step 5 primary (`fetchSearloWeb(name)`) | 1 |
| Bio cascade Step 5a (socials site: query) | 1 |
| Bio cascade Step 5b (combined socials query) | 1 |
| Bio cascade Step 5c (per-field probes: fullName, birthDate, height, profession, spouse, children, parents, gender) | up to 8, usually 3–5 |
| IMDb / FamousBirthdays / height fallbacks | 0–3 |

Cap is `SEARLO_MAX_CALLS = 10` in bio cascade, plus everything outside the cascade — explains 15 avg.

## Four safe reductions

### 1. Smarter per-field bio probes (biggest win)

In `runBioCascade` step 5c, today's loop fires one Searlo call **per missing key** out of 8 keys. Two cheap consolidations:

- **Merge `spouse` + `children` + `parents` into one family probe** (`"${name}" wife husband children parents family`). They share evidence pages anyway — celebrity bios always list family together.
- **Drop the `gender` "biography" probe.** Gender is already inferable from (a) the Searlo primary call's KP, (b) the spouse/parents wording (`son of`, `wife of`), and (c) pronouns in earlier free-source bios. If still unknown after all free sources + family probe, default stays empty (current behavior with cap-hit).

Expected: **−2 to −3 calls/post.**

### 2. Gate Step 5b behind Step 5a's result

Step 5a already targets socials with `site:` filters; Step 5b re-queries the same socials with a different shape. Run 5b **only if Step 5a returned fewer than 3 social handles** (or wasn't run). When 5a already found e.g. instagram+tiktok+youtube, 5b adds nothing.

Expected: **−0.5 to −1 call/post.**

### 3. Sequential `extractNetWorthFromTopic` Round 1

Today R1 fires `queries[0]` (`"X" net worth 2025`) **and** `queries[1]` (`"X" net worth site:celebritynetworth.com ...`) in parallel. The trusted-host bias logic at line 4535 mostly relies on `queries[1]` results — but `queries[0]` results often *also* surface celebritynetworth/forbes/wikipedia hits.

Change: run `queries[0]` first; if the extracted snippets already contain ≥1 trusted-host figure (regex check on raw snippet text — no extra Searlo call), skip `queries[1]`. Otherwise fall through to `queries[1]` exactly as today.

Expected: **−0.5 call/post avg** (skip rate ≈ 50% for popular subjects).

### 4. Reuse bio-cascade snippets in `gatherArticleResearch`

Bio cascade already issues `fetchSearloWeb(name)` (Step 5 primary) and collects raw snippets via `collectSnippets`. `gatherArticleResearch` then fires **two more** Searlo queries (`"X" net worth biography career` and `"X" wiki age born`) that overlap ~80% with the bio cascade's pages.

Change: lift `searloRawSnippets` and the citation URLs out of `runBioCascade` into a request-scoped cache. In `gatherArticleResearch`, **before** running its 2 queries, check the cache:
- If cache has ≥3 distinct non-social citation URLs → skip query #1 (`net worth biography career`), use cached URLs for scraping.
- Always still run query #2 (`wiki age born`) if cache has no wikipedia.org URL.

This preserves the article research grounding (same URLs get scraped) but removes 1–2 redundant Searlo calls.

Expected: **−1 to −2 calls/post.**

## Out of scope (explicitly NOT changing)

- Prompts, templates, output structure, featured-image search, hot-link logic.
- Bio cascade ORDER (Wikipedia → Wikidata → IMDb → FamousBirthdays → Bing+DDG+Yahoo → Searlo) — Searlo stays last.
- `SEARLO_MAX_CALLS` cap value, throttle, retry logic.
- `searchSocialsViaSearlo` (separate fact-check path).
- `fetchSearloJokes` (Joke template, runs only for that template).
- Net-worth Round 2 fallback (untouched — still fires when R1 yields nothing).
- AI-extraction pass at end of cascade (line 6949) — keeps current behavior.
- Database schema, frontend, `bulk-generate`, `BUILD_TAG` semantics.

## Files touched

Only `supabase/functions/generate-post/index.ts`:

1. `runBioCascade` Step 5c (~line 6922-6942): replace family-key per-field probes with one merged probe, remove gender probe.
2. `runBioCascade` Step 5b (~line 6906-6920): add `extractedSocialsCount < 3` gate.
3. `extractNetWorthFromTopic` (~line 4444-4471): split R1 into sequential `queries[0]` → optional `queries[1]`.
4. Add a request-scoped `cachedSearloCitations: string[]` populated in cascade Step 5 primary; consumed in `gatherArticleResearch` (~line 4264-4294) to skip query #1 when full.
5. Bump `BUILD_TAG` to `v2026-06-04-searlo-credit-reduction`.

## Verification

1. Deploy → run a 10-post bulk on a fresh topic list.
2. Check edge logs `Searlo credits used for "<topic>": N` — target avg **≤ 10** (was 15.27).
3. Spot-check 5 generated posts: same `at_a_glance` field completeness, same net-worth figure quality, same socials count, same article body length & evidence density.
4. Compare `searlo_calls` column in the new posts vs the last bulk run — should drop ~30–40% with no field-level regressions.

## Expected impact

| Change | Saved calls |
|---|---|
| Merge family probes + drop gender probe | 2–3 |
| Gate Step 5b on socials count | 0.5–1 |
| Sequential net-worth R1 | 0.5 |
| Cached snippets for article research | 1–2 |
| **Total avg/post** | **−4 to −6 (≈30–40%)** |

If you approve, I'll implement exactly the 4 changes above and nothing else.
