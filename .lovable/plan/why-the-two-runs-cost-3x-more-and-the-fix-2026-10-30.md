# Why the two runs cost ~3x more, and the fix

## What happened (confirmed from the job records)
- Seal Beach Food Tours: about 1,880 posts done, then paused at 02:06 UTC.
- My Good Recipes: about 1,857 posts done, then paused at 02:18 UTC.
- Both paused after 5 failures in a row. The cause is most likely your DeepInfra balance running out, the same as the earlier HTTP 402 pause. I'll confirm the exact error before resuming.

**Why it cost more:** the app ordered the same batch of AI writing from DeepInfra again and again, then threw most of the results away.
- Seal Beach: 30 batches ordered (60,000 requests). Only about 2 batches' worth was used.
- My Good Recipes: 23 batches ordered (46,000 requests). Only about 2 batches' worth was used.
- A new copy was ordered about every 7 minutes for the same topics. Each one was marked "superseded" and replaced.
- DeepInfra charges for every finished batch, so you paid for about 50 batches that were never used. That is why you paid about $9 per 10k instead of $3–4. Per post actually used, the writing cost the same as our estimate.

The earlier 1,000-post Shebas run didn't hit this. It had exactly 1,000 topics, which fit in one batch. These jobs had about 4,780 topics each, more than one batch can hold. Each time the app checked progress, it thought the running batch didn't match its topics, threw it away and ordered a new one.

## Fix
1. Reuse the running batch when its topics are part of the current set, instead of requiring every topic to match. Topics left over start a new batch only after the current batch has been used.
2. Add a safety limit: never order more than one new batch per set of topics until the current one has been used. If anything tries to, pause the job with a clear message.
3. Add a spending guard: pause the job if the number of AI requests ordered goes above about 2.2× the posts published.
4. Add tests for these cases: more than 1,000 topics, a check partway through, and resuming after a pause.
5. Leave both jobs paused. They resume only when you say so, after you top up DeepInfra.
6. Keep every bulk run fully separate. The records show the two sites were **not** mixed and similar keywords were **not** the cause. Each job already orders and tracks its own batches, and each job repeated its own batch by itself. To make sure runs never mix, batch lookups and results will always be matched by both the job and the batch, and a test will check that two runs going at once never touch each other's batches.

## Technical details
- Bug location: `supabase/functions/bulk-generate/index.ts` `runBatchWindow`, the `sameWindow` check against the newest open `mistral_batch_jobs` row. When the current window has topics outside the candidate batch, the batch is marked `failed: Superseded by a new window` and a new one is submitted.
- Evidence: rows with `window_start` 0 and 900 were resubmitted repeatedly, each with 2,000 requests and all 2,000 returned.
- Move the window-match decision into a small tested helper. Record decisions in AGENTS.md.
