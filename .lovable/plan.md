

## Recipe Template Implementation Plan

### What We're Building

A new template type `recipe` that generates WordPress posts with this structure:

1. **Featured Image** — Google Image search (same as net worth template)
2. **Jump Buttons** — "Jump to Recipe", "Jump to Video", "Print Recipe" (anchor links)
3. **Content Area** — AI-generated blog content using a custom prompt
4. **Recipe Card** — A structured recipe section with AI-generated data, all using CSS classes for color control from WordPress

### Recipe Card Sections (matching WP Recipe Maker layout)

- **Recipe Title + Description** — AI-generated summary
- **Metadata Row** — Prep Time, Cook Time, Total Time, Servings, Calories (with icons)
- **Ingredients** — Grouped ingredient list with sub-headings
- **Equipment** — List of needed tools
- **Instructions/Method** — Numbered step-by-step instructions
- **Nutrition** — Detailed nutrition info grid
- **Video** — YouTube embed (same as net worth template)
- **Notes** — Tips and variations

All sections use CSS classes (e.g., `wprm-recipe-card`, `wprm-recipe-ingredients`, `wprm-recipe-instructions`, `wprm-recipe-nutrition`, etc.) so colors, backgrounds, icons, and headings can be fully controlled via WordPress custom CSS on each site.

### Changes Required

#### 1. Update `ContentTemplate` type (`src/types/index.ts`)
- Add `'recipe'` to the `type` union
- Add optional `recipePrompt?: string` field for the recipe card generation prompt

#### 2. Update `TemplateEditor` (`src/components/templates/TemplateEditor.tsx`)
- Add `recipe` option to the type dropdown
- When `type === 'recipe'`: show Content Prompt (blog intro text), Recipe Prompt (structured recipe data), YouTube search field (reuse `section1Prompt`), and Section 2 (optional, e.g. FAQ)
- Recipe type hides product-related fields (like article type does)

#### 3. Update `Templates` component (`src/components/templates/Templates.tsx`)
- Add color badge for `recipe` type

#### 4. Update `generate-post` edge function (`supabase/functions/generate-post/index.ts`)
- Add `recipePrompt` to the `GenerateRequest` interface
- Add `templateType === 'recipe'` branch that:
  - Searches featured image (existing)
  - Runs content prompt for blog intro text
  - Runs recipe prompt asking AI to return structured JSON with: title, description, prepTime, cookTime, totalTime, servings, calories, ingredients (grouped), equipment, instructions (steps), nutrition details, notes
  - Searches YouTube (existing)
  - Optionally runs section2 prompt (FAQ)
  - Assembles HTML with CSS classes everywhere:

```text
Post Structure:
├── Featured Image (<img>)
├── Jump Buttons (.wprm-jump-to-recipe, .wprm-jump-to-video, .wprm-print-recipe)
├── Blog Content (from contentPrompt)
├── Recipe Card (.wprm-recipe-card)
│   ├── Title + Description (.wprm-recipe-title, .wprm-recipe-summary)
│   ├── Metadata (.wprm-recipe-meta)
│   │   ├── Prep Time (.wprm-recipe-prep-time) + icon
│   │   ├── Cook Time (.wprm-recipe-cook-time) + icon
│   │   ├── Total Time (.wprm-recipe-total-time) + icon
│   │   ├── Servings (.wprm-recipe-servings) + icon
│   │   └── Calories (.wprm-recipe-calories) + icon
│   ├── Ingredients (.wprm-recipe-ingredients)
│   ├── Equipment (.wprm-recipe-equipment)
│   ├── Instructions (.wprm-recipe-instructions)
│   ├── Nutrition (.wprm-recipe-nutrition)
│   ├── Video (.wprm-recipe-video)
│   └── Notes (.wprm-recipe-notes)
├── YouTube Embed
└── FAQ Section (optional, from section2Prompt)
```

#### 5. Update bulk-generate if needed
- Ensure `recipePrompt` is passed through from template to the generate-post call (check `bulk-generate/index.ts` for how it maps template fields)

### CSS Class Strategy

Every element gets a descriptive CSS class. No inline colors — only structural inline styles (flex, padding, margin, border-radius). All colors, backgrounds, and icon colors use CSS classes so you can override them per-site from WordPress:

```css
/* Example WordPress custom CSS */
.wprm-recipe-card { background: #fff8f0; }
.wprm-recipe-title { color: #d4542b; }
.wprm-recipe-meta-icon { color: #d4542b; }
.wprm-recipe-section-title { color: #333; border-bottom-color: #d4542b; }
```

### AI Prompt for Recipe Data

The recipe prompt will instruct AI to return a JSON object with all structured fields. This ensures we can reliably parse and place data into the correct HTML sections. Default prompt will be provided but fully customizable by the user.

