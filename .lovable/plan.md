## Strip `**` and other markdown from product titles in listicle posts

### Problem
On the latest listicle (e.g. https://www.indiefashiondaily.com/best-shaving-kits-for-men/), some product H2 titles render with leading/trailing `**` (markdown bold leaked from the AI output).

The batched generation path already strips `*`, `#`, `` ` `` via `sanitizeBatchedTitle()` (line 576). But two other paths that produce `displayTitle` do **not** strip them:

1. `generateProductContentCombined()` — lines 643–648 (the per-product combined call) only strips quotes/backticks/newlines.
2. `rewriteProductTitle()` — lines 545–548 (the dedicated rewrite call) same gap.

When the listicle falls back to either of these (e.g. batched call failed for one item, rate-limit retry, refill), titles with `**Brand Name**` slip through.

### Change

**File:** `supabase/functions/generate-post/index.ts`

**Edit 1 — line 643–648** (`generateProductContentCombined`, displayTitle cleanup):
Add `*`, `#`, `` ` `` stripping so it matches `sanitizeBatchedTitle`.

```ts
displayTitle = (parts[1] || '')
  .replace(/TASK\s*2[^:]*:/gi, '')
  .replace(/REWRITE TITLE[^:]*:/gi, '')
  .replace(/[*#`]/g, '')          // NEW: strip markdown
  .replace(/["'\n\r]/g, '')
  .replace(/\s+/g, ' ')
  .trim();
```

**Edit 2 — line 545–548** (`rewriteProductTitle` cleanup):

```ts
const cleaned = result
  .replace(/[*#`]/g, '')          // NEW: strip markdown
  .replace(/["'\n]/g, '')
  .replace(/\s+/g, ' ')
  .trim();
```

**Edit 3 — defensive final pass.** Right before `generateProductContentCombined` returns (line 693), normalize once more so any future code path is safe:

```ts
const finalTitle = (displayTitle || cleanAmazonTitle(amazonTitle))
  .replace(/[*#`]/g, '')
  .replace(/\s+/g, ' ')
  .trim();
return { description, displayTitle: finalTitle };
```

### Result
- Future listicle posts: no `**` (or `#`, `` ` ``) ever appears in product H2 titles, regardless of which generation path (batched, combined, single rewrite, fallback) produced them.
- Descriptions are already safe — `cleanDescription()` (line 564–565) already strips `**` and `*`.

### Out of scope
- No prompt changes (Listicle prompts stay locked).
- No fix-up for the already-published post — only future generations are affected. If you want, I can also write a one-off SQL/script pass to clean existing `posts.content` rows, but say the word first.
