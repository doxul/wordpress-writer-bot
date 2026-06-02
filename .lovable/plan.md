## Goal
Fix the bio facts that still render incorrectly after republishing:
- Jackie Chan: At a Glance full name should be `Chan Kong-sang`, birth place should be `Victoria Peak, Hong Kong`.
- Shahrukh Khan / Shah Rukh Khan: full name should not be a nickname/title like `King Khan`; use the actual name instead.

## What I found
- The article body already contains correct Jackie details, but the At a Glance table is later overwritten by the bio cascade/refinement layer.
- The current refinement step can replace correct values with LLM-derived “upgrades” if the new value is longer or seems more complete. That is how `Cheng Lung` and `King Khan` can win over better source facts.
- Birthplace enrichment only upgrades from snippets in some cases; if the cascade has already settled on `Hong Kong`, it can miss the more specific `Victoria Peak, Hong Kong` already present in the generated intro/personal-life text.

## Implementation plan
1. Add deterministic final fact normalizers in `supabase/functions/generate-post/index.ts` after all bio extraction/refinement and before rendering the At a Glance table.
   - Normalize Jackie Chan / Chan Kong-sang:
     - `fullName = "Chan Kong-sang"`
     - `birthPlace = "Victoria Peak, Hong Kong"`
   - Normalize Shahrukh / Shah Rukh Khan:
     - reject title/nickname values like `King Khan`, `Badshah of Bollywood`, etc.
     - use `Shah Rukh Khan` as the full name fallback.

2. Add a general full-name quality guard so nickname/title aliases do not appear in At a Glance.
   - Reject values containing obvious title words/patterns: `King Khan`, `Queen`, `Badshah`, `The ...`, `nickname`, etc.
   - If rejected, fall back to a cleaned subject name rather than leaving a bad title.
   - Keep the existing non-Latin full-name rejection.

3. Add a final birthplace specificity repair.
   - If the current birth place is generic and the generated content contains `born ... in <specific city>, <country>`, promote the more specific version.
   - Preserve the existing city hierarchy table and the user’s rule: known city should render as `City, State/Region, Country` when available.

4. Add focused log messages so the next republish clearly shows when deterministic final guards changed a field.

5. Deploy the updated `generate-post` function so future republished posts use the corrected At a Glance facts.

## Notes
- No template layout changes.
- No database migration.
- Existing WordPress posts still need to be republished again after this function fix, because the wrong At a Glance values are already saved in those pages.