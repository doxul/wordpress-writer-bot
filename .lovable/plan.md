

## Plan: YouTube Video Search for Article Template Section 1

### Problem
Currently, Section 1 in article templates sends its prompt to the AI for content generation. You want it to instead search YouTube for a relevant video and embed a link — no AI generation needed.

### Approach

**1. Add a YouTube API key as a backend secret**
- The YouTube Data API v3 is free (quota-based) and requires a Google API key
- You'll need to create one at [Google Cloud Console](https://console.cloud.google.com/) → APIs & Services → Credentials
- Enable "YouTube Data API v3" for your project

**2. Update the `generate-post` edge function**
- Add a `searchYouTube(query)` function that calls the YouTube Data API v3 `/search` endpoint with `type=video`, `maxResults=1`, and the topic/keyword as the query
- In the article generation block, instead of sending `section1Prompt` to AI, use it as the YouTube search query (falling back to the topic name)
- Format the result as an embedded YouTube video or a styled link block in the HTML output

**3. Update the Template Editor UI**
- Rename "Section 1 Prompt" to "YouTube Search Keyword" for article templates
- Change the textarea to a simple text input since it's just a search query, not a multi-line prompt
- Update the description/tooltip to explain it searches YouTube for a matching video
- Add a placeholder like "Enter a keyword to search YouTube (defaults to topic name)"

**4. Update the ContentTemplate type**
- Add an optional `section1Type` field (e.g. `'youtube-search' | 'ai-prompt'`) to distinguish behavior, or simply repurpose `section1Prompt` as the YouTube search keyword for article templates (simpler approach — since you only want YouTube for this)

### Simplest Path
Since you only want YouTube search for article Section 1, we can keep the existing `section1Prompt` field and add a flag in the edge function: for article templates, Section 1 always does a YouTube search using the prompt text as the search keyword (or the topic if empty). No type changes needed — just edge function logic + UI label update.

### Files to Change
- `supabase/functions/generate-post/index.ts` — add `searchYouTube()`, replace AI call for section1 with YouTube search
- `src/components/templates/TemplateEditor.tsx` — update Section 1 UI for article type (label, input type, tooltip)
- Backend secret: `YOUTUBE_API_KEY` needs to be added

### YouTube Output Format
The video will be embedded as an iframe or styled link block:
```text
<div style="text-align:center; margin:30px 0;">
  <iframe width="560" height="315" src="https://www.youtube.com/embed/VIDEO_ID" 
    frameborder="0" allowfullscreen></iframe>
</div>
```

