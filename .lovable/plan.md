# Fix wrong gender and invented details in net worth articles

## What went wrong on the Pepi Sonuga post

Two separate problems, both confirmed:

1. **Wrong pronouns.** The quick fact lookup that runs *before* the writing step collects birth date, birth place, nationality and profession — but not gender. So the writer was never told Pepi Sonuga is a woman and defaulted to "he/his". The correct value (Female) is only fetched later, for the "At A Glance" box, which is why the box says Female while the article says "he".

2. **Invented biography.** Very little was known about her at writing time (no notable roles were passed in), so the writer filled the gaps: financial struggles, working multiple jobs, US college, "indie cinema / MUBI credits", "assets limited to basic necessities". None of that came from a source.

## The fix

**Tell the writer the gender up front**
- Add gender to the fast fact lookup (Wikidata property for sex/gender) and include it in the strict facts sent to every writing call, together with an explicit rule: use she/her (or he/him) throughout, never the other set.

**Add known works so there is less to invent**
- Also pull the subject's notable works/roles (up to 3) in the same lookup and list them as strict facts, so early-career and career sections have real anchors.

**Safety net after writing**
- After the text comes back, and after the full biography cascade has resolved gender (the authoritative source), run a deterministic pronoun repair on the intro, main article, second section and FAQ: if the known gender is Female and the text uses he/his/him/himself for the subject, swap them (and the reverse for Male). Only applied when the wrong-gender pronouns clearly dominate, so a sentence about a spouse or parent of the other gender is not mangled.

**Reduce invention where nothing is known**
- Extend the existing strict-facts rule so unverified life details (schooling, hardship stories, property, vehicles, specific credits) must be omitted or stated as not publicly documented, rather than guessed.

**Then**
- Redeploy, regenerate the Pepi Sonuga article and republish it, and spot-check that the pronouns and the At A Glance box agree.

## Technical detail

- `supabase/functions/generate-post/index.ts`:
  - `fetchFastFacts` (L~6240-6346): add `P21` (fast QID map Q6581072 → Female, Q6581097 → Male) and `P800` notable works, resolved through the existing `wbgetentities` label batch; return `gender` and `knownFor`.
  - `factLines` (L~6355-6363): add `- Gender: …` + `- Known for: …`; append the pronoun rule and the no-invention clause to `strictFactsBlock` (this is the shared suffix, not a locked template).
  - New helper `enforcePronouns(text, gender)`; applied to `introSectionContent`, `articleContent`, `section2Content` and the FAQ text after `bioData.gender` is known (bio cascade result preferred, fast facts as fallback).
  - Bump `BUILD_TAG`, deploy `generate-post`.

No template layout, prompt template, or Searlo/credit changes — the gender and notable-works lookups are free Wikidata calls inside the existing request.
