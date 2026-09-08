# Why the savings were 12%, not 40-50% — and the safe cuts left

## What happened

The earlier 40-50% estimate was calculated from the previous run's averages, where nearly every article triggered the heavy fact-gathering passes. Those averages were the problem:

- The estimate treated per-post averages (2.0 bio-extract calls, 1.4 body-mine, 2.0 searlo-data) as if each post paid them in full.
- After the fixes, only about a third of articles trigger those passes at all, so the savings apply to a third of the posts, not all of them.
- The measured result on the test batch was real and in line with that: 22,937 to 20,220 tokens per article (~12%), with the largest drops exactly where predicted (article re-scanning, futile retries, merged bio calls).
- The remaining bulk is the writing itself (article, intro, section2), which was deliberately left byte-identical. No amount of fact-call tuning can reach 40-50% while the writing path is untouched.

So: the direction was right, the arithmetic over-credited the fixes. Nothing regressed.

## Safe cuts still available (no effect on writing)

All changes stay in the fact-gathering side calls of `generate-post`. Writer prompts, templates, layout and research fed to the writers stay untouched.

1. **Cache repeated fact lookups within a run.** Bio/figure extraction for the same subject name is re-requested when a post retries or a related topic repeats; key results by normalised subject name for the life of the job and reuse instead of re-calling.
2. **Skip fact calls when the fields are already complete.** Before bio-extract and body-mine, check whether every field they could fill is already populated from Wikipedia/Wikidata/IMDb; skip the call outright when nothing is missing.
3. **Cap and dedupe the evidence blob harder.** Drop snippets that are near-duplicates of an already-included one and snippets with no bio cue and no subject mention, then cap total length. Same signal, less input.
4. **Ask only for missing fields.** Extraction prompts currently request the full field set; request only the fields still unknown, which shortens both the instruction and the returned JSON.
5. **Disable reasoning on any remaining strict-JSON call** that still has it enabled — extraction needs none.

Expected effect: roughly 5-8% further reduction per article, concentrated on the third of articles that run these passes. Modest by design: these are the cuts that cannot touch article quality.

## Verification (small test batch first)

- Keep the main job paused.
- Run a 10-15 topic batch on the same template and provider.
- Compare against the last batch, per post: total tokens and tokens by stage, number of AI calls, filled bio fields / At-a-Glance rows, all headings present, content length, featured-image hit rate.
- Roll back any step where bio-field fill rate drops or content length moves more than 5%.
- Only resume job 988d5ba4 once the comparison matches.

## Technical notes

- Edits confined to `supabase/functions/generate-post/index.ts`: the bio-extract block, body-mine gate, evidence-blob assembly, the missing-field prompt builder, and `zaiTuning`.
- Per-subject fact cache is in-memory per invocation plus reuse of the existing `bio_facts` cache where a row already exists.
- `BUILD_TAG` bumped and `generate-post` redeployed; `bulk-generate` untouched.
- Before/after numbers come from the existing `token_usage` column on `posts`, same query as previous reports.
