Plan: Cancel the queued test batch job

1. Cancel the live Mistral batch job `d2667594-d7c4-47eb-8a4b-ee5b7ed5f308` through the Mistral API so no further processing or billing occurs.
2. Mark the local bulk generation job `d979bf15-21b8-41eb-84ca-eb75a05bd878` as `cancelled` in `bulk_generation_jobs` and update its `current_activity` to indicate cancellation.
3. Mark all pending `mistral_batch_topics` rows for this job as `cancelled` (or `failed` with a cancellation error).
4. Delete any test WordPress posts that were already published by this job.
5. Leave the 13-topic full run untouched and do not start it until you ask for it again.
