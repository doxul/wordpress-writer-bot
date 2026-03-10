

## Plan: Strip markdown bold and remove sources from article output

### Problem
1. AI returns `**bold text**` markdown formatting in article content and FAQ sections, which renders as literal `**` in WordPress
2. AI appends a "Sources:" paragraph with URLs at the end of content sections (visible in "Earnings and Wealth Sources")

### Changes

**File: `supabase/functions/generate-post/index.ts`**

**1. Strip `**` from all article content (lines ~609-630)**

After getting `articleContent` (line 609) and `section2Content` (line 610), add post-processing to:
- Remove all `**` (double asterisks) — replaces bold markdown with plain text
- Remove all `*` (single asterisks) — replaces italic markdown with plain text
- Remove any "Sources:" block (a line starting with "Sources:" followed by URL lines) from the content

```typescript
// After line 610, add a cleanup function and apply it:
function cleanAIContent(text: string): string {
  return text
    .replace(/\*\*/g, '')           // Remove bold markdown
    .replace(/\*/g, '')              // Remove italic markdown
    .replace(/Sources:\s*\n(https?:\/\/[^\s]+\s*\n?)+/gi, '')  // Remove Sources: block
    .replace(/\n{3,}/g, '\n\n')     // Clean up excess newlines
    .trim();
}

// Apply to articleContent and section2Content
articleContent = cleanAIContent(articleContent);
section2Content = section2Prompt ? cleanAIContent(section2Content) : '';
```

**2. Redeploy the `generate-post` edge function**

### What this does NOT change
- No changes to the template editor, UI, or any other files
- No changes to the listicle/product flow (which already strips `*` on line 733)
- Existing published posts are unaffected (WordPress content won't change retroactively)

