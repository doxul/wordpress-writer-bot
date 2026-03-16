

## Plan: New "Info List" Template Type

### Overview
Create a new template type called **"infolist"** that generates information-based list articles (like the AIOSEO article style). Each item in the list gets a numbered heading, a screenshot/image, a detailed description with features/bullet points, and pricing info. The AI will use its training knowledge to research the topic and write content that's comprehensive and authoritative.

### Article Structure (Matching the AIOSEO Style)

```text
1. SEO Title (H1)
2. Featured Image (banner)
3. Intro (2-3 paragraphs hooking the reader)
4. Table of Contents box
5. For each list item (N items):
   ├── H3: "N. Item Name" (linked)
   ├── Screenshot/image of the item
   ├── Description paragraph(s)
   ├── Features bullet list (bold label + description)
   └── Pricing line
6. FAQ Section
7. Conclusion paragraph
```

### What Gets Built

**1. Add `infolist` template type** to `src/types/index.ts`
- Add `'infolist'` to the `ContentTemplate.type` union
- Update the database check constraint to include `'infolist'`

**2. Add `infolist` to frontend UI**
- Add color mapping in `Templates.tsx` for the new type
- Add to template type selectors in `TemplateEditor.tsx`
- Add to the "What Will Be Generated" preview in `GenerateForm.tsx`

**3. Add `infolist` generation logic** in `generate-post/index.ts` (new branch, no changes to existing templates)
- New `if (templateType === 'infolist')` block before the listicle block
- Uses Lovable AI (GPT-5 via gateway) with a detailed prompt asking for:
  - Researched, comprehensive content about each list item
  - JSON output with: `title`, `items[]` (each with `name`, `description`, `features[]`, `imageSearchQuery`, `pricing`)
  - FAQ section
- For each item, searches Google/Bing Images for a screenshot
- Assembles HTML matching the AIOSEO style:
  - Clean white cards with subtle borders
  - Numbered H3 headings
  - Full-width screenshot images with rounded corners
  - Feature bullet lists with bold labels
  - Pricing callout
  - Table of contents at the top
  - Mobile-responsive CSS included

**4. Template prompts supported:**
- `introPrompt` — custom intro paragraph instructions
- `contentPrompt` — main content generation instructions (item descriptions)
- `section2Prompt` — FAQ section
- `conclusionPrompt` — closing paragraph
- `section1Prompt` — YouTube search query

**5. HTML Design** (inline styles for WordPress compatibility):
- Clean, professional typography (system fonts)
- Table of contents with background `#f0f7ff`, border-left blue accent
- Each item block: white background, `1px solid #e2e8f0` border, `border-radius: 8px`
- Screenshot images: `max-width: 100%`, `border-radius: 6px`, `border: 1px solid #e2e8f0`
- Feature lists: bold label + colon + description
- Pricing: subtle gray background pill
- Mobile CSS: stacks properly on small screens

### Files Changed
| File | Change |
|------|--------|
| `src/types/index.ts` | Add `'infolist'` to type union |
| `src/components/templates/Templates.tsx` | Add color for `infolist` type |
| `src/components/templates/TemplateEditor.tsx` | Add `infolist` to type dropdown |
| `src/components/generate/GenerateForm.tsx` | Add preview for `infolist` |
| `supabase/functions/generate-post/index.ts` | Add `infolist` generation branch |
| DB migration | Add `'infolist'` to check constraint |

### No changes to existing locked templates (listicle, article, recipe).

