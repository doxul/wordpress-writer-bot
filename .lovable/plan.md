

## Plan: Add Theme Color & Font Selection to Recipe Template

### Overview
Add two new customization options to recipe templates: a **theme color picker** (toggle + hex input) and a **font selector** (dropdown of Google Fonts). Both settings persist to the database and are used by the edge functions when generating recipe HTML.

### 1. Database Migration
Add two columns to `content_templates`:
- `theme_color TEXT DEFAULT NULL` — hex color code (e.g. `#6666AA`)
- `font_family TEXT DEFAULT NULL` — Google Font name (e.g. `Delius`)

### 2. Type Update (`src/types/index.ts`)
Add to `ContentTemplate`:
- `themeColor?: string`
- `fontFamily?: string`

### 3. Template Editor UI (`src/components/templates/TemplateEditor.tsx`)
Add a new section visible only for recipe type, placed after the basic settings toggles (around line 276), containing:

**Theme Color:**
- Toggle switch: "Custom Theme Color"
- When enabled, show a hex color input with a color preview swatch
- Default: `#6666AA`

**Font Family:**
- Dropdown select with curated Google Fonts: Delius (default), Lora, Merriweather, Playfair Display, Poppins, Roboto, Open Sans, Nunito, Cabin, Satisfy
- Label: "Recipe Font"

Both values included in `handleSave`.

### 4. Cloud Sync (`src/hooks/useCloudSync.ts`)
Map `theme_color` → `themeColor` and `font_family` → `fontFamily` when loading templates.

### 5. Store (`src/stores/appStore.ts`)
Add `theme_color` / `font_family` to all template insert/update database operations, and map them back in the response mappings.

### 6. Pass to Edge Functions
- **`GenerateForm.tsx`**: Include `themeColor` and `fontFamily` from the selected template in the request body to `generate-post`.
- **`bulk-generate/index.ts`**: Read `theme_color` and `font_family` from the template record and pass them to `generate-post`.

### 7. Edge Function (`generate-post/index.ts`)
- Accept `themeColor` and `fontFamily` from request body.
- Replace hardcoded `#6666AA` with `themeColor` (already uses `colorAccent` variable — just change its default).
- Replace all hardcoded `'Delius'` references with the dynamic `fontFamily` value.
- Update the Google Fonts `<link>` URL to use the selected font.

### Files Modified
- DB migration (new)
- `src/types/index.ts`
- `src/components/templates/TemplateEditor.tsx`
- `src/hooks/useCloudSync.ts`
- `src/stores/appStore.ts`
- `src/components/generate/GenerateForm.tsx`
- `supabase/functions/generate-post/index.ts`
- `supabase/functions/bulk-generate/index.ts`

