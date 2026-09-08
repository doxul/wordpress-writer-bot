# Cut Z.ai token usage without changing article quality

## Where the paused run stands

- Job: paused at topic 1,661 of 10,521.
- Posts created: 1,667 — of these 110 are already live on the site and 1,591 are queued as scheduled posts (0 failed).
- Tokens used: 38.05 million total — 31.06M input + 6.98M output, across 14,375 AI calls.
- That is about 22,800 tokens and 8.6 AI calls per post. Input is 82% of the bill, so the cost is driven by how much text we send in, not by what the model writes.

## Where the tokens actually go (measured per stage)

| Stage | What it does | Calls per post | Input tokens per post | Output |
| --- | --- | --- | --- | --- |
| bio-extract | Reads gathered search snippets to fill bio gaps | 2.0 | ~9,100 | 1,044 |
| body-mine | Re-reads the whole finished article to fill leftover bio gaps | 1.4 | ~4,800 | 58 |
| article | Writes the main article | 1.0 | 3,180 | 1,569 |
| searlo-data | Reads search results for figures | 2.0 (on ~60% of posts) | ~6,000 | 347 |
| bio-refine | Cleans up/upgrades bio field formatting from model knowledge | 1.1 | ~2,300 | 148 |
| intro | Writes the intro | 1.0 | 2,050 | 304 |
| section2 | Writes section 2 | 1.0 | 2,010 | 981 |
| bio-alias | Turns a spouse's legal name into their public name | 0.4 | ~1,600 | 57 |

Key finding: the three content-writing stages (article, intro, section2) are only about 30% of the input tokens. Roughly 70% is spent on fact-gathering side calls — and those calls do not shape the writing style or article structure at all, so trimming them cannot lower content quality.

Two specific wasteful patterns:

1. Every fact call that comes back valid but with all fields "Unknown" is retried a second time at high reasoning effort, resending the full snippet blob. When the facts genuinely are not in the snippets, that second call is pure waste — it explains why bio-extract and searlo-data both average exactly 2 calls per post.
2. body-mine sends the entire finished article (~3,400 tokens) to get back an average of 58 tokens. It only needs the few sentences that could contain a birth date, spouse, parents, height, etc.

## Changes to make

All changes are confined to the fact-gathering side calls in `generate-post`. No template, prompt, layout, or content-writing change; the article/intro/section2 prompts stay byte-identical.

1. **Stop the futile retry.** In `factsJsonCall`, only retry when the call actually failed (HTTP error, timeout, unparsable JSON). If the model returned well-formed JSON that simply has nothing to report, accept it. Saves roughly one full-size call each on bio-extract and searlo-data.
2. **Feed body-mine only the relevant sentences.** Instead of the whole article, select the sentences that mention bio cues (born, birthday, wife/husband/married, son/daughter/children, mother/father/parents, height/tall, nationality, from <place>), cap at ~1,200 characters, and skip the call entirely when no such sentence exists.
3. **Merge bio-refine and bio-alias into one call.** Both are pure formatting/knowledge passes with no evidence blob; one combined call returns the refined fields plus the spouse's public name. Removes one call per post that has a spouse.
4. **Trim the bio-extract snippet blob.** Deduplicate near-identical snippets and keep only snippets that mention the subject or a bio cue, capped at ~4,000 characters instead of 7,000. Same signal, fewer tokens.
5. **Turn off reasoning on JSON extraction calls.** These labels already run at low effort; extraction needs none, so set thinking disabled for them. Cuts hidden reasoning output tokens with no accuracy change on strict-JSON tasks.
6. **Skip bio-refine when there is nothing to refine** — if every field is already a clean, fully-formatted value, don't call.

Expected effect: about 40–50% fewer tokens per post (roughly 22,800 → 12,000–13,500) and about 8.6 → 5.5 calls per post, with the article-writing path untouched.

## Verification before resuming the big run

- Generate a small batch (10–15 topics) on the same template and compare, per post: token totals by stage, and the filled bio fields / At-a-Glance rows versus posts from the paused run for similar subjects.
- Only if bio-field fill rates match do we resume job 988d5ba4 (currently paused at 1,661/10,521).

## Technical notes

- File: `supabase/functions/bulk-generate` is untouched; all edits are in `supabase/functions/generate-post/index.ts` (`factsJsonCall`, the bio-extract snippet blob, the body-mine block, the bio-refine/bio-alias blocks, `zaiTuning`).
- Per-stage accounting already exists in `token_usage` on `posts`, so the before/after comparison uses the same query used for the table above.
- `BUILD_TAG` bumped and `generate-post` redeployed as usual.
