# Correct profile links for fictional characters

## The problem, confirmed in the last run

The Profiles box searches the *character's* name, so for fictional subjects it grabbed whatever accounts happened to rank:

- Kenny McCormick → `instagram.com/kitty_monk_the_youtuber`, `facebook.com/LooperMoviesTV`, `x.com/Johnny2Cellos`, `tiktok.com/@kenny.vs.spenny`
- Enid Sinclair → `facebook.com/joseantonio.buzonpena.1`, `x.com/popmov_yt`, `tiktok.com/@popmov_yt` (only the Instagram, Emma Myers, was right)
- John Wick → official franchise accounts (correct, but by luck)

None of these belong to the character, the actor, or the show.

## What it should do instead

For a fictional subject, the Profiles box links to real accounts that actually exist:

1. **Live-action character** → the accounts of the actor who plays them (already detected as "Played By").
2. **Cartoon / animation / game / book character, or no known actor** → the official accounts of the show, film, franchise or its official website.
3. Nothing suitable found → the Profiles box is simply left out, rather than filled with strangers.

The box gets a one-line note under the heading so readers know whose accounts they are, e.g. "Emma Myers — the actress who plays Enid Sinclair" or "Official South Park accounts".

## Where the details come from (free first)

Order of lookup, exactly as asked — no paid search until the free options are exhausted:

1. **Free, already-fetched encyclopedia data.** The research step already resolves the character's entry, the actor and the franchise. The same free records carry official Instagram / X / Facebook / YouTube / TikTok handles and the official website for both the actor and the show. Reading those costs nothing.
2. **Free web snippets** for the actor or show name, if the encyclopedia record has no handles.
3. **Paid search — only if both free passes come back empty**, and always querying the actor's or the show's name, never the character's. Skipped entirely when the search account is out of credits.

## Safety check against random accounts

Every candidate account is checked against the actor's or show's name before it is published: the handle must plausibly match (name tokens, or the account is the official one named in the encyclopedia record). Accounts that don't match are discarded instead of shown — this is what stops `popmov_yt` or `LooperMoviesTV` style results.

## Technical notes

- `supabase/functions/generate-post/index.ts`
  - New helper `fictionalProfileLinks(subjectClass)`: pulls Wikidata social claims (P2003 Instagram, P2002 X, P2013 Facebook, P2397 YouTube, P7085 TikTok, P856 official website) for the actor entity (`portrayedBy`) first, then for the franchise/work entity; returns the set plus a `profilesOwner` label and whether it is actor- or show-owned.
  - In the socials block (~11287): when `subjectClass.isFictional`, skip the character-name Searlo/Google social scrape entirely; use `fictionalProfileLinks` first, then free scrape on the actor/show name, then Searlo on the actor/show name only if still empty and budget remains.
  - Handle-plausibility guard shared with the existing `platformDomains` validation, comparing handle tokens with actor/franchise name tokens.
  - Profiles section (~12852): render the owner note line, and add an "Official Site" tile when P856 is present.
- No template layout changes beyond the added note line and optional website tile.

## Verification

Re-generate the three fictional posts from the last run (Kenny McCormick, Enid Sinclair, John Wick) and confirm each Profiles box shows only actor or official show accounts, with zero paid search calls attributable to the profile step.
