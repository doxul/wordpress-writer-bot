# Add a start date to bulk generate scheduling

## What you get

When "Schedule Posts" is on, you'll also be able to pick the date and time the **first** post should go live. Every following post is spaced out from there by the interval you chose.

Example: pick 9 September, 09:00 and a 1 hour interval → post 1 goes live 9 Sep 09:00, post 2 at 10:00, post 3 at 11:00, and so on.

If you leave the start date empty, nothing changes from today's behaviour: the first post publishes immediately and the rest are spaced from now.

The helper line under the interval will show the actual first and last publish times so you can sanity-check before starting.

## Details

- New column `schedule_start_at` (timestamptz, nullable) on `bulk_generation_jobs`, with the usual grants left untouched (existing table).
- `BulkGenerator.tsx`: date picker (shadcn Calendar in a Popover, `pointer-events-auto`) plus a time input, shown only when scheduling is enabled. Value is combined into a local Date and sent as ISO on job insert. Past dates disabled.
- `bulk-generate/index.ts` scheduling block (around L975–998):
  - read `schedule_start_at`; when present, `base = new Date(schedule_start_at)`, otherwise `base = Date.now()` (current logic).
  - `scheduledDate = new Date(base + topicIndex * intervalMs)`; with a start date the first post is also scheduled (status `future`), so `schedule_first_immediate` is treated as false whenever a start date is set.
  - if a computed date lands in the past, fall back to immediate publish for that post.
  - keep skip-topics as `private` as today.
- WordPress payload: send `date_gmt` (UTC) alongside `status: 'future'` so the scheduled time is interpreted correctly regardless of the site's timezone.
- Job list line shows the start date when one was set.
- Regenerate `src/integrations/supabase/types.ts`; bump the bulk-generate build and redeploy that function.

Nothing about content generation, prompts, templates, or images changes.
