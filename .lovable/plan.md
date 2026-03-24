

## Fix: Improve JSON Parsing Resilience for Infolist Generation

### Root Cause
The AI sometimes returns slightly malformed JSON (trailing commas, unescaped quotes in strings, truncated output). The current parser does a simple `JSON.parse` with no recovery, causing 2 out of 3 posts to fail.

### Changes — `supabase/functions/generate-post/index.ts`

**1. Add JSON repair logic before parsing**
- Strip trailing commas before `}` and `]`
- Fix unescaped newlines/quotes inside string values
- Handle truncated JSON by attempting to close unclosed braces/brackets

**2. Add a retry-with-smaller-prompt fallback**
- If the first parse fails, make a second AI call with a simplified prompt asking to regenerate just the JSON structure
- This gives the AI a second chance with clearer instructions

**3. Add better logging of the raw AI response on failure**
- Log the first 500 chars of the raw response so we can diagnose what the AI actually returned
- Currently we only see "Failed to parse" with no visibility into the actual response

### Files Modified
- `supabase/functions/generate-post/index.ts`

