## Add minutes option to bulk schedule

Add a unit selector (Minutes / Hours) next to the existing schedule interval input so users can space out auto-publishing in finer increments (e.g. every 5/10/15/20 minutes). First post still publishes immediately; each subsequent post is offset by `index * interval`.

### Frontend (`src/components/bulk/BulkGenerator.tsx`)
- Add `scheduleIntervalUnit` state: `'minutes' | 'hours'` (default `'hours'`).
- In the schedule panel (around line 858), render a small Select next to the number input with two options: Minutes, Hours.
- Update the helper text to reflect the chosen unit ("every X minutes" / "every X hours") and recompute the last-post ETA in the matching unit.
- When inserting the job, convert minutes → fractional hours:
  - `schedule_interval_hours: scheduleEnabled ? (unit === 'minutes' ? mins / 60 : hours) : 0`
- Update the active-job summary line (line 474) to display the interval in whichever unit reads cleaner (show minutes if < 1 hour, otherwise hours).

### Edge function (`supabase/functions/bulk-generate/index.ts`)
- No schema change needed — `schedule_interval_hours` already drives `hoursFromNow = topicIndex * scheduleIntervalHours` and the date math at line 787 already supports fractional hours (Date arithmetic in ms). Confirm the column type accepts a decimal; if it's `integer`, switch to passing `schedule_interval_minutes` instead (see DB note below).

### Database
- `bulk_generation_jobs.schedule_interval_hours` is `integer` today. Two options:
  1. **Preferred (no migration):** Round up to whole hours when unit is hours, and for minutes store the value in a new `schedule_interval_minutes integer` column. Cleaner separation, no precision loss.
  2. Migrate `schedule_interval_hours` to `numeric` and keep one field.
- Recommend option 1: add `schedule_interval_minutes integer default 0` via migration, and have the edge function prefer minutes when > 0 (`effectiveMs = (minutes * 60_000) || (hours * 3_600_000)`).

### Skip-topic interaction
- Skip topics already publish as `private` and bypass scheduling — that behavior is preserved.

### Out of scope
- No changes to the immediate-publish path, duplicate checks, image verification, or templates.
