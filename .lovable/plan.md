

## Plan: Restyle the Net Worth Heading Section

### What changes
**1. Edge function (`supabase/functions/generate-post/index.ts`, line 617-620)**

Replace the current `<h2>` heading with a styled box containing:
- An `<h5>` tag instead of `<h2>`
- Text: "Estimated Net Worth" followed by an inline SVG arrow icon (color `#4F62DE`), then the AI-generated figure
- Remove `(Updated YEAR)`
- Wrap everything in a styled `<div>` box with a `#4F62DE` accent — e.g. left border, light background tint, rounded corners, padding

The new HTML will look roughly like:
```html
<div style="background: linear-gradient(135deg, #f0f2ff, #e8ebff); border-left: 4px solid #4F62DE; border-radius: 12px; padding: 20px 24px; margin: 0 0 30px 0;">
  <h5 style="font-size: 1.1rem; font-weight: 700; color: #4F62DE; margin: 0 0 8px 0; text-transform: uppercase; letter-spacing: 1px;">
    Estimated Net Worth
    <svg ...arrow icon... fill="#4F62DE" />
  </h5>
  <p style="font-size: 2rem; font-weight: 800; color: #1a202c; margin: 0;">$600 Million</p>
</div>
```

**2. Template editor tooltip (`src/components/templates/TemplateEditor.tsx`, line ~293)**

Update the tooltip text to reflect the new output format (no "Updated 2026", styled box description).

### Files to modify
- `supabase/functions/generate-post/index.ts` (lines 617-620)
- `src/components/templates/TemplateEditor.tsx` (tooltip text, line ~293)

