# Fix the last three At-a-Glance blanks (Rihanna spouse, Shakira children, Pepi spouse)

## What the data shows (verified)

I compared the stored per-post diagnostics with the live pages. In two of the three cases the pipeline **found the fact and then deleted it on the way to the table**.

| Post | Stored diagnostic value | Rendered on the page |
|---|---|---|
| Rihanna — Spouse | `Chris Brown (2007–2009), Hassan Jameel (2017–2020) & A$AP Rocky (2020–Present) (Never Married)` | Not publicly disclosed |
| Shakira — Children | `2 (Milan Piqué Mebarak, Sasha Piqué Mebarak)` | Not publicly disclosed |
| Shakira — Date of Birth | `2 February 1977` | Not publicly disclosed |
| Pepi Sonuga — Spouse | missing, reason `no_record` | Not publicly disclosed |
| Pepi Sonuga — Parents | `an` (from a cached junk value) | Not publicly disclosed |

### Cause 1 — the last sanitizer before the table is not format-aware

An earlier fix taught the mid-pipeline validators to accept our own canonical formats, but a **final pre-glance sanitizer** still runs afterwards and was never updated. It requires spouse to look like a bare person name and rejects anything containing status wording. Rihanna's partner list — with dates and the `(Never Married)` tag we deliberately append — fails both tests and is wiped to Unknown, which the table then renders as "Not publicly disclosed". This is the same self-inflicted class of bug as before, one stage further down.

### Cause 2 — the children renderer cannot read the `N (Name, Name)` shape

When children come from the web/AI refine step they arrive as `2 (Milan Piqué Mebarak, Sasha Piqué Mebarak)`. The last-mile renderer only upgrades a bare name list or the legacy `N (incl. A, B)` form; the plain `N (A, B)` form matches nothing, so it yields an empty value and the row falls back. Shakira's children are lost purely at display time.

### Cause 3 — day-first dates are rejected instead of normalised

The strict date validator accepts only `Month D, YYYY`, `Month YYYY` or a year. The encyclopedia infobox returns `2 February 1977`, which is a perfectly valid date, so Shakira's DOB is discarded and the age line disappears.

### Cause 4 — Pepi Sonuga: a recent marriage that no structured source carries

Her marriage (to Zachariah Rogers, 2025) is well covered in press but absent from the structured source, so the field ends as `no_record` — and because the structured lookup "succeeded" for her, the free web family probe never runs to pick it up. Separately, her parents row holds a cached junk value (`an`) scraped from a profile page, which is also poisoning the facts cache.

## The fix

1. **Make the final pre-glance sanitizer canonical-aware.** Values this pipeline formatted itself — partner lists with year spans or `(Never Married)`, `Name (Father) & Name (Mother)`, `N - Name (Son)` — bypass the person-name and status-phrase tests. Those tests keep applying to raw web/AI text only. Log which rule clears a value.
2. **Teach the children renderer the `N (Name, Name)` form** (and its `N including A, B` variant) so it upgrades to the canonical `N - Name (Child)` display instead of blanking. When names can't be labelled by gender, keep the count and names rather than dropping the row.
3. **Normalise day-first dates** (`2 February 1977`, `2 Feb 1977`, ISO `1977-02-02`) into `February 2, 1977` before the strict validator, so valid dates are converted and only genuinely non-date values are rejected.
4. **Run the free family backstop whenever a family field is still empty**, even when the structured entity was found — the current early exit is what hides recent marriages. Backstop order stays free-only: encyclopedia infobox → Bing/DDG/Yahoo snippets, with the existing anti-hallucination rules unchanged (names only, must be tied to this subject, no guesses). No extra paid search calls.
5. **Reject and purge junk cached facts.** Values that are a single short lowercase fragment (like `an`) are neither written to nor read from the facts cache; delete the existing bad rows so they stop resurfacing.
6. **Repair the three live posts** — regenerate their At-a-Glance data and update the WordPress posts only, leaving the article text and images untouched.

## Verification

- Re-run the three topics twice back to back and confirm identical, populated rows: Rihanna spouse/partner list, Shakira children (2, with names) and DOB with age, Pepi spouse.
- Confirm each remaining blank carries an explicit reason in the diagnostics.
- Confirm paid search credits per post stay in the current range (every added source here is free).

## Out of scope

Templates, prompts, layout, styling, the paid-search cascade order, and the wording of the "Not publicly disclosed" fallback all stay exactly as they are.

## Technical notes

All changes are in `supabase/functions/generate-post/index.ts`:
- final pre-glance family sanitizer (~9756–9815) — canonical-value exemption plus reason logging;
- `coerceChildrenStringToDisplay` (~63) — parse `N (A, B)` / `N including A, B`;
- strict `birthDate` validator (~10196) — normalise day-first and ISO dates before rejecting;
- `runBioCascade` / `finish` — run the free family probe on any still-empty family field, and reject junk fragments before caching;
- one cleanup delete of the bad `bio_facts` rows. No schema changes.
