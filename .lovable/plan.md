

## Fix Recipe Jump Buttons — Icons, Padding, and Border Radius

Based on the reference image, the current buttons have three issues:

1. **Padding too small** — currently `8px 16px`, needs `14px 28px` for the spacious look in the reference
2. **Border radius** — currently `4px`, reference shows ~`8px` (slightly rounded, not sharp)
3. **Icons don't match** — the chevron, play, and printer icons need to be larger (18px) and match the exact WPRM style from the reference image:
   - "Jump to Recipe": downward chevron (˅) — thicker/bolder
   - "Jump to Video": filled play triangle — slightly larger
   - "Print Recipe": printer icon — matching the blocky WPRM style
4. **Font size** — currently `0.85rem`, should be ~`0.95rem` to match reference
5. **Gap between icon and text** — increase from `6px` to `10px`

### Changes

**File: `supabase/functions/generate-post/index.ts` (lines 847-860)**

Update all three button `<a>` tags:
- `padding: 8px 16px` → `padding: 14px 28px`
- `border-radius: 4px` → `border-radius: 8px`
- `font-size: 0.85rem` → `font-size: 0.95rem`
- `gap: 6px` → `gap: 10px`
- SVG `width`/`height`: `14` → `18`
- Update SVG paths to bolder/filled versions matching reference

Then redeploy the `generate-post` edge function.

