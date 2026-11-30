# Batch pricing for Listicle 2027 (DeepInfra)

Goal: move Listicle 2027 writing onto DeepInfra's batch rate (about half the live price), targeting roughly $1.50 per 2,000 posts, with the same layout, quality checks and Amazon products.

## How it will work

```text
1. Prepare (live, no AI)   Amazon searches, price bands, deals, fact sheets
                           -> saved with each topic
2. Submit batch            all grouped writing requests for the window in one file
3. Wait                    background polling, worker released while waiting
4. Check + repair batch    failed descriptions/names go into one follow-up repair batch
5. Assemble + publish      same Listicle 2027 blocks, categories, criteria, deals box
```

- Only Listicle 2027 + DeepInfra + Economy hybrid uses this path. The original listicle, 3-best-products template and recipe batches stay unchanged.
- Posts take longer to appear (typically 10 minutes to a couple of hours per window), but run unattended.
- Nothing is published with missing products; failed items are repaired in a batch, never with paid live calls.
- Amazon products are saved at prepare time, so a repair or recovery never searches Amazon again or pays twice.

## Steps

1. Add a prepare mode for Listicle 2027 in the post generator: run the existing Amazon selection (30 products, price bands, deals, gender/relevance filters) and return the products plus the grouped 8B prose and 1B structured prompts, with no AI calls.
2. Add a Listicle 2027 batch builder in bulk generation (like the recipe one): one request per group of six products per model, with stable IDs per topic/group.
3. Remove the Listicle 2027 exclusion from the DeepInfra batch router so these jobs use the existing windows, overlap reuse, carry, recovery and progress logic.
4. Parse results with the existing tested parsers and quality guards; anything that fails goes into one 8B repair batch per window.
5. Add an assemble mode that takes the saved products plus batch text and builds the post exactly as today, then publishes with the job's status (private/draft/publish).
6. Test with 2 private QTPie posts, then the remaining 18 QTPie topics as private, and report the measured cost.

## Technical details

- `generate-post`: extend `precomputed` with `listicle2027: { products, prose, structured }`; prepare returns `{ products, prompts }` stored in the batch topic row (JSON column; migration only if the existing payload column cannot hold it).
- New `bulk-generate/deepinfra-listicle.ts` (+ tests): build JSONL lines, map `custom_id` -> topic/group/model, merge results, produce repair lines via `listicle-economy.ts` (`economyPrompts`, `economyRows`, `copiedPhrases`, repair prompt).
- `bulk-generate/index.ts` line ~1799: allow `listicle_2027` when model is `llama-only`; keep `listicle_top3` live.
- `noLiveTopup` honoured in assemble; final-name re-asks become repair-batch items instead of live calls.
- Tests: JSONL build/parse round trip, ID mismatch rejection, repair selection, assemble with precomputed output produces the same blocks as the live path for a fixed fixture.
- Record rule in `supabase/functions/generate-post/AGENTS.md` and root `AGENTS.md`.
