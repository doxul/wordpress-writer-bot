Mark the active Shebas Recipe cleanup job as cancelled so the edge function stops processing and the UI clears the "running" state.

## Steps

1. Find the Shebas Recipe `site_id` in `wordpress_sites`.
2. Update the latest `cleanup_jobs` row for that site where `status in ('pending','running')` → set `status = 'cancelled'`, `error = 'Cancelled by user — too many WP DB failures'`.
3. The edge function's `processBatch` already checks `if (job.status === 'completed' || job.status === 'cancelled') return;` at the top of each invocation, so the next self-continue tick will exit cleanly. The UI's `CleanupWpMediaButton` will then re-enable the start button.

## Notes

- No code changes needed — cancellation is just a DB update.
- The in-flight batch (up to ~110s) may finish its current page before the self-continue check stops it; that's fine.
- Tasty Chicken and any other sites are unaffected.
