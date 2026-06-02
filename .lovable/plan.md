## Why skip topics published as public

The job row stored `is_skip: true` correctly on each topic. But in `supabase/functions/bulk-generate/index.ts`, the topics array is normalized at lines 239–244 into `TopicItem` objects that only keep `name` and `keywords` — `is_skip` is dropped. Later, `saveAndPublishPost` checks `(topic as any).is_skip` (line 785), which is always `undefined`, so `wpPostStatus` stays `'publish'`.

Edge function logs confirm: every post logged "Publishing post immediately to WordPress" — never "Skip topic … publishing as PRIVATE".

## Fix (one file)

`supabase/functions/bulk-generate/index.ts`:

1. Extend the `TopicItem` interface to include `is_skip?: boolean`.
2. In the topics normalization (lines 239–244), carry `is_skip` through:
   ```ts
   : { name: t?.name ?? '', keywords: t?.keywords ?? [], is_skip: !!t?.is_skip }
   ```
3. No other changes needed — the `isSkipTopic` branch in `saveAndPublishPost` is already correct and will now fire, forcing `wpPostStatus = 'private'` and bypassing scheduling.

## Out of scope
No DB migration, no frontend changes, no changes to image search, dedupe, or scheduling logic for non-skip topics.
