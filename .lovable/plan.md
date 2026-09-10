# Turn off paid searching for this run — variants only

## What the paid searches are for

The scan has two different jobs, and only one of them costs money:

- **Free part** — grouping name variations (Jordan / Jordon / "peak" / "then and now"), and checking each name against the free encyclopedia to catch misspellings. This is what produced the 21,205 findings so far.
- **Paid part** — the "wrong person" check: for a name the free encyclopedia cannot recognise at all (Gal Bardot, Eddie Glanville), it buys one search to work out who was really meant.

So the 1,796 searches on the current run were not repeats of earlier searching — they were spent on names left over after the free stages, on names that are not inside any group. Since your goal here is matching name variations, that stage is not what you need.

## The change

1. Add a **Paid wrong-person check** switch on the CineNetWorth Name Audit panel, **off by default**.
2. With it off, a name that the free encyclopedia can't confirm is simply marked done and no credit is ever spent. Grouping, variant merging, one-letter spelling merges and encyclopedia misspelling findings all continue exactly as now.
3. The current paused run resumes in this free-only mode, so it finishes the remaining names at no cost and keeps every finding it already has.
4. The report stays the same file with the same columns plus your uploaded 90-day traffic figures; "wrong person" rows simply won't be added while the switch is off.

Still report-only: nothing on the WordPress site is renamed, rewritten or deleted.

## Technical notes

- Migration: add `paid_search boolean not null default false` to `public.name_audit_jobs`.
- `supabase/functions/name-audit/index.ts`: read the flag onto the job; when false, skip Stage C entirely (mark `unresolved` idxs done and cache them as `clean` under `nameaudit-v1` so a later paid pass can still pick them up), and leave the 402/throttle handling untouched for when it is on. `start` accepts the flag from the request body.
- `src/components/settings/NameAuditButton.tsx`: switch bound to the flag, shown on the panel and passed on start; on resume, patch the existing job row so the paused run continues free-only. Progress line hides "searches used" when the flag is off.
