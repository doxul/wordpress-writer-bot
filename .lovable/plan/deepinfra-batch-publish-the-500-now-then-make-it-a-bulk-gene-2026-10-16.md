# DeepInfra Batch: publish the 500 now, then make it a Bulk Generate provider

## Answer to "duplicates recipe-assembly code"
No duplication. The recipe builder (recipe card, food photo, YouTube, 10px buttons, Gutenberg blocks) is reused as is. The returned DeepInfra text is passed into it in place of the live AI calls, so DeepInfra posts look exactly like normal ones.

## Part 1 - Publish the 500 finished articles
1. Download the DeepInfra results (500 done, 0 failed).
2. Feed each article to the normal recipe builder, which adds the food photo and builds the blocks.
3. Publish through the normal bulk flow, including duplicate checks and your chosen schedule interval. Bulk Job History shows progress.

## Part 2 - "DeepInfra Batch" in the Bulk Generate provider list
- Choose it like any other provider and pick a template, site and interval.
- The run moves through stages shown in Bulk Job History: Submitting to DeepInfra, then Waiting on DeepInfra (x/N done), then Assembling and publishing.
- It checks DeepInfra every few minutes on its own. When results come back, posts are published or scheduled at your interval (for example 1,000 posts one hour apart).
- Pause, cancel and recovery work the same as other runs.
- Model: DeepSeek-V4-Flash at the batch rate. Recipe template first. Other templates keep using live providers.

## Technical details
- `generate-post`: add optional `precomputed { blogIntro, recipe, faq, conclusion }`. In the recipe branch, use these values instead of `generateWithAI` for intro, recipe JSON, FAQ and conclusion. Retries are skipped when the data is complete. Images and YouTube still run live.
- `bulk-generate`: extend the existing Mistral batch window (`mistral_batch_jobs` / `mistral_batch_topics`, phases A to D) with a `deepinfra` branch:
  - Skip the live prepare step. Build one combined JSON prompt per topic from the template prompts (same as the current JSONL).
  - Upload/create/poll/download through `api.deepinfra.com/v1/openai` using `DEEPINFRA_API_KEY`.
  - Use larger windows (up to 500).
  - In phase D, skip rows that are already assembled and hand off when time runs short, staying under the 50s limit.
  - Scheduling uses the existing `saveAndPublishPost` interval logic.
- Migration: allow `deepinfra` in the `posts.ai_provider` check.
- UI: add a "DeepInfra Batch" option to the provider list in `BulkGenerator.tsx` and show phase labels in `BulkJobHistory.tsx`.
- Part 1: attach the existing batch id `batch_dz5jHvA9ViDJBOLAILEeSo0x` to a new bulk job with its 500 topics, starting at phase C. It then runs through the same code path.
- Bump the build tags and redeploy both functions.
