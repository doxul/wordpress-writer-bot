## What happened

Your last bulk job (96 topics): **80 published + 1 skipped = 81** recorded in metrics, but `current_index` reached 96. The other **15 topics simply vanished from the metrics**.

### Root cause

The `topics` array on that job has **96 entries but only 81 distinct names** — 15 topic names are duplicated in the input list. I confirmed this directly against the DB.

In `supabase/functions/bulk-generate/index.ts` there are two safety filters that key off **topic name**, designed to prevent re-publishing the same post twice when a job resumes after a self-continue:

1. **Resume-safe filter** (lines 1147–1158): drops any topic from the scan batch whose name already appears in `completed_posts` as published / scheduled / skipped / errored.
2. **Dedup guard inside the result loop** (lines 1338–1345): when `processSingleTopic` + `saveAndPublishPost` finishes, the code refuses to push `completedPost` if `completedPosts.some(cp => cp.topic === topic.name && !cp.skipped)` is already true. It just logs `Skipping duplicate completedPost for "<name>"` and moves on.

When the **same topic name appears twice in the input list**, the second occurrence:
- passes through filter (1) the first time (nothing recorded yet)
- gets generated and published successfully OR is correctly skipped by the WordPress slug check
- but on the second pass through the same name, filter (1) drops it silently AND `current_index` still advances at line 1413 (`scanIndex = scanEnd` → DB update)

Net effect: 15 duplicate-name slots advance the index without writing anything to `completed_posts` or `failed_posts`. So the UI shows `80 pub · 0 draft · 1 skip · 0 pub-err · 0 fail` and you're left wondering what happened to the other 15.

**Nothing was actually lost on WordPress** — the dedup guard is doing its job. The bug is purely that these dropped duplicates aren't recorded anywhere, so the math doesn't add up in the history view.

### Proposed fix

Make every dropped duplicate produce a visible `skipped` entry so totals reconcile. Two small surgical edits in `supabase/functions/bulk-generate/index.ts`:

1. **Resume-safe filter (around line 1155)** — when filtering out an already-handled topic, push a `{ topic: name, skipped: true, reason: 'Duplicate topic in input list' }` entry to `completedPosts` for each dropped occurrence (only if that exact second-occurrence isn't already counted). Today it just `filter`s them out invisibly.

2. **Dedup guard in the result loop (around lines 1338–1345)** — when `alreadyCompleted` is true, instead of just logging, push a `{ topic, skipped: true, reason: 'Duplicate topic in input list' }` entry. This catches the case where the duplicate slipped past filter (1) within the same scan batch.

3. **Optional UX touch** in `src/components/bulk/BulkGenerator.tsx` — when building the topics array for a new job, dedupe by name before insert (and toast `"X duplicate topic name(s) removed"`) so users don't waste API budget on dupes in the first place.

### Out of scope

- No changes to generation logic, prompts, templates, or WordPress publishing.
- No DB schema changes.
- The 15 missing posts on this past job won't reappear in metrics — the fix only affects future runs. If you want, I can also write a one-off backfill that adds skipped entries to that one job's `completed_posts` so the count reconciles to 96.

Want me to proceed with edits 1 + 2 (and optionally 3 and the backfill)?
