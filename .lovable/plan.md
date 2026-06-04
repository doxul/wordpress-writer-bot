# Generalized Spouse / Partner Resolution

## Problem

The current `generate-post` function contains hardcoded subject overrides (e.g. `if (/shakira/.test(...)) return 'Gerard Piqué (Long Term Relation, Never Married)'`). This:
- Only fixes named people
- Doesn't scale to thousands of unknown subjects
- Produces wrong results ("german luis", "Not publicly disclosed") whenever the hardcoded map is missed
- Leaves the same class of bug for every other field (parents, etc.)

We need **one general resolver** that works for any person, known or unknown, using structured data sources first and only falling back to noisy web snippets when nothing better exists.

## Goal

For any subject, produce a spouse/partner field that is either:
- `Name (m. YYYY–present)` — currently married
- `Name (m. YYYY–YYYY)` — divorced / widowed (with end year)
- `Name (Long Term Relation, Never Married)` — unmarried long-term partner
- `Not publicly disclosed` — only when no reliable source has anything

…without any subject-specific `if` branches.

## General Resolution Pipeline

For every subject, in order, stop at first high-confidence hit:

1. **Wikidata structured claims** (authoritative, language-agnostic)
   - `P26` (spouse): take all entries, read `P580` (start) / `P582` (end) qualifiers, pick the most recent. If `P582` exists → `(m. start–end)`; else → `(m. start–present)`.
   - `P451` (unmarried partner): if no `P26`, take the most recent → `(Long Term Relation, Never Married)`.
   - Resolve each QID → English label via Wikidata `labels` API.

2. **Wikipedia infobox parse** (fallback when Wikidata is sparse)
   - Fetch the page wikitext, parse the `{{Infobox person}}` for `spouse =` / `partner =`.
   - Extract the first `[[Name]]`, plus any `(m. YYYY)` / `(m. YYYY–YYYY)` / `(div. YYYY)` markers.
   - Map to the same three output shapes.

3. **Web snippet extraction** (only if 1 and 2 produced nothing)
   - Query the existing search cascade (Bing/DDG/Searlo) with `"<subject> spouse OR wife OR husband OR partner"`.
   - Run snippets through a strict extractor that requires:
     - A capitalized two-word human name
     - Within 60 chars of a relationship keyword (`married`, `wife`, `husband`, `spouse`, `partner`, `girlfriend`, `boyfriend`, `engaged`)
     - Subject's own name present in the same snippet
   - Reject snippets that look like article titles, lyrics, or list pages.
   - If `married` / `wife` / `husband` / `spouse` → treat as marriage (no year unless one is extractable).
   - If only `partner` / `girlfriend` / `boyfriend` / `longtime` → `(Long Term Relation, Never Married)`.

4. **Confidence gate before saving**
   - Require ≥2 independent sources to agree on the partner name OR a single Wikidata/Wikipedia hit.
   - Otherwise output `Not publicly disclosed`.

5. **Output normalization (applies to every path)**
   - Strip honorifics, trailing punctuation, parenthetical junk from the name.
   - Validate the name with the existing `looksPersonish` check.
   - Format dates as 4-digit years only.

## Cleanup of Hardcoded Logic

- Remove `authoritativePartnerForSubject` and any other per-person maps in `supabase/functions/generate-post/index.ts`.
- Keep `cleanSubjectText` (slug-junk stripping) and `normalizeImageSubject` — those are general.
- Keep `looksLikeStatusPhraseOuter` so the validator continues to accept `Name (label)` outputs.
- Apply the same "structured → infobox → snippet → confidence gate" pattern to the **parents** field so DC Curry-style cases stop showing "Not publicly disclosed" when Wikidata has `P22`/`P25`.

## Files Touched

- `supabase/functions/generate-post/index.ts` — replace the spouse extractor and parents extractor with the pipeline above; delete hardcoded subject maps.

## Out of Scope

- Image pipeline (unchanged this round).
- Template prompts (locked).
- No DB schema changes.

## Verification

- Regenerate posts for: Shakira, Tom Cruise, Jackie Chan, DC Curry, Laurent & Larry Bourgeois, plus 2–3 lesser-known subjects.
- Confirm spouse/parents fields are correct without any subject-specific code path being hit.
