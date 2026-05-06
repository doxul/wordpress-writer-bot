## Why parents = "Kevin Gates" on the Dreka Gates post

Sequence of events in `supabase/functions/generate-post/index.ts`:

1. **Step-5 / refinement** (lines ~3050–3140) correctly fills `spouse = "Kevin Gates"` and validates `parents` with `looksLikePersonName` + status-phrase guards. At this point parents is `Unknown`.
2. **Final safety net** (lines 3489–3510) re-checks spouse/parents/children against the subject's name and against status phrases. Still clean.
3. **Body-mining last-resort fallback** (lines 3682–3768) runs **AFTER** the safety net. Because `parents` is still "Unknown", it:
   - Strips HTML from the article body (which mentions "Kevin Gates" repeatedly — he's the husband and the article's main other character).
   - Runs `extractSearloSnippets` regexes on that body. The parents regex `\b(?:son|daughter)\s+of\s+([A-Z][...])` or `\bparents?\s+(?:are|were|include)\s+...` matches a sentence like *"daughter of [random person] and Kevin Gates' wife..."* or similar, and returns `Kevin Gates`.
   - Calls `filterSelfFromList` (which only strips the **subject** "Dreka Gates"), so "Kevin Gates" passes through.
   - Writes it to `bioData.parents`. **No status-phrase / person-name / cross-field validation runs after body-mining.**

Children stays `Unknown` because the article never states a child's name in a regex-matchable shape, and Mistral correctly returns `Unknown` (they have a son, but the article body apparently doesn't mention his name).

## Fix (single file: `supabase/functions/generate-post/index.ts`)

1. **Add a `crossContaminates(field, value, bioData)` helper** that returns true when:
   - `field === 'parents'` and the proposed value matches (case-insensitive token overlap ≥ 80%, reusing `isSelfName` logic) any of: `bioData.spouse`, `bioData.children`.
   - `field === 'children'` and the value matches `bioData.spouse` or `bioData.parents`.
   - `field === 'spouse'` and the value matches `bioData.parents` or `bioData.children`.

2. **Re-apply all three validators after every body-mining write** (loops at ~3711–3720 regex pass and ~3747–3756 Mistral pass). Wrap the assignment in a check:
   ```ts
   if (
     looksLikeStatusPhrase(v) ||
     ((k === 'spouse' || k === 'parents') && !looksLikePersonName(v)) ||
     crossContaminates(k, v, bioData)
   ) {
     console.log(`Bio: rejected body-mined ${k} value="${v}" reason=invalid/cross-contam subject="${bioSearchName}"`);
     continue;
   }
   ```

3. **Tighten the parents regexes in `extractSearloSnippets`** (~lines 2740–2760) so they don't match when the body is the article body (which uses possessive/spouse phrasing). Specifically:
   - Require the captured value to be ≥ 2 tokens AND not a single capitalised pair already known as the spouse. Easiest: pass an optional `knownSpouse` arg (or, after extraction, do the cross-field check from step 1).
   - Reject matches where the surrounding context (±40 chars) contains `wife|husband|spouse|married|partner` — that's almost certainly the spouse, not a parent.

4. **Strengthen the body-mining Mistral system prompt** (line 3737): append the same rule already used elsewhere — *"`parents` must be the subject's mother/father, never their spouse, partner, or child. `children` must be the subject's son/daughter, never their spouse or parent. If the article does not explicitly identify a parent's name (e.g. 'son of X', 'born to X and Y'), return `\"Unknown\"`."*

5. **Move the existing final safety net (3489–3510) to run AFTER body-mining**, OR duplicate it. Cleanest: extract it into a `validateFamilyFields(bioData, subject)` function and call it (a) after the existing pre-body-mine spot and (b) once more right after the body-mining block exits.

6. **Logging**: every reject in body-mining logs `Bio: rejected body-mined <field> value="..." reason=<status|non-name|cross-contam:<otherField>>`.

## Expected behaviour after the fix

For Dreka Gates:
- Body-mining proposes `parents = "Kevin Gates"`.
- `crossContaminates('parents', 'Kevin Gates', bioData)` returns true because `bioData.spouse === "Kevin Gates"`.
- Value is rejected, log line emitted, `parents` stays `Unknown`.
- `children` remains `Unknown` (no fix can invent a name; this is correct behaviour given the article body).

No regression for posts where parents and spouse are genuinely different people, since the cross-field check only fires on actual name overlap.

## Out of scope
Templates, UI, DB schema, other edge functions, attempting to source the child's name from new APIs.

## Validation
Regenerate Dreka Gates with `skip_duplicate_check=true`. Expect log:
`Bio: rejected body-mined parents value="Kevin Gates" reason=cross-contam:spouse subject="dreka gates"`
and the rendered Parents row showing `Unknown`. Spot-check Kevin Gates / Tom Cruise / a profile with known parents (e.g. Bill Gates → William H. Gates Sr., Mary Maxwell Gates) to confirm no regression.
