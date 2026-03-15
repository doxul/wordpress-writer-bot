

## Fix Recipe Content Centering

**Problem:** Line 952 wraps all recipe content in a div with `max-width: 780px; margin: 0 auto;`, which centers and constrains the content width.

### Change

**File: `supabase/functions/generate-post/index.ts` (line 952)**

Replace:
```
max-width: 780px; margin: 0 auto;
```
With:
```
width: 100%; text-align: left;
```

This makes the recipe post content left-aligned and fully responsive, occupying the full available width. Then redeploy the edge function.

