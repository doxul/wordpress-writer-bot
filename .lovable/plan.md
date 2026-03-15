

## Replace Recipe Jump Button SVGs with User-Provided Icons

Replace the three SVG icons in the jump buttons (lines 847-860 of `supabase/functions/generate-post/index.ts`) with the exact SVG paths the user provided, using `fill="#ffffff"` and `viewBox="0 0 24 24"`.

### Changes

**File: `supabase/functions/generate-post/index.ts` (lines 847-860)**

Replace the three button SVGs:
- **Jump to Recipe**: `<svg width="18" height="18" viewBox="0 0 24 24" fill="#ffffff"><path d="M5 20h14v-2H5v2zm7-18v10l4-4 1.4 1.4L12 16.8 6.6 9.4 8 8l4 4V2z"/></svg>`
- **Jump to Video**: Already correct (`M8 5v14l11-7z`) — no change needed
- **Print Recipe**: `<svg width="18" height="18" viewBox="0 0 24 24" fill="#ffffff"><path d="M6 9V2h12v7H6zm12 2h2v7h-4v4H8v-4H4v-7h2v5h12v-5z"/></svg>`

All other button styling (padding, border-radius, font-size, gap, colors) remains unchanged.

Then redeploy the `generate-post` edge function.

