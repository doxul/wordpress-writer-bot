# Fix wrongly renamed and wrongly "already exists" topics

## What the 12 skipped topics show

Every skip was "a post with this web address already exists". Only 3 of the 12 were genuine duplicates — the other 9 were skipped because the name-correction step changed the person's name (or an accent was dropped) before the check ran.

| Topic | Address it checked | Verdict |
|---|---|---|
| Mariel Hemingway's Net Worth | mariel-hemingway | correct — real duplicate |
| Bebe Roxa Net Worth | bebe-rexha | correct — real duplicate |
| Sidney Sweeney Net Worth | sydney-sweeney | correct — real duplicate |
| Avi Rothman Net Worth | david-rothman | wrong person |
| Charlie Barnett Comedian Net Worth | charles-barnett-comedian | nickname swapped for legal name |
| Jake Sully Net Worth | james-sully | nickname swapped |
| Mustaine Dave Mustaine Net Worth | mustaine-david-mustaine | nickname swapped (Dave to David) |
| Eva Longoria Longoria Net Worth | evan-longoria-longoria | wrong person (Eva to Evan) |
| Chris Rock Chris Net Worth | chris-rocks-chris | wrong (Rock to Rocks) |
| Janelle Monáe Net Worth | janelle-mon | accent cut the name short |
| Ciarán Hinds Net Worth | ciar-hinds | accent cut the name short |
| Emily Bronte Net Worth | emily-bront | accent cut the name short |

Three distinct causes:

1. **Nicknames treated as typos.** Charlie to Charles, Jake to James, Dave to David, and Avi to David all come from a word-similarity rule that is too loose.
2. **Trailing letters added.** Eva became Evan and Rock became Rocks — the rule allows an extra letter on the end, which turns one real name into a different one.
3. **Accents dropped instead of converted.** Accented letters are deleted rather than turned into their plain equivalents, so "Monáe" becomes "Mon", "Ciarán" becomes "Ciar", "Brontë" becomes "Bront". That happens both while reading the encyclopedia text and while building the web address, so these names get matched against posts that aren't theirs.

Three topics also arrive with a repeated surname ("Eva Longoria Longoria", "Chris Rock Chris", "Mustaine Dave Mustaine"), which makes the wrong-name matching more likely.

## The fix

1. **Only accept real spelling slips.** A word may be corrected only when it starts and ends with the same letter and is within a two-character difference — plus the existing allowance for dropping a possessive "'s" or trailing "s". This keeps Roxa to Rexha and Hemingways to Hemingway, and rejects Charlie to Charles, Jake to James, Dave to David, Avi to David, Eva to Evan and Rock to Rocks.
2. **Never swap in a different first name.** Refuse any replacement whose first letter differs from the word being replaced.
3. **Convert accents properly.** Turn accented letters into their plain equivalents (á to a, ë to e, ñ to n) before reading names out of the encyclopedia text and before building the web address, so Monáe, Ciarán and Brontë stay whole and match WordPress's own address.
4. **Tidy repeated name words** in a topic before anything else runs, so "Eva Longoria Longoria" is treated as "Eva Longoria" and "Chris Rock Chris" as "Chris Rock".
5. **Clear the bad remembered corrections** so the wrong renames don't come back from cache, and bump the cache version so anything stored under the old rules is ignored.
6. **Re-queue the 9 wrongly skipped topics** so they generate under their real names. The 3 genuine duplicates stay skipped.

## Technical notes

- `supabase/functions/generate-post/index.ts`
  - `resolveCanonicalNameVariant`: ASCII-fold (NFD + strip combining marks) before tokenising the Wikipedia lead so accented names tokenise as one word; tighten `closeVariant` to require matching first and last letters with Damerau-Levenshtein distance <= 2, and reject pure trailing-character additions; keep the existing possessive/plural trim path.
  - Add a repeated-word squash on the clean name part before `resolveCanonicalSubjectName` runs.
  - Bump `NAME_FIX_SOURCE` to `namefix-v3`.
- Slug parity — add accent folding to all three, keeping current apostrophe handling:
  - `slugify` in `supabase/functions/bulk-generate/index.ts`
  - `slugifyTopic` in `src/lib/slugify.ts`
  - `public.topic_slugify` via migration (explicit character translate; no new extension in `public`).
- Delete the incorrect `bio_facts` rows (`field = 'canonical_name'`) for Avi Rothman, Charlie Barnett Comedian, Jake Sully, Mustaine Dave Mustaine, Eva Longoria Longoria, Chris Rock Chris, Janelle Monáe, Ciarán Hinds, Emily Bronte.
- Redeploy `generate-post` and `bulk-generate` with a bumped `BUILD_TAG`.
- No prompt, template, or WordPress-format changes.

## Note on Jake Sully

Jake Sully is the Avatar character, so after the name fix he is handled by the existing fictional-character path (no invented net worth) rather than published as a real person.
