# Fix character photos, John Wick's actor rows, and Tom Cruise's marriage years

## What the stored run data shows (verified)

**John Wick and Kenny McCormick have no photo at all.** Both rows have an empty image and `chosen_tier: "none"`, `empty_reason: "all_rejected_text"`. The recorded rejection reasons are the cause: every candidate was thrown out *because* it is a character image. Examples from John Wick's diagnostics:

- "This is a movie promotional poster/still of the fictional character John Wick, not a candid or press photo of a real person."
- "This is a promotional poster/still from a movie, not a candid or public appearance photo."

So the photo checker is doing exactly what it was told — demand a candid/press photo of a real person — and for a character no such photo exists. Kenny McCormick (cartoon) fails the same way plus text rejections, since cartoon art usually carries logos/titles.

**John Wick's "Played By" says "Canadian".** The name is pulled with a text pattern that grabs the first capitalised words after "portrayed by" — the source sentence reads "portrayed by Canadian actor Keanu Reeves", so it captured the nationality instead of the name.

**John Wick's "Actor's Net Worth" says $356.01 Thousand.** The actor's figure is read out of the research gathered for *John Wick*, not for Keanu Reeves, so it picked up an unrelated small amount. Nothing checks that the figure is plausible for a well-known actor.

**Tom Cruise's Spouse row has no years.** The stored value is `Mimi Rogers, Nicole Kidman` sourced from the AI refine step — the dated encyclopedia marriage records (which exist, all three marriages) were replaced by that plain list, and Katie Holmes was dropped.

## The fix

**1. Character photos: allow stills and character art**
- When the subject is a fictional character, switch the photo check into character mode: film stills, promotional stills, posters and cartoon/illustrated artwork of the character are acceptable, and the picture may show the actor in the role.
- Keep the quality bars that still make sense: landscape, high enough resolution, no heavy text slab or watermark covering the image, no collage of many small frames. Titles printed on a poster no longer disqualify it on their own.
- Identity check becomes "is this the character (or the actor in that role)?" instead of "is this a candid photo of a real person".
- If the strict pass still ends with nothing, the wider pass runs before giving up, so a character post is not published image-less.

**2. "Played By" gets the actor's actual name**
- Prefer the encyclopedia's structured performer record; only fall back to the sentence pattern.
- The pattern skips filler words before the name (Canadian, American, British, actor, actress, voiced, etc.) and rejects a value that is a nationality or job word rather than a person's name.
- If no trustworthy name is found, the row is dropped rather than showing something wrong.

**3. "Actor's Net Worth" is looked up for the actor**
- Look the figure up against the actor's own name (free research on that name first, paid search only if that finds nothing), never out of the character's research text.
- Sanity floor: reject a "thousand"-scale figure for a working screen actor and any figure whose sentence doesn't name the actor. Unverifiable means the row is dropped, not guessed.
- The row is labelled clearly as the actor's figure, as now.

**4. Spouse row shows marriage years**
- Format: `Mimi Rogers (m. 1990–1999)`, `Nicole Kidman (m. 1990–2001)`, and a current marriage as `Name (m. 2006–present)`.
- The dated structured records win: the AI refine step may no longer replace a dated spouse list with an undated one, and may not drop names from it.
- When only bare names are available, marriage years are looked up from the free encyclopedia infobox and added; a name with genuinely no dates still shows, just without years.

## Verification

Re-run John Wick, Kenny McCormick and Tom Cruise as single posts and report:
- both characters have an image, with its tier and dimensions;
- John Wick's Played By = Keanu Reeves and Actor's Net Worth a plausible figure (or the row dropped), with the source logged;
- Tom Cruise's Spouse row listing all three marriages with years.

The three already-published posts are left as they are, per your choice — the fix applies to the next run.

## Out of scope

Templates, layout, prompts, the paid-search cascade order, and the net-worth pipeline for real people stay as they are. No AI-generated images and no media uploads — hot-linking only.

## Technical notes

`supabase/functions/generate-post/index.ts` only:
- `searchFeaturedImage` — add a `fictional` mode flag: relax the text/poster/still hard rejects, keep landscape + resolution + watermark/collage rejects, pass a character-aware vision prompt, and always run Pass D when the strict pass yields no winner.
- `classifySubject` (~4671) — prefer Wikidata `P175` performer over the lead-sentence regex; add a filler-word skip and a nationality/occupation blocklist to the regex; drop `portrayedBy` when it fails a person-name shape test.
- Actor figure block (~7179) — resolve via a dedicated actor-scoped research/lookup path instead of the character's `getResearchBlock()`; add a magnitude floor and an actor-name-in-sentence requirement; extend `isJunkFigure` accordingly.
- Spouse: keep the Wikidata `P26` `(m. YYYY–YYYY)` output as authoritative through the scrub/refine validators (do not let `searlo-mistral-refine` overwrite a dated value or shorten the list); add a free year-backfill from the Wikipedia infobox when only names exist; render "present" for open-ended marriages in `formatSpouseDisplay` (~12264).
- Bump `BUILD_TAG` and redeploy `generate-post`.
