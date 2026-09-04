# Fix Spouse/Children/Parents Loss and DC Curry's Missing Image

## What the data shows (verified)

I read the stored diagnostics for the three posts and re-queried the public source live.

**The facts exist upstream.** Live structured-data check:

| Subject | Father/Mother | Spouse (formal) | Partners | Children |
|---|---|---|---|---|
| Shakira | father only | none | 3 records | 2 records |
| Rihanna | none | none | 4 records | 3 records |

**But the post rows show them as missing:**

- Shakira: `spouse` = missing, `children` = empty (parents kept father only).
- Rihanna: `spouse` = missing (children were recovered later by the paid/AI refine step, not by the structured source).
- DC Curry: spouse, children, parents all missing; `bio_diag` shows the subject was resolved to the entity named "Don Curry", and no family records exist for that entity.

### Root cause 1 — our own formatted values are deleted by the validation step

The pipeline formats family fields the way you asked for, then a later "scrub"/refine validator rejects those exact formats:

- Children are built as `2 - Milan Piqué (Son) & Sasha Piqué Mebarak (Daughter)`. The children validator only accepts four shapes (`2`, `2 (Name, Name)`, `2 including Name`, `Name, Name`) — the canonical `N - Name (Gender)` form matches none of them, so the field is cleared. That is why Shakira's children ended up empty and Rihanna's were replaced with the plainer AI version.
- Partners are built as `Gerard Piqué (2011–2022), … (Never Married)`. The spouse validator runs a status-phrase filter that rejects any value containing words like "married", "present", "unmarried" — our own suffix and date wording trips it, and a person-name shape test rejects the parenthesised dates too. So a correctly resolved partner list is thrown away as if it were a status phrase.

This is a self-inflicted regression: the formatter and the validator disagree about what a valid value looks like.

### Root cause 2 — partner names are only requested in English

Names are resolved with an English-only label request. For Shakira's partner records the English label is empty (they carry Spanish labels), so those names resolve to nothing and the spouse row goes blank even when the validator would have passed it.

### Root cause 3 — DC Curry is matched to the wrong entity

The subject search picks the entity labelled "Don Curry" (a different person with no family records), so parents/spouse/children are genuinely absent for what was looked up, and the free text backstops never get a chance because the entity "succeeded".

### DC Curry's missing image

Diagnostics for the failing run: 10 candidates seen (a standalone re-run of the same topic saw 61), `pass_d_ran: false`, one vision check aborted with "could not download image bytes", and the only non-thumbnail candidate failed the delivery gate. So the press-photo pass that fixed this topic last time never ran during the bulk job, and the pool was starved.

## The fix

**1. Make the validator format-aware (single source of truth)**
- Teach the scrub and the refine validator to recognise the canonical forms as valid: `N - Name (Son/Daughter/Child)`, `Name (Father) & Name (Mother)`, and partner lists with `(YYYY–YYYY)` / `(YYYY–Present)` / `(Never Married)`.
- Exempt our own generated suffixes from the status-phrase filter — it should only reject free-text values coming from web snippets or the AI, never a value the pipeline itself formatted.
- Never let the refine step downgrade a canonical structured value to a plainer one.

**2. Resolve names in more languages**
- Request labels in English plus common fallbacks (es, pt, fr, it, de, ca) and take the first available, so partners and children with no English label still get a name.

**3. Verify the subject entity before trusting it**
- Require the matched entity to be consistent with the topic (name/alias overlap plus profession sanity). On mismatch, treat the structured source as "no record" so the encyclopedia infobox and free web backstops run — instead of silently accepting another person's empty family data.
- Keep the topic's public name ("DC Curry") as the subject; an alias like "Don Curry" may only be an extra accepted match.

**4. Record why each field ended empty**
- Extend the per-field diagnostics with a reason: `no_record`, `label_unresolved`, `rejected_by_validator`, `lookup_failed`. A cleared value must log which rule cleared it, so this class of bug is one query away next time.

**5. DC Curry's image**
- Run the press-photo pass whenever the strict pass ends with no winner (it did not run in the bulk job), not only in the narrow condition it triggers on today.
- Retry the byte download for the vision check before declaring vision unavailable, and keep going down the ranked list when a candidate fails the delivery gate.

**6. Repair the three live posts**
- After the fix, regenerate the At-a-Glance data for Shakira, Rihanna and DC Curry and update those WordPress posts, including a featured image for DC Curry, without touching their article text.

## Verification

- Re-run the three topics twice back to back and confirm: Shakira spouse (partner list with dates) and 2 children, Rihanna spouse/partner and 3 children, DC Curry parents/spouse/children either populated or reported with an explicit reason.
- Confirm the same values persist on a second run (cached facts must not regress).
- Confirm DC Curry publishes with a landscape, text-free image and report the chosen tier and dimensions.
- Report paid search credits per post (expected unchanged — every added source in this plan is free).

## Out of scope

Templates, prompts, layout, styling, the paid-search cascade order, and the wording of the "Not publicly disclosed" fallback stay exactly as they are. No AI image generation and no media uploads — hot-linking only. Other published posts are untouched.

## Technical notes

Work is confined to `supabase/functions/generate-post/index.ts`: the pre-refinement scrub and refine `isInvalid` validators (~8643–8790), the label batch in the Wikidata block (~7159–7190, multi-language labels), entity-match verification at the entity search (~6976), `runBioCascade` diagnostics, plus `searchFeaturedImage`'s Pass D trigger and vision byte-download retry. One-off repair runs use the existing single-topic generation path; no schema changes needed beyond the existing `bio_diag` / `image_diag` columns.
