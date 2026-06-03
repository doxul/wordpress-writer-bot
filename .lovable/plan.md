## Goal
- Stop applying the `$500k – $1 Million` fallback to well-known people.
- When fallback is genuinely needed, pick exactly one of six fixed values: `$500K`, `$600K`, `$700K`, `$800K`, `$900K`, `$1 Million`.
- Fix At a Glance Full Name and Birth Place by doing a proper public-data lookup per subject — no hard-coded names like “Jackie Chan = Chan Kong-sang”.

## Root cause
1. The evidence-based net-worth path only runs when `useResearch=true`. When it is off (or returns thin evidence), the code falls back to the fixed unknown range for everyone, including Tom Cruise / Jackie Chan / Shah Rukh Khan.
2. Full Name / Birth Place in the At a Glance table come from the bio cascade. For famous subjects the cascade currently lets weak signals (LLM-derived nicknames like “King Khan”, page label echoes like “Jackie Chan”, or generic country-only values like “Hong Kong”) win because:
   - It treats any non-empty value as “done” instead of checking whether it is the canonical legal/birth name.
   - It does not always re-query Wikipedia/Wikidata specifically for `birth name` (P1477) and `place of birth` (P19) when the current value looks like a stage name, nickname, or country-only.

No subject-specific hard-coding will be used.

## Implementation plan

1. Net Worth fallback rules
   - Remove the single `$500k – $1 Million` string. Replace with a pool: `["$500K","$600K","$700K","$800K","$900K","$1 Million"]`.
   - Pick deterministically per subject (hash of normalized topic name → index) so the same person always gets the same fallback value.
   - Append `(Estimated)` exactly once in the At a Glance row, as today.
   - Strip any old `$500k – $1 Million` text patterns from generated copy and inject the chosen fixed value into the article/intro/section prompts (same mechanism already used for confirmed figures).

2. Always run the evidence lookup for net-worth articles
   - For Net Worth template generation, force the Searlo + trusted-source extractor to run regardless of the `useResearch` flag from the UI/job.
   - Keep Searlo as the only web-search provider (project memory).
   - Only use the six-value fallback when the extractor returns no on-subject figure from trusted sources after retries (i.e. the person is genuinely not well-known or no public net worth exists).

3. Public-data lookup for Full Name (no hard-coding)
   - During the bio cascade, after the existing Wikipedia + Wikidata pull, add a “canonical name resolver” step:
     - Prefer Wikidata property `P1477` (birth name).
     - If `P1477` is non-Latin, romanize via Wikidata aliases / Wikipedia summary first line `"<Romanized Name> ... born ..."`.
     - If `P1477` is missing, parse the Wikipedia infobox `Born` row for the birth/legal name.
     - Cross-check against Bing/DDG/Yahoo + Searlo snippets for `"<topic> birth name"` / `"<topic> real name"` / `"<topic> full name"` and accept a value only when at least two independent sources agree.
   - Quality guard (generic, not per-person):
     - Reject values that are only a title/nickname pattern (single-word honorifics, `King X`, `The X`, `Sir`, `Dame`, `Sultan`, etc.) when a stronger source produced a multi-word legal name.
     - Reject values equal to the page title / topic when a `P1477` / infobox birth name exists.
     - Keep the existing non-Latin guard and topic-derived last-resort fallback.

4. Public-data lookup for Birth Place (no hard-coding)
   - Use Wikidata `P19` (place of birth) and follow `P131` (located in administrative entity) one level up to build `City, Region/State, Country` automatically.
   - If `P19` is missing or returns only a country, parse the Wikipedia infobox `Born` row for the explicit city, then enrich with country via the existing CITY_HIERARCHY/COUNTRY_TABLE.
   - As a tiebreaker, scan the already-generated article body for `born ... in <City>, <Country>` and promote a more specific value when the current one is country-only (this generic repair already exists; keep it but drive it from the new resolver).

5. Apply guards at the very end of bio assembly
   - Run the canonical-name and birth-place resolvers as the final step before building the At a Glance rows so nothing downstream can overwrite them.
   - Add focused log lines (`Bio resolver: fullName "<old>" → "<new>" via <source>`) for traceability.

6. Deploy and verify
   - Bump `BUILD_TAG` on `generate-post` and redeploy.
   - Regenerate (republish) the affected URLs (Tom Cruise, Jackie Chan, Shah Rukh Khan, Mamoudou Athie) and inspect the live At a Glance table + net worth box before declaring fixed.

## Notes
- No template layout changes.
- No database migration.
- No subject-specific names in code.
- Existing WordPress posts must be republished after the fix to replace the saved HTML.