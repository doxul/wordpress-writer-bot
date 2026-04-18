

## Add Spouse, Children, Parents rows to "At a Glance" table

### Changes in `supabase/functions/generate-post/index.ts`

**1. Extend bio search queries (~line 1594)**
Add 1 query for family info:
- `${bioSearchName} spouse wife husband children parents family`

**2. Extend `bioData` type and extraction prompt (~lines 1623, 1625-1651)**
Add three new fields to JSON: `spouse`, `children`, `parents`. Instruct AI:
- spouse: full name(s), include marriage years if found (e.g. "Katie Holmes (m. 2006–2012), Nicole Kidman (m. 1990–2001)")
- children: comma-separated full names
- parents: comma-separated father, mother
- Return "Unknown" only if truly absent

**3. Sanitize new fields (~line 1778-1784)**
Add `bioData.spouse/children/parents = sanitizeBioField(...)`

**4. Add three new rows to `glanceRows` (line 1862-1871)** — after Profession, before Gender, add:
```
{ label: 'Spouse', value: bioData.spouse || 'Unknown' },
{ label: 'Children', value: bioData.children || 'Unknown' },
{ label: 'Parents', value: bioData.parents || 'Unknown' },
```

### Notes
- No layout, styling, color, or other template logic touched
- No regex fallback for these fields (low value, often noisy) — rely on Perplexity extraction; defaults to "Unknown" as requested
- All other templates (Listicle, Recipe, Infolist) untouched — net worth template only

