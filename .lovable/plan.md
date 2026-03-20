

## Fix "At a Glance" Bio Data: Accurate AI Data + "Unknown" Fallback

### Problem
The bio prompt (line 1407) instructs the AI to use `"N/A"` for unknown fields, and the fallback values in the glance table (lines 1511-1519) also default to `"N/A"`. This produces unhelpful output. Additionally, the prompt could be stronger about requiring accurate, real-world data.

### Changes

**File: `supabase/functions/generate-post/index.ts`**

1. **Improve the bio prompt** (lines 1395-1407) — make it more authoritative and demand real data:
   - Emphasize: "You are an expert celebrity researcher. Use your knowledge to provide accurate, real-world biographical data."
   - Add: "Research thoroughly before answering. Provide the most accurate and up-to-date information available."
   - Change fallback instruction from `"N/A"` to `"Unknown"`: "If you genuinely cannot determine a field after careful consideration, use exactly \"Unknown\"."

2. **Update fallback values** (lines 1511-1519) — change all `|| 'N/A'` to `|| 'Unknown'`:
   - `bioData.birthDate || 'Unknown'`
   - `bioData.birthPlace || 'Unknown'`
   - `bioData.nationality || 'Unknown'`
   - `bioData.height || 'Unknown'`
   - `bioData.profession || 'Unknown'`
   - `bioData.gender || 'Unknown'`
   - Net Worth row keeps using `headingFigure || 'Unknown'`

3. **Add post-parse sanitization** (after line 1433) — replace any `"N/A"` values that older-style AI responses might still return:
   - Loop through bioData fields and replace `"N/A"`, `"n/a"`, or empty strings with `"Unknown"`

4. **Redeploy** the `generate-post` edge function.

### Summary
Two targeted edits in `generate-post/index.ts`: a better bio prompt demanding real data, and `"Unknown"` replacing `"N/A"` everywhere. One redeploy.

