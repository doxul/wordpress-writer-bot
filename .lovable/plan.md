

## Plan: Add AI-Generated Net Worth Heading Before Article Content

### What It Does
Adds a new text field in the Template Editor called "Intro Heading Prompt" where you write an AI prompt like:
> `What is the latest estimated net worth of {{TOPIC}}? Reply with ONLY the dollar figure, e.g. $100 Million`

At generation time, this prompt is sent to AI, which returns just the figure (e.g. "$100 Million"). The system then renders an H2 heading before the main content:
> **Estimated Net Worth $100 Million (Updated 2026)**

### Changes Required

**1. Database Migration**
- Add `heading_prompt` column (text, nullable) to `content_templates` table.

**2. TypeScript Type (`src/types/index.ts`)**
- Add `headingPrompt?: string` to `ContentTemplate` interface.

**3. Template Editor (`src/components/templates/TemplateEditor.tsx`)**
- Add a new state variable `headingPrompt` and a new card section (for article type only) with a Textarea field titled "Intro Heading Prompt".
- Description: "AI prompt to generate a net worth figure. The result will be shown as an H2 heading before the article content."
- Supports `{{TOPIC}}` placeholder.
- Wire it into `handleSave` and the `useEffect` that loads template data.

**4. Data Flow (store + sync)**
- `src/stores/appStore.ts`: Map `headingPrompt` ↔ `heading_prompt` in all save/load/update operations.
- `src/hooks/useCloudSync.ts`: Map `heading_prompt` in template loading.
- `src/components/generate/GenerateForm.tsx`: Pass `headingPrompt` through to the edge function request.

**5. Edge Function (`supabase/functions/generate-post/index.ts`)**
- Accept `headingPrompt` in the request interface.
- For article templates: if `headingPrompt` is provided, substitute `{{TOPIC}}`, call `generateWithAI()` in parallel with other calls, then prepend the result as:
  ```html
  <h2 style="...">Estimated Net Worth $100 Million (Updated 2026)</h2>
  ```
  The AI returns just the figure; the edge function wraps it in the heading template: `Estimated Net Worth ${figure} (Updated ${currentYear})`.

**6. Post Structure Info**
- Update the article post structure card to mention the new heading step.

