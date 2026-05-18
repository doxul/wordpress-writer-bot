# Why the current bulk job is creating duplicates in WordPress

## Root cause: slug mismatch on apostrophes

The duplicate-check in `supabase/functions/bulk-generate/index.ts` queries WordPress by slug (`GET /wp-json/wp/v2/posts?slug=...`). Both the **pre-generation scan** (line ~1196) and the **pre-publish guard** (line ~789) compute the slug like this:

```ts
topic.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
```

This rule collapses **any** non-alphanumeric run into a single dash — including apostrophes. WordPress's `sanitize_title` does the opposite: it **strips** apostrophes (and similar punctuation) entirely before dashing the rest.

So for `best curling iron that won't damage hair`:

```
Our slug : best-curling-iron-that-won-t-damage-hair
WP slug  : best-curling-iron-that-wont-damage-hair
```

The slug lookup returns 0 hits → both the scan and the pre-publish guard say "not a duplicate" → a second post is created on WordPress.

## Evidence from the running job

Job `06302485-…` (paused, 1080/4191 done) has produced these duplicate titles in `posts`, **all already pushed to WordPress** with two distinct `wordpress_post_id`s — and **every single one contains an apostrophe**:

```
best curling iron that won't damage hair     → WP IDs 984 + 1748
best eye cream for crow's feet
best fragrance in victoria's secret
best long lasting men's cologne
best men's aftershave of all time
best men's anti ageing cream
best men's shampoo for dry scalp
best scents from victoria's scret
```

The earlier post in each pair was created by a previous bulk run (~00:28 UTC); the duplicate was created by the current run (~13:5x UTC) because the slug query couldn't see the existing post.

Secondary contributor: the input topics list itself has **71 in-list duplicates** (4191 entries, 4120 unique). The in-job resume filter catches these only after the first one publishes; if both copies fall in the same 15-topic scan window (`DUPLICATE_CHECK_BATCH_SIZE = 15`), both check WP in parallel, neither sees the other yet, and both publish. Not the dominant cause for this job but worth fixing in the same pass.

## Proposed fix (one tiny change, two call sites)

Match WordPress's slug rule exactly: **strip apostrophes and curly quotes first, then dash everything else.**

Replace both slug expressions with:

```ts
const slug = name
  .toLowerCase()
  .replace(/['\u2019\u2018\u02BC]/g, '')   // strip ASCII + curly + modifier apostrophes
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/(^-|-$)/g, '');
```

Apply in:

1. `supabase/functions/bulk-generate/index.ts` — `dupHelpers.slugify` (used by the pre-generation scan around line 1196) and the inline `expectedSlug` block (lines 789–792, pre-publish guard).
2. `supabase/functions/check-wordpress-posts/index.ts` — the inline `slugify` (line ~91) used by the standalone duplicate checker in the UI.

No template changes, no DB changes, no generation-logic changes.

## In-batch race fix (small, same file)

To also close the in-list-duplicate race, dedupe topic names **inside each scan window** before launching the parallel WP lookups:

```ts
// In bulk-generate/index.ts, right after scanBatch is built (~line 1173)
const seen = new Set<string>();
const dedupedScanBatch = scanBatch.filter(t => {
  if (seen.has(t.name)) return false;
  seen.add(t.name);
  return true;
});
// Record the dropped duplicates as skipped, then run the WP scan on dedupedScanBatch.
```

This means two identical topics in the same 15-topic window can never both pass the WP check.

## What this fixes vs. doesn't

- **Fixes**: future bulk runs will no longer create WP duplicates for titles containing apostrophes, and won't double-publish in-list-duplicate topics that land in the same scan window.
- **Doesn't fix retroactively**: the duplicates already on WordPress need manual cleanup (or a one-off cleanup script — happy to add that as a follow-up if you want).
- **Doesn't touch**: template prompts, layout, generation pipelines, Mistral cost optimization, or the paused job's state. When you resume the paused job after this fix ships, the remaining 3,111 topics will be checked with the correct slug rule.

## Files to edit

- `supabase/functions/bulk-generate/index.ts` (2 small edits)
- `supabase/functions/check-wordpress-posts/index.ts` (1 small edit)
