# Rewrite top 20 Browens Gifts posts with the 3-best-products listicle (all Mistral), private

## What happens
1. Take the first 20 titles from the published-posts file (newest first, e.g. "Yankees Gifts For Men", "Yeti Gifts For Men", ...).
2. Add a new writer choice for this template: **Mistral Small 24B (all steps)**, next to the existing Llama-only and mixed options on the Bulk page.
3. Run a 20-post bulk job on browensgifts.com using the "Listicle with 3 Best Products" template, the all-Mistral writer, all posts **private**.
4. The original 20 published posts stay untouched and live. The new versions are separate private posts so you can compare quality side by side.
5. Report back: list of the 20 new private posts, any failures, and exact cost (expected about $0.03 total, ~$0.0015/post at live rates).

## Technical details
- `listicle-models.ts`: add `LISTICLE_MISTRAL_ONLY = 'mistral-only'` mapping every step (intro, descriptions, pros/cons, title tidy, repairs) to `mistralai/Mistral-Small-24B-Instruct-2501`; add tests.
- Bulk UI: add the option to the DeepInfra listicle_top3 model selector; bulk-generate passes it through unchanged (still live, no batch).
- Topics inserted for browensgifts with source-title dedupe bypass only for this test job (originals exist with same slug; WordPress will give the new private posts a `-2` slug).
- Update AGENTS.md rule for listicle models to mention the all-Mistral option.

## Open choice
If you'd rather have the existing 20 posts' content replaced in place (same URL) instead of new private copies, say so — that would overwrite live posts, so I left it out by default.
