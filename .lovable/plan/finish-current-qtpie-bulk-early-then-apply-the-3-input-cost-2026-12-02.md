# Finish current QTPie bulk early, then apply the 3 input-cost fixes

## Current state (checked just now)
- Job `009cc324` is **paused**. 921 topics have Amazon products picked (prepared), 1,079 are still mid-preparation, and 238 more were never started. **No posts have been written or published yet** — writing only starts after preparation ends.

## Step 1 — Finish the current run with the 921 prepared topics
- Stop the Amazon preparation stage for this job and cut it off at the 921 prepared topics.
- Send those 921 to the DeepInfra batch (current Economy Turbo prompts), run the one repair round, and publish privately to QTPie as usual.
- The 1,079 half-prepared topics + 238 untouched topics (1,317 total) are released back to the site's topic list as unused, so the next run picks them up. Nothing is marked failed or duplicate.
- Report posts published, skips, tokens and cost when it finishes.

## Step 2 — Apply the 3 cost fixes (Listicle 2027 Economy only)
1. **One combined call per 10 products**: Llama 3.1 8B Turbo writes description, title, pros (3–4) and cons (2–3) together, so product facts are sent once instead of twice. The separate 1B structured call is removed for this mode.
2. **Shorter fact sheets**: brand + item type + 3–4 key specs/features (material, size, main use), title cut short; duplicate bullet text dropped.
3. **Shorter rules**: one compact rule block per call (same rules: no invented facts, hedged product-specific cons, no "Check…" cons, exact IDs, title case) instead of repeated long wording.
- All existing quality checks stay (weak-con filter, name checks, 5-product minimum, one repair batch, no live AI calls). Layout untouched.
- Added as a new Bulk option ("Economy Lite: 8B Turbo single pass") so the current options and saved jobs stay unchanged.

## Step 3 — Verify before the big run
- Private 10-post QTPie test with the new option; compare input tokens/post, pros/cons counts and con quality against the last run.
- Then you start the new bulk with the 1,317 remaining topics.

## Technical details
- Cutoff: set job to completed-preparation with cursor at the end of prepared rows; delete `mistral_batch_topics` rows in `preparing` for this job and clear their topic reservation so they return as pending.
- New profile in `listicle-economy.ts` (`l27CombinedPrompt`, parser returning prose+structured per ID, `compactFacts`), routed via `economyProseFor`/model selection helper; tests for parser, fact compaction and routing. Update `AGENTS.md` rule.
- Expected saving: roughly 40–55% fewer input tokens; output cost rises slightly since 8B Turbo (output $0.032/M batch) now writes pros/cons instead of 1B — net estimate given after the test.
