## Goal

After a bulk job processes a topic, automatically delete that topic row from the `topics` table when the post was either:
1. Successfully published to WordPress (has `wordpress_post_id`), OR
2. Skipped because the slug/post already exists on WordPress

Do NOT delete the topic when:
- It was skipped due to being a duplicate **within the input list** ("Duplicate topic in input list" / "Duplicate topic in scan window")
- It errored out
- Generation failed before reaching WordPress

This keeps the Topics tab shrinking as the bulk job drains it.

## Where the change lives

Only one file: `supabase/functions/bulk-generate/index.ts`.

The bulk job already updates `completed_posts` whenever a topic is finalized. We hook a small helper next to each of those finalize points to also delete the matching topic row.

## Implementation

### 1. Add a helper near the top of the per-job processing scope

```ts
async function deleteTopicByName(name: string) {
  if (!job.site_id || !job.user_id || !name) return;
  try {
    const { error } = await supabaseAdmin
      .from('topics')
      .delete()
      .eq('user_id', job.user_id)
      .eq('site_id', job.site_id)
      .eq('name', name);
    if (error) console.warn(`Topic cleanup failed for "${name}":`, error.message);
    else console.log(`Topic cleanup: removed "${name}" from topics table`);
  } catch (e: any) {
    console.warn(`Topic cleanup threw for "${name}":`, e?.message || e);
  }
}
```

Uses the existing service-role `supabaseAdmin` client already used in this file, so RLS isn't a blocker.

### 2. Call it at exactly the points where a post becomes "done on WP"

**a. Pre-publish dup guard hit (~line 849–870)** — slug already exists on WP:
```ts
completedPosts.push({ topic: topic.name, skipped: true, reason: `Already exists on WordPress (...)` });
await deleteTopicByName(topic.name);
```

**b. Phase 1 duplicate scan results (~line 1298–1313)** — each `dup` in `duplicates` (these are confirmed WP slug hits, not in-list dupes):
```ts
for (const dup of duplicates) {
  if (!alreadyRecorded) {
    completedPosts.push({ topic: dup.topic.name, skipped: true, reason: `Already exists on WordPress (${dup.status})` });
    await deleteTopicByName(dup.topic.name);
  }
}
```

**c. Idempotent success path (~line 931–950)** — prior WP attempt actually succeeded:
After the `completedPosts.push({ ... published/scheduled: true, wordpressPostId })`, call `await deleteTopicByName(topic.name);`

**d. Fresh publish success path (~line 982–1010)** — new WP post created:
Same: after `completedPosts.push({ ... published/scheduled, wordpressPostId: wpResult.id })`, call `await deleteTopicByName(topic.name);`

**e. Republish success path (~line 439–462)** — error-recovery republish:
After the `wordpress_post_id` is set and `completedPosts` is mutated to `published: true`, call `await deleteTopicByName(post.title)` (republish loop keys off post title which equals topic name).

### 3. Explicitly skip the in-list duplicate paths

The two `completedPosts.push({ ..., skipped: true, reason: 'Duplicate topic in input list' })` and `'Duplicate topic in scan window'` paths (~lines 1220 and 1236) get **no** `deleteTopicByName` call. They are removed only when their canonical copy gets processed and triggers one of the paths above.

### 4. Verification

Run a small bulk job (3 topics) with a WP site:
- Topic A: brand new → publishes → topic row deleted.
- Topic B: slug already exists on WP → skipped as duplicate → topic row deleted.
- Topic C: hard error during generation → topic row stays.

Then check the Topics tab: A and B gone, C still listed. Also confirm edge logs show `Topic cleanup: removed "..."` lines.

## Files touched

- `supabase/functions/bulk-generate/index.ts` — one helper + five call sites. ~20 LOC.

## Not touched

- `topics` table schema, RLS, frontend Topics UI, store, or any template.
- `generate-post` function.
- No DB migration needed (delete uses existing RLS-friendly service-role client).