# Carry failed DeepInfra topics into the next batch

## Goal
Topics that fail at DeepInfra because of a timeout or model capacity/overload are not dropped. They get added to the next batch the job sends to DeepInfra, at the batch rate. Direct DeepSeek is never called.

## Steps
1. **Read DeepInfra's error file too.** When a batch finishes, download both the output file and the error file, so every failed request has its exact reason recorded on its topic.
2. **Sort failures by reason.**
   - Temporary (timeout, capacity, overloaded, rate limit, 5xx, expired/cancelled request): mark the topic "retry next batch".
   - Bad content (unreadable or short output): keeps going through the existing DeepSeek repair batch.
   - Anything else: fails visibly, with the real error shown.
3. **Bundle retries into the next batch.** When the job builds its next DeepInfra batch window, it adds the "retry next batch" topics first, then new topics. If no more windows are left, it sends one small catch-up batch with just those topics.
4. **Retry limit.** Each topic gets up to 2 carry-overs. After that it is marked failed with the last DeepInfra error, so a run never loops forever or keeps paying for the same topic.
5. **Re-queue the 111 failed Holly's Sweets and Eats topics** through a fresh DeepSeek batch on DeepInfra, then report how many published and the exact cost.

## What stays the same
Templates, prompts, the hybrid Llama + DeepSeek split, photos, and the rule against sending a second paid batch over an open one.

## Technical details
- `bulk-generate`: fetch `error_file_id` alongside `output_file_id`; store the per-item error on `mistral_batch_topics`.
- New tested helper `classifyBatchFailure(error)` → `transient | content | fatal`.
- New per-topic `carry_count` and status `retry_next_batch` (migration); window builder pulls those rows first, respecting `batch-window.ts` overlap rules.
- Tests: classifier cases (timeout, 503, "capacity", malformed JSON), carry limit of 2, retries placed before new topics in the next window.
