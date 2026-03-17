

## Plan: Add Theme Color & Font Selector to Net Worth Article Template

### Changes

**File: `src/components/templates/TemplateEditor.tsx`**

1. **Show styling section for article type** (line 293): Change the condition from `isRecipeType` to `(isRecipeType || isArticleType)` so the "Styling" panel appears for both recipe and net worth article templates. Update the section title to be generic ("Template Styling" instead of "Recipe Styling") and the font label to just "Font".

2. **Persist theme color for article type** (line 175): Change `isRecipeType && useCustomThemeColor` to `(isRecipeType || isArticleType) && useCustomThemeColor`.

3. **Persist font family for article type** (line 176): Change `isRecipeType ? fontFamily : undefined` to `(isRecipeType || isArticleType) ? fontFamily : undefined`.

**File: `supabase/functions/generate-post/index.ts`** — Verify the article generation logic reads `themeColor` and `fontFamily` from the request body and applies them to the net worth H5 heading and any other styled elements. If not, wire them in.

