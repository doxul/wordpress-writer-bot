# Redo the failed recipes from the DeepInfra 500 run

Keep the DeepInfra batch method exactly as it is. No code changes.

## Steps
1. Wait until the current 500-post run finishes.
2. Gather every recipe that failed (currently 7, for example "best chicken drumstick recipe" and "best chicken enchilada recipe"). Skip anything that already exists on the site.
3. Start a small Bulk Generate run for just those topics, using normal DeepSeek V4 Flash, the same recipe template, site and schedule settings. The posts get food photos and the usual recipe card.
4. Report back which posts went live or were scheduled, plus anything that failed again.

## Cost
A fraction of a cent per post from your DeepSeek balance.

## Technical details
- Read `failed_posts` from bulk job `22d92cc2-…` after it completes, dedupe against `completed_posts`.
- Insert a new `bulk_generation_jobs` row (ai_provider `deepseek`, model `deepseek-v4-flash`, same site/template, auto_publish, 5-minute interval following the last scheduled slot), then invoke `bulk-generate`.
