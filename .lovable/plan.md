

## Fix: Consistent Net Worth Figure Across Article

### Problem
The net worth figure is inconsistent because three separate AI calls run **in parallel**, each independently guessing the figure:
1. **Heading prompt** → returns e.g. "$1.2 Million"
2. **Content prompt** → mentions e.g. "$4-6 Million" 
3. **Section 2 (FAQ) prompt** → says e.g. "$10-15 Million"

Since they don't share context, each makes up its own number.

### Solution
**Two-phase generation**: Get the net worth figure first, then inject it into the content and FAQ prompts.

1. **Phase 1** — Run the heading prompt AI call first (solo) to get the authoritative net worth figure (e.g. "$1.2 Million")
2. **Phase 2** — Inject that figure into the content prompt and section 2 (FAQ) prompt using a new placeholder `{{NET_WORTH}}`, then run all remaining calls in parallel
3. **Post-processing fallback** — After all content is generated, regex-scan the final HTML for any remaining dollar-amount patterns near "net worth" keywords and replace them with the heading figure

### Changes

**File: `supabase/functions/generate-post/index.ts`** (article generation block, ~lines 740-830)

- Move the heading prompt AI call out of the parallel batch — run it first
- After getting `headingFigure`, do string replacement of `{{NET_WORTH}}` in `contentPrompt` and `section2Prompt` before generating
- Also append an instruction to each prompt: `"IMPORTANT: The net worth is exactly ${headingFigure}. Use this exact figure consistently."`
- Add post-processing: regex to find dollar amounts near "net worth" mentions and normalize them to `headingFigure`

### Template Changes
No template editor changes needed — the `{{NET_WORTH}}` placeholder is optional. The system will auto-append the consistency instruction to prompts regardless.

