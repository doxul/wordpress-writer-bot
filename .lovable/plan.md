# Fix wrongly renamed and wrongly "already exists" topics

## What went wrong

All six topics were skipped because the run decided a post with the same web address already existed. Two of those were genuine duplicates; four were not — the name-correction step changed the person's name before the check ran.

Confirmed from the stored name-correction cache:

| Topic | Changed to | Verdict |
|---|---|---|
| Mariel Hemingway's Net Worth | Mariel Hemingway | correct — real duplicate |
| Bebe Roxa Net Worth | Bebe Rexha | correct — real duplicate |
| Avi Rothman Net Worth | David Rothman | wrong person |
| Charlie Barnett Comedian Net Worth | Charles Barnett Comedian | wrong — nickname swapped for legal name |
| Jake Sully Net Worth | James Sully | wrong — nickname swapped |
| Janelle Monáe Net Worth | Janelle Mon | wrong — accent cut the name short |

Two separate causes:

1. The typo-fixer treats short nicknames as misspellings, so Charlie becomes Charles and Jake becomes James. Avi becoming David comes from the same loose word-matching rule.
2. Accented letters are dropped instead of converted, so "Monáe" becomes "Mon" both in the name fix and in the web-address used for the duplicate check ("janelle-mon-net-worth" instead of "janelle-monae-net-worth").

## The fix

1. **Tighten the name fixer.** Only accept a word replacement when it is a genuine spelling slip: same first letter, same last letter, and a single-character difference for short words. This rejects Charlie→Charles, Jake→James and Avi→David while still accepting Roxa→Rexha and Hemingways→Hemingway.
2. **Handle accents properly.** Convert accented letters to their plain equivalents (á→a, é→e, ñ→n…) before reading names out of the encyclopedia text and before building the web address. "Janelle Monáe" then stays intact and matches WordPress's own address, so it is no longer mistaken for an existing post.
3. **Never rename across a different first name.** Add a guard so the first name can only be corrected by a near-identical spelling, never replaced by an unrelated name found on a similar page.
4. **Clear the bad remembered corrections** so the four wrong renames don't come back from cache, and bump the cache version so any other bad entries stored under the old rules are ignored.
5. **Re-check the four wrongly skipped topics** after the fix, so they generate under their real names.

## Technical notes

- `supabase/functions/generate-post/index.ts`
  - `resolveCanonicalNameVariant`: add an ASCII-folding step (NFD + strip combining marks) before tokenising the Wikipedia lead, so "Monáe" tokenises as one word; tighten `closeVariant` (equal first and last letter, distance 1 for words ≤ 6 chars, distance ≤ 2 only for longer words); refuse a replacement whose first letter differs from the source word.
  - Bump `NAME_FIX_SOURCE` to `namefix-v3` so old cached decisions are ignored.
- Slug parity (accent folding added to all three, keeping current apostrophe handling):
  - `slugify` in `supabase/functions/bulk-generate/index.ts`
  - `slugifyTopic` in `src/lib/slugify.ts`
  - `public.topic_slugify` via migration (`unaccent`-style translate or explicit character map; no extension added to `public`).
- Delete the four incorrect `bio_facts` rows (`field = 'canonical_name'`) for Avi Rothman, Charlie Barnett Comedian, Jake Sully, Janelle Monáe.
- Redeploy `generate-post` and `bulk-generate` with a bumped `BUILD_TAG`.
- No prompt, template, or WordPress-format changes.

## Note on Jake Sully

Jake Sully is the Avatar character, so even with the name fix he will be handled by the existing fictional-character path (no invented net worth) rather than published as a real person.
