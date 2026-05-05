## Root cause

The "Date of Birth" cell renders the literal text `[object Object]` because somewhere upstream a JavaScript object is being coerced to a string via `String(obj)` instead of having its inner value extracted.

In `supabase/functions/generate-post/index.ts`, the Google Knowledge Panel cascade has a JSON-LD `Person` parser (around lines 1981-2007) that does:

```ts
if (!out.birthDate && item.birthDate) { out.birthDate = String(item.birthDate); ... }
if (!out.height && item.height)       { out.height = normalizeHeight(String(item.height)); ... }
if (!out.fullName && item.name)       { out.fullName = String(item.name); ... }
```

Schema.org sometimes nests these as objects, e.g.:

```json
"birthDate": { "@type": "Date", "@value": "2007-08-21" }
"height":    { "@type": "QuantitativeValue", "value": "152", "unitCode": "CMT" }
"name":      { "@language": "en", "@value": "Piper Rockelle" }
```

`String({...})` on those produces the literal `"[object Object]"`. That value then:
1. Survives `sanitizeBioField` (it's a non-empty string, not `n/a`).
2. Beats Perplexity's value in the priority merge (line 3149-3157), which just trims the cascade value and overrides.
3. Ends up rendered into the "At a Glance" table verbatim at line 3544 / 3557.

This explains why Piper Rockelle's row shows `[object Object]` for Date of Birth — her JSON-LD on a profile site exposes `birthDate` as an object rather than a plain ISO string. The same risk exists for `height`, `birthPlace`, `nationality`, `fullName`, and `profession` on any source page that uses nested schema objects.

The DuckDuckGo / Bing / Wikipedia branches already coerce with `String(...)` too, so they have the same latent bug if the upstream payload ever returns an object.

## Fix (one file: `supabase/functions/generate-post/index.ts`)

### A. Add a single helper near the top of `runBioCascade` (or just above the JSON-LD block, ~line 1980)

```ts
const toStr = (v: unknown): string => {
  if (v == null) return '';
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) {
    return v.map(toStr).filter(Boolean).join(', ');
  }
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    // schema.org / JSON-LD common shapes
    const candidate = o['@value'] ?? o.value ?? o.name ?? o.text
      ?? o.addressLocality ?? o.address ?? o.identifier;
    if (candidate != null) return toStr(candidate);
    return '';
  }
  return '';
};
```

### B. Replace every unsafe `String(item.X)` in the JSON-LD branch (~lines 1989-2003) with `toStr(...)`

Apply the same to:
- `out.fullName = toStr(item.name)`
- `out.birthDate = toStr(item.birthDate)` — then run the existing date regex normalizer to keep only `Month DD, YYYY` / `YYYY` shape, so an ISO `2007-08-21` becomes `2007` rather than the raw ISO.
- `out.birthPlace = toStr(item.birthPlace)`
- `out.nationality = toStr(item.nationality)`
- `out.height = normalizeHeight(toStr(item.height))`
- `out.profession = toStr(item.jobTitle)`

Skip assignment if the resulting string is empty.

### C. Also harden the Bing, DDG, Wikipedia, and Perplexity merge paths

- In `fetchBingKnowledge` and `fetchDuckDuckGo`, run any extracted `value`/`label` through `toStr` before regex matching.
- After Perplexity returns `bioData = JSON.parse(jsonMatch[0])` (~line 3139), normalize each field with `toStr` so that a Perplexity hallucination returning a nested object can't slip through either.

### D. Last-line defense in the at-a-glance renderer (~line 3541-3553)

Wrap each row with a final guard so even an unforeseen object can't render as `[object Object]`:

```ts
const safe = (v: unknown) => {
  const s = toStr(v);
  return s && s !== '[object Object]' ? s : 'Unknown';
};
const glanceRows = [
  { label: 'Net Worth', value: safe(headingFigure) },
  { label: 'Date of Birth', value: safe(bioData.birthDate) },
  // ...all other rows
];
```

Plus extend `sanitizeBioField` to also treat the literal string `"[object Object]"` (case-insensitive) as `Unknown`, so any already-coerced legacy values get scrubbed too.

### E. Logging

Add one log line when the JSON-LD branch encounters an object value: `JSON-LD: unwrapped <field> from object` so we can confirm the fix in production.

## Out of scope

- No template, prompt, DB, or UI changes outside the in-function HTML render.
- No changes to refinement (Mistral) prompt — invalid object inputs are now neutralized before reaching it.
- No new dependencies.

## Validation

After deploy, regenerate Piper Rockelle (`skip_duplicate_check=true`) and one or two more posts where DOB previously showed `[object Object]`. Expected:
- Logs show `JSON-LD: unwrapped birthDate from object` for affected sources.
- "Date of Birth" cell renders an actual date (e.g. `August 21, 2007`) or `Unknown`, never `[object Object]`.
- Spot-check a few existing-format figures (Ron Paul, Chuck D) to confirm no regression.
