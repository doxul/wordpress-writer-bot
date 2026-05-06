I checked the live Dreka Gates post, the generated database record, and the current `generate-post` biography extraction code.

What is happening:
- The current live article was regenerated after the previous fixes, so the old “Legally Married to Another” value is gone.
- Spouse is now showing `Kentrell DeSean Gaulden` because the system refined Kevin Gates into his legal name. That is technically the same person, but for article readability it should display the stage/public name `Kevin Gates` when the source query/person is commonly known that way.
- Parents is still showing `Kevin Gates` because the cross-field validator only runs after the article body-mining fallback. The incorrect parent value is entering earlier through the cascade/refinement merge, and the earlier final safety pass only checks “is this a person name?” — it does not yet check “is this already the spouse/children value?”
- Children is `Unknown` because the stricter validation only accepts simple numbers or simple name lists. It rejects valid formats like `2 (Islah Koren Gates, Khaza Kamil Gates)` in some paths, and the source query is also too Kevin-centric (`father of/mother of`) rather than Dreka-centric (`Dreka Gates kids/children`).

Plan to fix it:

1. Add one shared family-field sanitizer used everywhere before the At-a-Glance table is rendered
   - Validate `spouse`, `parents`, and `children` in one final pass after all sources, refinement, regex fallback, socials, and body-mining are complete.
   - Prevent overlap across roles, including alias overlap such as `Kevin Gates` vs `Kentrell DeSean Gaulden` where possible.
   - If the same person appears as both spouse and parents, keep spouse and clear parents.
   - If a parent/child value contains spouse terminology or the spouse name, clear it.

2. Fix spouse display-name handling
   - Prefer the public/stage name from snippets/search evidence when the legal name is only a refinement of the same person.
   - For Dreka Gates specifically this means displaying `Kevin Gates`, not `Kentrell DeSean Gaulden`, when both refer to the spouse.
   - More generally, avoid replacing a known/public spouse name with a legal name unless the legal name is the only sourced value.

3. Fix children validation and extraction
   - Accept children formats like:
     - `2`
     - `2 (Islah Koren Gates, Khaza Kamil Gates)`
     - `Islah Koren Gates, Khaza Kamil Gates`
   - Update targeted children search to include `kids`, `children names`, and spouse/family wording, not only `father of OR mother of`.
   - Add validation so children are not cleared just because names are inside parentheses.

4. Add cross-field validation earlier in the merge/refinement pipeline
   - Apply the family sanitizer immediately after:
     - Google/Bing/DDG/Wiki/Searlo cascade merge
     - Mistral snippet fill
     - Mistral refinement
     - Perplexity structured extraction merge
   - This prevents bad values from becoming “locked in” before later fallbacks run.

5. Add targeted debug logging
   - Log source labels for spouse/children/parents and any field cleared due to cross-role contamination.
   - This will make future issues obvious: e.g. `parents=Kevin Gates rejected because matches spouse alias`.

6. Deploy and verify
   - Deploy the updated `generate-post` backend function.
   - Regenerate the Dreka Gates article with duplicate skipping enabled.
   - Expected result:
     - Spouse: `Kevin Gates`
     - Children: `2 (Islah Koren Gates, Khaza Kamil Gates)` or at minimum `Islah Koren Gates, Khaza Kamil Gates`
     - Parents: `Unknown` unless a reliable source explicitly gives Dreka’s actual parents.

Files expected to change:
- `supabase/functions/generate-post/index.ts`
- `.lovable/plan.md` if the project plan file is being kept in sync