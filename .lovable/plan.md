

## Current Job Status

Your bulk generation job `668f991c...` has processed **408/490 topics** (445 completed posts, 0 failed). However, it's been **stuck for over 7 hours** in `pending` status with no processing happening.

## Root Cause

The job is stuck because of a gap in the recovery logic:

1. When the edge function times out, it saves progress and sets status to `pending`, then calls `selfContinue` to restart
2. The `selfContinue` call likely failed (the function was shutting down due to `early_drop`)
3. The health check (cron job) only recovers **`running`** jobs that are stuck — it completely ignores `pending` jobs
4. So the job sits in `pending` forever with nobody to pick it up

## Fix Plan

1. **Update `recoverStuckJobs` in `bulk-generate/index.ts`** to also find and restart `pending` jobs that haven't been updated in >10 minutes. Add a second query for `pending` status with the same time threshold, and call `selfContinue` for each found job.

2. **Immediately restart the current job** — After deploying the fix, manually trigger the job by calling the edge function with the job ID, or the user can hit "Resume" in the UI.

