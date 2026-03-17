

## Plan: Add "At a Glance" Section to Net Worth Article Template

### What It Does
Adds a styled H5 "Celebrity Name at a Glance" section after the intro paragraphs (the net worth box + article content intro) containing key biographical facts: **Net Worth, Full Name, Birthdate, Birthplace, Nationality, Height, Profession, Gender**. The celebrity name is extracted from the topic the same way it's done for FAQ headings.

### How It Works

**File: `supabase/functions/generate-post/index.ts`**

1. **Add a new AI call** in PHASE 2 (~line 1322-1351): Add a parallel AI prompt that asks the model to return a JSON object with biographical facts: `fullName`, `birthDate`, `birthPlace`, `nationality`, `height`, `profession`, `gender`. Use the existing `generateWithAI` function with a strict JSON-only prompt.

2. **Build the "At a Glance" HTML** (~line 1392-1425): After the net worth box and before `articleContent`, insert a styled section using the same `articleThemeColor` for consistency. Structure:
   - H5 heading: `"{Celebrity Name} at a Glance"` using the same name extraction logic already in place for FAQs
   - A clean key-value list (similar to the reference site) with rows for each biographical field
   - The Net Worth row will use the already-extracted `headingFigure`
   - Style: bordered container matching the existing net worth box aesthetic

3. **Insert position**: Between the net worth box (`headingFigure` div) and `articleContent` in the `fullContent` assembly (~line 1425).

### Styling
- Uses the template's `articleThemeColor` for the heading and border, keeping it consistent with the net worth box
- Clean table/grid layout with alternating subtle backgrounds for readability
- H5 tag as requested

### No database changes needed.
Redeploy `generate-post` edge function after changes.

