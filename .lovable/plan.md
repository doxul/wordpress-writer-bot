

## Extract Name from Topic for Google Image Search (Net Worth Articles)

### What
For article-type templates (net worth articles), instead of searching Google Images for the full topic like "Tom Cruise Net Worth", extract just the person's name ("Tom Cruise") and use that as the image query. This produces more relevant portrait/headshot results.

### How

**File:** `supabase/functions/generate-post/index.ts`

**1. Add a name extraction helper function** (~line 392, before `searchGoogleImage`):
```typescript
function extractNameFromTopic(topic: string): string {
  // Remove common suffixes like "net worth", "biography", "age", etc.
  const cleaned = topic
    .replace(/\b(net\s*worth|biography|bio|age|height|weight|wiki|salary|income|earnings|career|lifestyle)\b/gi, '')
    .trim()
    .replace(/\s+/g, ' ');
  return cleaned || topic; // fallback to original if nothing left
}
```

**2. Update the article-type image search call** (line 696):
Change `searchGoogleImage(topic)` to `searchGoogleImage(extractNameFromTopic(topic))` — only in the article template branch.

**3. Leave the listicle branch unchanged** (line 849) — it continues using the full topic for product-focused image searches.

No layout, styling, or other logic changes.

