

## Duplicate Detection: Exact URL Match + 95% Threshold

### Changes in `supabase/functions/bulk-generate/index.ts`

**1. Raise word match threshold from 90% to 95%**
Line 806: Change `0.9` to `0.95`.

**2. Add exact slug/URL match as first check**
In the duplicate detection logic (line 910-912), before checking substring or word overlap, first check if the WordPress post's slug exactly matches a slugified version of the topic name. This catches exact matches immediately.

Add a `slugify` helper that converts a topic name to a URL slug (e.g., `"Best Gaming Keyboards 2024"` → `"best-gaming-keyboards-2024"`), then compare it against `post.slug` from the WordPress API response.

Updated detection order at line 910-912:
1. **Exact slug match**: `post.slug === slugify(topic.name)` → skip immediately
2. **Substring match**: existing `titleNorm.includes(topicNorm)` or vice versa
3. **95% word match**: `isWordMatch` with 0.95 threshold

Also apply the same two changes to `supabase/functions/check-wordpress-posts/index.ts` for consistency.

