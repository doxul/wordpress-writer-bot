# Llama-only test for the 3-best-products listicle

## Batch pricing
Batch is not practical for this template. Each post looks up Amazon products while it is being written, and the next writing step depends on those results. A batch takes minutes to hours to come back for each step, so one post would need 3–4 batch round trips. At about $0.0013 per post live, the 20% batch discount would save about $2.60 per 10k posts. Live runs stay.

## Llama-only test (10 private posts)
1. Add a "Llama 3.1 8B only" option for the 3-best-products template. When it is on, Llama writes every step: the Amazon search phrases, intro, titles, short descriptions, pros/cons, longer reviews and the missing-pros/cons rewrite.
2. If Llama returns something empty or unreadable, retry once with Llama. If that also fails, publish that one part without it, as happens now. In this mode there is no Mistral fallback, so the test shows pure Llama quality.
3. The current Mistral + Llama mix stays the default. Other templates and the layout are untouched.
4. Run 10 private posts on browensgifts.com using unused topics.
5. Report back:
   - the post titles and IDs so you can check them in WP Admin
   - how many products have complete pros and cons
   - any retries or empty parts
   - the real cost, with estimates for 1k and 10k posts compared with the current mix (expected about $0.0002–$0.0004 per post vs $0.0013)

If you're happy with the quality, I'll make Llama-only the default for this template.

## Technical details
- `generate-post/listicle-models.ts`: add a `llamaOnly` flag to `modelForListicleStep` / the repair helper so every step maps to `meta-llama/Meta-Llama-3.1-8B-Instruct`, and have repairs retry with Llama. Add tests for the flag.
- Pass the flag from the job (reuse `recipe_card_model`-style per-job override, value `llama-only`) through bulk-generate into generate-post.
- Keep the anti-loop settings (max_tokens cap, penalties) on every Llama step. Raise the cap on the pros/cons step if needed so JSON isn't cut off.
- Deploy `generate-post` and `bulk-generate`. Create the 10-topic `is_skip` job via SQL and start it through the bulk-generate function. Read token usage from `posts.token_usage`.
