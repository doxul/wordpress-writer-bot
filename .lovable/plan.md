## Goal

Let you quickly add a batch of "skip topics" intended for test publishing, then run them through Bulk Generate with the dup-check bypassed so WordPress assigns `-2` slugs automatically.

## What's already in place (no change needed)

- Bulk Generate already has a **Skip Duplicate Check** toggle (`skipDuplicateCheck` → `skip_duplicate_check` on the job).
- The `bulk-generate` edge function already honors that flag: it bypasses both the local `wp_slug_cache` scan AND the pre-publish slug guard, so WP receives the POST and appends `-2` (or `-3`, etc.) when the slug exists.

So no edge function or publish-flow changes are required.

## What I'll add

### 1. Topics tab — "Add Skip Topics" button
- New button next to the existing topic actions: **"+ Add Skip Topics"**.
- Opens a modal with:
  - Site selector (defaults to current site)
  - Large textarea: one topic per line (same parser used by the existing add flow)
  - Submit → bulk-inserts rows into `topics` with a new `is_skip = true` flag
- Each inserted topic shows a small **"Skip"** badge in the list so they're easy to spot/filter.
- Optional filter chip: "Show: All / Skip only / Normal only".

### 2. Schema
- Add nullable boolean column `topics.is_skip` (default `false`). No data migration required.
- Used only for visual labeling and the optional filter — it does NOT change generation behavior on its own.

### 3. Bulk Generate tab — clarify existing toggle
- Keep the existing **Skip Duplicate Check** switch exactly as it is, but update its helper copy to:
  > "Bypass slug match. WordPress will publish with `-2` suffix if the slug already exists. Use for test publishing."
- No logic change.

## How you use it

1. Topics tab → **Add Skip Topics** → paste names → Save.
2. Bulk Generate → select those topics → flip **Skip Duplicate Check** ON → run.
3. Posts publish to WP; existing slugs get `-2` suffix automatically.

When the toggle is OFF, the normal `wp_slug_cache` + WP slug match logic runs as today.

## Files touched

- `supabase/migrations/...` — add `is_skip` boolean to `topics`
- `src/types/index.ts` — add `isSkip?: boolean` to `Topic`
- `src/stores/appStore.ts` — map `is_skip` in topic load/insert
- `src/hooks/useCloudSync.ts` — include `is_skip` in topic mapping
- `src/components/topics/Topics.tsx` — new "Add Skip Topics" button + modal, badge, optional filter
- `src/components/bulk/BulkGenerator.tsx` — reword helper text under the existing toggle (1 line)

No changes to `supabase/functions/bulk-generate/index.ts` or `publish-post/index.ts`.
