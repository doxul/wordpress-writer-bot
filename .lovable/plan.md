# Go back to plural keywords, and treat "gift" as "gifts"

## What you asked for

- Of "gifts for doctors", "gift for doctors", "gifts for doctor" and "gift for doctor", only "gifts for doctors" is kept. The other three are rejected as duplicates.
- "gift" becomes "gifts" in every keyword.
- If the site only has the other forms as posts, they all count as duplicates and redirect to "gifts for doctors". No new post is written.

## What I found

- The app currently does the opposite: singular wins. That was switched on earlier today.
- Since then, 142 QTPie Gifts URLs have been renamed to the singular form (47 I put back, 95 more from your keyword uploads this afternoon). All are in URL Change History.
- 591 saved QTPie keywords were renamed to singular today.
- "gift" and "gifts" are not matched at all today, so "gift for doctors" and "gifts for doctors" are treated as two different keywords.
- QTPie Gifts already has roughly 109 keywords that exist as more than one post once these forms are treated as the same (broad count; the exact list comes from step 4).
- The app can rename one post's URL, and WordPress then redirects the old URL by itself. It cannot yet redirect a second post onto a URL that another post already owns.

## Steps

1. Matching rule
   - One shared rule turns any keyword into its kept form: "gift" becomes "gifts", and the recipient becomes plural.
   - Used in the same way by Topics upload (with and without the AI check), the Bulk Generate start form, and the bulk run's duplicate checks.
   - Four forms in one upload: the first is saved as "gifts for doctors", the rest are listed as duplicates.

2. Renaming an existing post
   - Incoming keyword, and the site has exactly one post in another form: skip the keyword and rename that post's URL to the plural form. WordPress redirects the old URL.
   - The site already has the plural post: skip the keyword, change nothing.
   - Messages and the history page say "plural" again.

3. Several posts for the same keyword
   - The post that stays is the published one whose URL is already closest to the plural form; if none is, the oldest published one. It is renamed to "gifts-for-doctors".
   - Each other post gets a redirect to the kept post and is set to private (never deleted), so it can be brought back.
   - Before any real post is touched, I test creating such a redirect on one private test post. If the site refuses it, the other posts are set to private and you get a redirect file to import, as the existing merge tool does.
   - Every change is recorded in URL Change History with a Restore option.

4. Fix what is already there (QTPie Gifts)
   - Rename the 142 singular URLs back to plural, one at a time, checking the first one for a redirect loop before continuing.
   - Rename the 591 saved keywords back to plural, and change saved "gift for…" keywords to "gifts for…". Any that then collide with another saved keyword are removed as duplicates and listed for you.
   - Produce the exact list of keywords that exist as several posts and apply step 3 to them.

5. Checks
   - Tests from your examples: the four doctor forms keep only "gifts for doctors"; three non-plural posts all end up pointing to "gifts-for-doctors".
   - One real upload on QTPie Gifts with the four forms, and a check that the old URLs open the plural one.

## Choices I made that you may want to change

- "gift" is changed to "gifts" when it stands alone ("gift for dad", "birthday gift for mom"). It is left alone in fixed phrases where "gifts" would read wrong: "gift ideas", "gift basket", "gift card", "gift set", "gift box". Tell me if you want those changed too.
- Recipients are only made plural where it is safe, as now: not names, ages ("1 year old"), quantities or "a/an" phrases. "gifts for wife" and words ending in y stay as they are.
- Biography and net-worth sites are not affected.
- Other sites: the rule applies to new uploads everywhere, but existing posts are only cleaned up on QTPie Gifts unless you ask for more sites.

## Technical details

- `supabase/functions/_shared/plural-topics.ts`: `preferredTopicSlug`/`preferredTopic`/`renameTarget` become plural-first; add gift→gifts token normalisation with a compound stoplist; `pluralTopicVariants` returns all gift/gifts × singular/plural forms. Tests rewritten to the doctor examples.
- `topicDuplicates.ts`, `Topics.tsx`, `BulkGenerator.tsx`, `appStore`, and the two correction paths in `bulk-generate/index.ts` keep calling the same helpers; wording updated.
- `_shared/topic-url-correction.ts`: new multi-post path (pick survivor, rename, redirect + private for the rest, snapshots, collision guard, read-back verification); `topic_url_changes` gains a kind/target column via migration for redirect-and-private rows.
- Redirect creation tried through the site's SEO plugin REST route on a private test post first; fallback is the redirect import file from `post-merge`.
- Data fix: reversals through `topic-plural-url`; saved-keyword renames in one update with a collision pre-check.
- Update `_shared/AGENTS.md` rule to plural-first.
