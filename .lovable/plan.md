# Prefer the person who is already on your site when fixing a wrong name

## Where the scan stands

The scan is **finished**: all 83,778 names checked across 90,090 pages, 20,908
findings, and only **6 paid searches** used in total. The paid-search switch got
through the last few thousand names in minutes.

## What happened with Key Upton

Key Upton was re-checked this time, and it is no longer marked "clean". But the paid
search decided the real person is **Jason Upton** (a real musician), so the page was
filed under its own heading instead of joining Kate Upton.

That is the flaw: the correction was accepted even though **no page for Jason Upton
exists on your site**, while **Kate Upton does** (published, with her own page and a
couples page). The scan never asked "is there a person already on this site that this
misspelling clearly points to?" before trusting the outside answer.

## The fix

1. Before accepting a corrected name from an outside search, check whether that
   corrected person actually has a page on your site.
2. If they do not, look for a person who does have a page and is a near-spelling of
   the wrong name under the existing guarded rule (short first name, same first
   letter, majority of letters shared - the Key to Kate rule; surname must match).
   When one exists, that site person wins and the page is filed into their group.
3. If neither the outside answer nor a site person can be confirmed, the page stays
   in its own group as it does today - no forced guesses.
4. Re-check only the small number of pages this affects. There are **10 wrong-name
   findings** whose corrected person has no page on the site, so this is a tiny,
   free re-check - no new paid searches.
5. Confirm Key Upton ends up in the Kate Upton group, and that the Kate Upton and
   Justin Verlander couples page stays untouched and unmerged.

Everything stays report-only: no changes to the WordPress site until you review the
report.

## Technical notes

- `supabase/functions/name-audit/index.ts`: in `pushWrongName`, resolve the suggested
  name to a `person_key` and look it up in `name_audit_slug_keys` for this job. When
  no row exists, run a same-site preference step over the sibling keys sharing the
  surname token, accepting a candidate only when `givenNameTypo` (or `plausibleTypo`)
  passes; use that candidate as the suggestion, canonical key and group.
- Cache the final decision under `nameaudit-v6` so the earlier `Jason Upton` answer
  for `key upton` is not reused; keep `nameaudit-v5`/`v4` readable for everything
  else so nothing is paid for twice.
- Targeted re-check: delete the 10 orphan `misspelling`/`wrong_person` findings and
  their `bio_facts` cache rows, un-`done` those `name_audit_names` rows, and resume
  the job in checking stage. Paid-first stays on but these names already have
  answers, so spend is limited to at most those 10.
