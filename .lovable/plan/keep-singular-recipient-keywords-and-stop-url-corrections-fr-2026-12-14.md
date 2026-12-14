# Keep singular recipient keywords and stop URL corrections from blocking uploads

## What I found

- The app currently does the opposite of what you want: it turns every uploaded keyword into its plural form and renames matching posts on the site to plural.
- Today between 16:21 and 16:27 UTC this renamed 45 QTPie Gifts URLs from singular to plural (for example `gifts-for-your-dad` → `gifts-for-your-dads`, `gifts-for-big-sister` → `gifts-for-big-sisters`). Two more were renamed by a bulk run on 7 Dec. All 47 are in URL Change History.
- No failed correction is recorded and the logs I can read do not contain the error text, so I can't confirm the exact message you saw. What the code shows: one URL correction that fails (slow WordPress reply, refused request, post not found) stops the whole upload and adds none of the keywords.

## Changes

1. **Singular wins**
   - Uploaded `gifts for plumbers`, site has `gifts for plumber`: keep the existing post and URL untouched, skip the keyword as a duplicate. No WordPress change.
   - Uploaded `gifts for plumber`, site has `gifts for plumbers`: skip the keyword, rename the existing post's URL to `gifts-for-plumber`, and let RankMath redirect the old URL. Recorded in URL Change History.
   - Neither exists: the keyword is saved in singular form (`gifts for plumbers` is stored as `gifts for plumber`).
   - Same rule in Topics (with and without the AI check), in the Bulk Generate start form, and in the bulk run's duplicate checks.
   - Unchanged: which words count (professions and relationships such as dad, mom, sister, plumber, teacher), the protection for names, ages and quantities, and biography sites being excluded. Article content and templates are never touched.

2. **A failed URL correction no longer blocks the upload**
   - If one rename fails, that keyword is still skipped as a duplicate, the failure and its reason are saved in URL Change History, and the rest of the list continues and is added.
   - The end-of-upload summary states how many URL changes succeeded and how many failed, with the real reason.
   - A "Retry" control on failed rows in URL Change History.

3. **Put back the 47 URLs that were renamed to plural**
   - Rename each back to its original singular URL using the saved backup, slug only, with the same read-back check as before.
   - Do one first and confirm that both the singular URL opens and the plural URL redirects to it without a redirect loop (RankMath created a singular → plural redirect today that must not fight the new one). Only then do the remaining 46.
   - Each reversal appears in URL Change History.

4. **Saved topics**
   - Topics the app stored in plural form today for QTPie that are not yet published are renamed to singular, removing any that become duplicates of an existing singular topic.

## Technical details

- `supabase/functions/_shared/plural-topics.ts`: replace the plural-preferring helpers with singular-preferring ones (`preferredTopicSlug`, `preferredTopic`, `renameTarget`), keeping `pluralTopicVariants` for matching. Update its tests with the user's examples: plumbers+existing plumber → no rename; plumber+existing plumbers → rename to plumber.
- `_shared/topic-url-correction.ts`: use the new target; wording of errors changed from "singular post" to neutral; allow a reversal when a prior opposite-direction row exists for the same post (unique key is site, post, new slug).
- Callers: `src/lib/topicDuplicates.ts`, `src/lib/topicUrlCorrection.ts`, `Topics.tsx` (per-keyword try/catch instead of aborting the loop), `BulkGenerator.tsx`, `appStore.dedupeAgainstSlugCache`, `bulk-generate/index.ts` (lines ~595, ~1338, ~2836) and `duplicate-niche.ts`.
- `TopicUrlHistory.tsx`: Retry button for failed rows calling `topic-plural-url`.
- One-off reversal run through the deployed function per row, sequentially, reading `topic_url_changes` rows with status `applied`; the slug cache is updated by the same code path.
- Update the rule in `supabase/functions/_shared/AGENTS.md` and the saved preference (already updated to singular-first).
- Checks: Bun/Deno tests for the helpers, a live test on one isolated private post, then the single-URL reversal check before the batch.
