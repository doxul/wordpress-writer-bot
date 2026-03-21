

## Fix Birthplace Extraction & Add Height Search Query

### Root Causes

**Birthplace (James Zenni)**: The snippets contain location info in formats like "resides in areas like Wellington, FL (13659 52nd Pl S), Lorraine, NY" — but (a) the extraction prompt fails to pick it up, and (b) the regex fallback only matches patterns like "born in [Place]", not "resides in" or address-style mentions.

**Height (all posts)**: The third search query bundles "biography profession career height" together — too broad. Perplexity returns career/profession info but skips height. Height needs its own dedicated search query like `[Name] height feet tall`.

### Changes — `supabase/functions/generate-post/index.ts`

**1. Add a 4th search query specifically for height**
- Current queries: `[name] date of birth...`, `[name] birthplace...`, `[name] biography profession career height`
- New 4th query: `[name] height how tall feet inches cm`
- Split height out of query 3: `[name] biography profession career`

**2. Add height regex fallback patterns**
After the nationality fallback, add height pattern matching on snippets:
- `5'7"`, `5 feet 7 inches`, `170 cm`, `1.70 m`, `5ft 7in`
- Convert cm/m to feet-inches format for consistency

**3. Improve birthplace regex fallback**
Add patterns to catch:
- `resides in [Place]` / `lives in [Place]`
- `from [Place], [State]` 
- `[Place], [State/Country]` near "born" or "hometown"
- Address-style: extract city + state from `Wellington, FL` patterns

**4. Strengthen extraction prompt for height**
Add explicit instruction: "For height, look for measurements in feet/inches, cm, or meters. Convert to feet and inches format (e.g. 5'7\"). Height is commonly listed on Google Knowledge Panels, Wikipedia infoboxes, and celebrity profile sites."

### Files Modified
- `supabase/functions/generate-post/index.ts`

