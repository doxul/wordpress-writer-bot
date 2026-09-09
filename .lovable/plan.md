# Make the name check identical everywhere (new topics + the rest of the 10,521 run)

## Short answer to your question

Partly, today. What I checked:

- The paused big run (1,827 of 10,521 done) has duplicate checking switched ON, and every remaining topic goes through the same writer, so the checks below apply to all 8,694 topics still to come as well as any topic you add later.
- The writer already does: spelling fix against the encyclopedia, then a paid search that maps a wrong name to the real celebrity ("Gal Bardot" -> "Gal Gadot"), then re-runs the duplicate check on the corrected name before publishing.
- Three gaps mean it is **not yet identical** to the audit that scanned your 89k posts:
  1. The audit got a stricter accept/reject filter (rejects film/show/game titles, surname-only suggestions, self-matches). The writer never got that filter, so it can still accept a junk correction.
  2. The audit uses the faster/cheaper search provider (LiteScrape, Searlo as backup). The writer still uses Searlo only.
  3. The 86k name decisions the audit already paid for are stored, but the writer looks in a different drawer, so it pays again for names the audit already resolved.

## The fix

1. **Same accept/reject rules in the writer.** Move the audit's filter into the writer so a correction is only accepted when it is a real 2–4 word person name, shares a word with the typed name, is not the same name reordered, is not just a surname, and is not a film/show/game/album title.
2. **Same search provider order.** Writer tries LiteScrape first, Searlo as fallback — same as the audit. Cheaper and faster, no change to what gets accepted.
3. **One shared memory of names.** The writer reads the audit's remembered decisions before spending anything, and writes its own decisions into the same place. So the 86k names already checked are free forever, and a name checked while writing is reused by future audits.
4. **Duplicate check on both the typed and the corrected name**, matching the audit's grouping rules (word order, repeated words, nickname/plural/possessive, accent folding) so "Sidney Sweeney" is caught against "Sydney Sweeney" whichever way it is typed.
5. **Then resume the big run from 1,827** so the remaining 8,694 topics use the upgraded check.

Result: any topic you add in the future, and every remaining topic in the run, is corrected to the real person or skipped as an existing post using exactly the rules that produced your audit CSV.

## What stays untouched

- Prompts, templates, article layout, At A Glance, images, WordPress formatting.
- Report-only audit: nothing on the site is renamed or deleted by this.
- The 3 genuine-duplicate style skips keep behaving as skips.

## Technical notes

- `supabase/functions/generate-post/index.ts`
  - Port `acceptSuggestion()` from `name-audit/index.ts` into a shared local helper and gate `resolveSubjectIdentity()`'s winner on it before the Wikipedia person confirmation.
  - Add LiteScrape-first search in `resolveSubjectIdentity` (`LITESCRAPE_API_KEY`, same endpoint/params as the audit), falling back to `searloBuyQuery`; LiteScrape calls stay outside the per-post Searlo budget.
  - Cache read/write: keep `namefix:<key>` under `NAME_FIX_SOURCE`, and additionally read `nameaudit:<normalised key>` (audit's `NAME_CACHE_SOURCE`) as a free pre-check; write accepted corrections to both keys.
  - Bump `BUILD_TAG`.
- `supabase/functions/bulk-generate/index.ts`: extend `slugVariants` with the audit's repeated-word collapse + token-reorder keys so the corrected-name recheck (L948-975) and the pre-publish guard use the same grouping; keep skip-report fields (`corrected`, `matchedSlug`, `wpPostId`) as they are.
- Deploy both functions, then set job `988d5ba4-867f-477d-a12f-17dd1cad47aa` back to pending at index 1827 and invoke it.
- Verification: dry probes on "Gal Bardot", "Eddie Glanville", "Sidney Sweeney", "Timecop" (must be rejected), then 10 live topics reviewed in the run history before letting it run on.
