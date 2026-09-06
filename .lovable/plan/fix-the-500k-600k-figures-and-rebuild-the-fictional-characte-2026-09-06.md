# Fix the $500K/$600K figures and rebuild the fictional-character post

## Why Tom Cruise and Keanu Reeves are still wrong

Two separate things, both confirmed:

1. **The fix was written but never shipped.** The generator code in the project already contains the new logic (build tag `v2026-09-06-networth-from-research-fiction-v2`), but the live function is still running the older build — the last run (13:02) used the old path. So the improved figure logic never executed.
2. **The paid search provider is returning "payment required".** In that same run every paid search call came back `HTTP 402`, i.e. the search account is out of credits. With paid search dead, the money lookup returns nothing and the code drops to the six fixed values — which is exactly how $500K (Tom Cruise) and $600K (Keanu Reeves) appeared. No wrong figure was ever "found".

So the fix is: ship the new build, and make the figure work without paid search at all.

## What will change

**1. Ship and prove it**
- Deploy the generator, then re-run Tom Cruise and Keanu Reeves as single posts and report the figure plus where it came from.

**2. Free research first, paid search second**
- New order for every celebrity or figure:
  1. Read the figure out of the Google + Wikipedia research already gathered for the article (free), using the clean celebrity name.
  2. Only if that finds nothing, call the paid search lookup.
  3. Only if the paid lookup finds nothing or answers "payment required", fall back to the six fixed values.
- When paid search answers "payment required", say so loudly in the run log (`search credits exhausted`) instead of silently behaving as if nothing was found.
- The free pass takes the median of on-subject net-worth sentences and rejects clearly bogus values, so a real figure always beats a made-up one.
- No real person is ever rejected for a missing figure. Every post records where its figure came from (research / paid search / fixed list).


**3. Fictional characters: shorter article**
- After the "Net Worth in 2026" heading, drop every other section heading and its text (Early Life, Career, Personal Life, Assets Owned, and the rest).
- Keep the intro, the net-worth heading section, the YouTube video, and the FAQs. Nothing else.

**4. Fictional characters: useful fact box**
- Replace the current Character Type / Medium / Portrayed By / Created By rows with:
  Full Name (character), Appears In (franchise), First Appearance (year), Occupation in Story, Played By (actor), Actor's Net Worth.
- Rows that genuinely cannot be sourced are dropped rather than shown as "Unknown".
- The heading figure for a character becomes the **real actor's** net worth, clearly labelled as the actor's, not the character's.
- The character's own money, family, height and birth details are never shown.

## Verification

- Report per topic (Tom Cruise, Keanu Reeves, John Wick): figure, its source, fictional yes/no, and the fact box rows.
- Expected: real sourced figures for Cruise and Reeves (never $500K/$600K), John Wick as a short character post with a six-row character box and Keanu Reeves' net worth as the heading figure.
- The two already-published posts get regenerated in place on your go-ahead.
- Paid search credits per post stay at or below the current level (every added source is free).

## Technical notes

- `supabase/functions/generate-post/index.ts`: deploy the current build; reorder the figure pipeline so `getResearchBlock()` + `extractNetWorthFromResearchText` (`~7088`) runs **first**, then `extractNetWorthFromTopic` / `generateWithSearlo` (paid), then `pickFallbackNetWorth` (`~7020`); surface `402` from `searloWebSearch` as an explicit `search_credits_exhausted` flag and skip further paid calls for that post; extend `classifySubject`/`SubjectClass` with `firstAppearance` and `occupationInStory`, and resolve the actor's net worth via the same free-first path for `portrayedBy`; rewrite the fictional `glanceRowsRaw` branch (`~12219`) to the six agreed rows with empty-row pruning; in the fictional branch skip section generation past the net-worth heading while keeping intro, YouTube and `section2` (FAQ) in the block emission (`~12334`, `~12437`).
- Bump `BUILD_TAG` and redeploy `generate-post`; `bulk-generate` unchanged.
