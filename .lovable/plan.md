

## Plan: Fix Race Condition in Bulk-Generate Duplicate Recording

### Problem
When the bulk-generate function scans a batch of 15 topics and finds duplicates, the duplicate entries are pushed to the in-memory `completedPosts` array but only written to the database **after** the generation phase completes (or during a timeout save). If the function is killed (`early_drop`) before that DB write, or if the timeout save uses an incorrect index, the duplicate records are lost.

Additionally, the `saveIndex` calculation during generation timeout (`scanIndex + genStart`) is incorrect — `genStart` is an index into the filtered `nonDuplicateTopics` array, not the original topic list, which can cause skipped topics on restart.

### Changes

**File: `supabase/functions/bulk-generate/index.ts`**

1. **Save duplicates to DB immediately after scan phase** (after line 1026, before generation starts):
   - After the duplicate scan loop pushes entries to `completedPosts`, persist to DB right away
   - This ensures duplicates are recorded even if the function is killed during generation

2. **Fix `saveIndex` calculation** (around line 1061):
   - Change from `scanIndex + genStart` to properly track which original-index topics have been covered
   - Since duplicates are already saved, the save point should be `scanEnd` (all scanned topics accounted for) minus the remaining ungenerated non-duplicate topics

### Technical Detail

```text
Current flow:
  Scan 15 topics → push duplicates to memory → generate non-dupes → save ALL to DB
  (if killed between scan and DB save, duplicates lost)

Fixed flow:
  Scan 15 topics → push duplicates to memory → SAVE TO DB → generate non-dupes → save to DB
  (duplicates always persisted before generation begins)
```

For the index fix, the generation-timeout save will use `scanIndex` (start of current scan batch) as the checkpoint, since duplicates are already persisted and will be deduplicated on re-scan via the `alreadyRecorded` guard.

