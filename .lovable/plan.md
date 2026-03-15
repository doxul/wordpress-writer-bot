

## Apply User-Provided CSS to Recipe Buttons

Replace the current inline-styled button markup (lines 847-860) with the user's exact CSS classes and styling.

### Changes

**File: `supabase/functions/generate-post/index.ts` (lines 847-860)**

Replace the button block with:
- A `<style>` block containing the user's CSS (`.recipe-buttons`, `.recipe-btn`, `.icon`, `.icon svg`)
- The HTML using class-based styling instead of inline styles
- Update padding from `14px 28px` → `10px 14px`, border-radius from `8px` → `4px`, font-size from `0.95rem` → `14px`, gap from `10px` → `12px`, SVG size from `18px` → `16px`

The `<style>` block will be injected right before the button div so WordPress renders it correctly.

