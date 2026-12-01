# Cleaner topic lists: remove off-niche, broken and dated keywords

## What changes for you
When you paste bulk topics in the Topics tab, after the existing "already published" and "duplicate in this list" checks, every remaining keyword goes through a new quality check. Instead of adding straight away, you see a review screen:

- **Keep** (green) — good, on-niche keywords, ready to add.
- **Fixed** (blue) — small mistakes corrected automatically, showing old → new (e.g. "gifs for mom 2025" → "gifts for mom").
- **Removed** (red) — with a short reason: off-niche, nonsense, local/store-only, news headline, game/in-game item, too short, duplicate after fixing.

You can tick any removed one back in, or untick a kept one, then press **Add selected**. Removed keywords can be downloaded as a CSV. Nothing is added or deleted without that click.

## Site niche
Each website gets a **Niche** setting (e.g. QTPie = "gifts"), with an optional short description and a few example "always fine" words. If a site has no niche set, the app suggests one from that site's published post titles and asks you to confirm it once.

## Rules (in order)
1. **Free cleanup, no AI**
   - Remove years and dates: 2020–2030, "2025/2026", months with years, "this year", "new for 2026" → keyword kept without the date if the rest still makes sense.
   - Lowercase, trim, collapse spaces, strip stray symbols, emojis, quotes, trailing "?" and numbering ("1.", "#3").
   - Fix common typos with a built-in list (gifs→gifts, girfriend→girlfriend, aniversary→anniversary, valentine's spelling, etc.).
   - Drop exact/near duplicates created by the cleanup, and keywords under 2 real words or over ~12 words.
   - Drop obvious junk: URLs, emails, phone numbers, prices only, repeated words ("gifts gifts for mom"), non-English gibberish.
2. **AI check (cheap model, in groups of ~100)**
   For each keyword the AI answers: on-niche yes/no, makes sense yes/no, a corrected version if it has grammar/spelling issues, and a one-word reason. For gift sites it also flags topics Amazon cannot fill (news headlines, local delivery, in-game items, single brand stores) — the exact kinds that were skipped in the last test run.
   - Corrected versions must keep the same meaning; if a fix changes the meaning, the original is removed instead of rewritten.
   - Unclear AI answers mean "keep, flagged for review", never silently removed.
3. **Final dedupe** of fixed keywords against the site's published posts and the existing topic list, so a fix can't create a duplicate.

## Existing topic lists
A new **Clean up topics** button per website runs the same check on topics already in the list (e.g. QTPie's remaining keywords) and shows the same review screen before anything is removed.

## Technical details
- New column `websites.niche` (+ `niche_notes`) via migration; edited in site settings.
- New edge function `topic-quality`: rule pass in tested local helper `topic-rules.ts` (date stripping, typo map, junk filters, word limits), then AI pass via the Lovable AI Gateway with batched JSON output; returns `{original, cleaned, verdict: keep|fixed|removed, reason}` per line.
- `Topics.tsx`: after slug dedupe, call `topic-quality`, show a review dialog with three tabs and checkboxes; `addTopicsBulk` only receives the approved list. Large pastes are processed in chunks with a progress bar.
- Tests: date removal, typo fixes, junk/word-count rules, meaning-preserving fix fallback, and dedupe after cleaning.
- Bulk generation, templates and the slug duplicate logic stay unchanged.

## Optional ideas
- Remember keywords you manually put back so the AI stops removing similar ones for that site.
- Per-site "banned words" list.
