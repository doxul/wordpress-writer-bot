

## Plan: Update Font to Outfit at 43px

### Changes

**1. Upload Outfit font to storage**
- Download `Outfit-Bold.ttf` (or Regular) from Google Fonts
- Upload it to the `featured-templates` storage bucket as `Outfit.ttf`

**2. Update `supabase/functions/generate-post/index.ts`**
- Change font URL from `OpenSans.ttf` → `Outfit.ttf` (line 511)
- Change font scale from `38` → `43` (line 544)

### Technical Details

```
Line 511: fontUrl = `.../featured-templates/Outfit.ttf`  (was OpenSans.ttf)
Line 544: 43,  // font scale  (was 38)
```

No other files need changes. The edge function will be redeployed after the edit.

