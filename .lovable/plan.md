

## Fix Recipe Jump Buttons

The buttons currently use `border-radius: 50px` (pill shape) and `#333333` background. Based on the reference image, they need:

1. **Square corners** — change `border-radius: 50px` to `border-radius: 4px` (slight rounding like the reference) or `0`
2. **Solid black background** — change `#333333` to `#000000`
3. **White filled icons** — the icons in the reference image appear as filled white icons, not stroked outlines

### Changes

**File: `supabase/functions/generate-post/index.ts` (lines 847-860)**

Update all three button styles:
- `border-radius: 50px` → `border-radius: 4px`
- `background: #333333` → `background: #000000`
- `border: 1px solid #333333` → `border: none`
- Update SVG icons to use filled white versions matching the reference:
  - "Jump to Recipe" — downward arrow/fork icon (filled)
  - "Jump to Video" — play button (filled)
  - "Print Recipe" — printer icon (filled)

Redeploy the `generate-post` edge function after changes.

