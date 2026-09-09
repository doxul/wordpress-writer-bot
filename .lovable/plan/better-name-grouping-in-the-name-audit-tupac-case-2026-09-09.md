# Better name grouping in the name audit (Tupac case)

## What goes wrong today

Posts are grouped only when their cleaned names come out **exactly identical** after
stripping filler words. That is why "Singer 2pac Net Worth" and "2pac Net Worth" were
caught (both reduce to `2pac`), but these were missed:

| Post | Cleaned name today | Result |
|---|---|---|
| Tupac Net Worth | tupac | own group |
| Was Tupac Net Worth | was tupac | own group ("was" not stripped) |
| Tupac Shakur Net Worth | tupac shakur | own group |
| Tupac Shakur Today Net Worth | tupac shakur | joins the one above only |
| 2pac / Singer 2pac | 2pac | separate group |

Two missing pieces: the audit never links a **short name to its fuller name**
(Tupac to Tupac Shakur), and it never links a **stage name to the real name**
(2pac to Tupac Shakur).

## The fix

1. **Strip the remaining sentence noise** from names before grouping: was, were, is,
   still, today, now, currently, worth, real, how, much, plus year numbers. So
   "Was Tupac Net Worth" and "Tupac Shakur Today Net Worth" reduce to plain names.

2. **Group a short name with its longer version** when the short name's words are all
   contained, in the same order, in the longer name and the longer name adds only
   name words (surnames, middle names). Tupac joins Tupac Shakur; Tupac Shakur Today
   joins it too. A one-word name only merges when there is exactly one longer name it
   could belong to on the whole site — if "Tupac" could equally be two different
   people, it stays on its own and is reported as ambiguous rather than merged wrongly.

3. **Link stage names and nicknames** using the free encyclopedia: look each distinct
   name up, follow redirects, and use the article's real title as the group's identity.
   "2pac" redirects to "Tupac Shakur", so the 2pac posts and the Tupac posts land in
   one group. This costs nothing extra — the audit already looks these names up.

4. **Never merge topic variations about someone else or about a thing.** A name that
   carries any of these words is treated as a *different keyword* and is excluded from
   duplicate grouping entirely: estate, mother/mom, father/dad, sister, brother,
   daughter, son, kids/children, wife, husband, girlfriend, boyfriend, family, parents,
   siblings, cousin, grandmother/grandfather, widow, heir/heirs, foundation, house,
   cars, funeral, death/died, killer, murder, trial, album, movie, song, tour.
   So "Tupac Estate", "Tupac Sister", "Tupac Daughter", "Tupac Mom" each stay separate
   and never appear as duplicates of "Tupac Net Worth". These words are currently
   thrown away as filler, which is exactly what would create the useless duplicates
   you want avoided.

5. **Show the group identity in the report**: a new column with the resolved real name
   for the group (e.g. Tupac Shakur), so every row makes clear which person the group
   is about, alongside the existing suggested-name, confidence and evidence columns
   and the 90-day views/visitors merge.

## Cost and re-run

Re-grouping is free — no paid searches are involved in steps 1, 2 and 4, and step 3
uses the free encyclopedia with the answers already cached from the last run. A fresh
audit pass is needed to rebuild the groups; the wrong-person stage reuses the ~113k
cached decisions, so it should finish far faster than the first run and add few or no
new paid searches.

## Technical notes

- `public.name_audit_group_chunk`: extend `v_filler` with the noise words from step 1,
  add a `v_blocked` array (step 4) — a slug containing any blocked token gets
  `person_key = ''` so it is skipped by `name_audit_dupes_chunk`.
- Add `canonical_key` to `name_audit_slug_keys`, plus a new chunked RPC
  `name_audit_canonicalize_chunk(job_id, after_key, limit)` that resolves each
  `person_key` to a canonical key by: (a) prefix/subsequence containment against the
  set of longer keys for the same job, rejecting merges where more than one longer key
  matches a single-token key; (b) the encyclopedia redirect title recorded during
  stage B. Store the resolved display name in a new `canonical_name` column.
- `name_audit_dupes_chunk`: group on `canonical_key` instead of `person_key`, keep the
  existing `group_members` JSON shape and `finding_type = 'duplicate_variant'`, and
  emit `canonical_name` into the finding's `suggested_name` when it is known.
- `supabase/functions/name-audit/index.ts`: mirror the new filler/blocked lists in
  `FILLER`/`BLOCKED` and `personKey()`; during the bulk Wikipedia check, persist the
  redirect target title per name for the canonicalize step; run the canonicalize
  chunks as a new stage between grouping and duplicates.
- `src/components/settings/NameAuditButton.tsx`: add the new stage label to the
  progress line and a "Group person" column to the CSV; keep pause/resume,
  auto-restart and the uploaded analytics merge unchanged.
- Report-only: nothing on the WordPress site is renamed or deleted.
