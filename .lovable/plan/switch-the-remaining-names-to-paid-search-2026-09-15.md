# Switch the remaining names to paid search

## What you asked for

Stop the current scan and finish the roughly 4,400 remaining names using paid search
directly, instead of waiting on the free encyclopedia lookups that are running at
2-3 names per minute.

## What changes

1. Pause the running job so no worker keeps doing free lookups.
2. Add a "paid first" mode to the scan. When it is on, each remaining name skips the
   two free encyclopedia stages and goes straight to the paid search check.
3. Keep the free stages that cost nothing and never slow things down: the instant
   filters (non-person names, couples pages, relatives/money exclusions) and the
   remembered answers from earlier checks. Names already answered are not paid for
   again.
4. Raise how many paid checks run at the same time, with automatic step-down if the
   search provider pushes back, so the remaining names finish in a short run rather
   than days.
5. Restart the job in paid-first mode. It resumes exactly where it is now - the
   80,000-plus names already finished are not re-checked.
6. Wrong names keep being filed into the correct person's group (the Key Upton to
   Kate Upton behaviour), and the run stays report-only: nothing on the WordPress
   site changes.

## Cost

One paid search per remaining unanswered name. Based on the current position that is
in the region of 4,400 names, so roughly 4,400 credits at worst. Names filtered out
for free, or already in a duplicate group, cost nothing - the real number will be
lower. The Settings panel counter shows paid checks as they are spent, and the run
stops itself if the search credits run out.

## Technical notes

- `supabase/functions/name-audit/index.ts`: new `paidFirst` flag persisted in the
  job's `groups` metadata, set by the `resume` action. In the checking stage, when
  the flag is on, `wikiBulkExact` and the per-name `wikiCheck` pool are bypassed and
  every candidate that survives the free filters and cache lookup goes into
  `unresolved` for `searloConsensus`. The `looksMisspelled` gate and the
  group-size shortcut still apply, so no credit is spent where the answer is already
  known.
- `SEARLO_CONC` raised for this mode, keeping the existing rate-limit step-down and
  the `search_credits_exhausted` circuit breaker.
- Progress, leases, heartbeat, watchdog resume and the pending-retry loop are
  unchanged, so the job keeps surviving a closed tab.
- After the restart, verify `key-upton-net-worth` (WP ID 126045) lands in the Kate
  Upton group and the couples page stays untouched.
