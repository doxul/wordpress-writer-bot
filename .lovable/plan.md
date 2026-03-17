

## Plan: Add "Retry Failed" Button to Bulk Job History

### What It Does
Adds a "Retry Failed" button in the Actions column for any bulk job that has failed posts. Clicking it creates a **new bulk generation job** using the failed topics from the original job, with the same settings (template, AI provider/model, site, auto-publish).

### Changes

**`src/components/history/BulkJobHistory.tsx`**
1. Add a helper `getFailedTopics(job)` that extracts topic names from `job.failed_posts` array (each entry has a `topic` field).
2. Add a new `handleRetryFailed` function that:
   - Extracts failed topic names from the job
   - Creates a new `bulk_generation_jobs` row with those topics and the same `template_id`, `ai_provider`, `ai_model`, `site_id`, `auto_publish` settings
   - Invokes `bulk-generate` with the new job ID
   - Shows a toast and refreshes the job list
3. Add a button with `RotateCcw` icon labeled "Retry Failed" in the Actions column, visible when `metrics.failed > 0`.

### No database or edge function changes needed
The existing `bulk-generate` function already handles new jobs with a topics array. We simply create a new job record with the failed topics.

