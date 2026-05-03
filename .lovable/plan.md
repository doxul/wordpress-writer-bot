## Why "Nationality: Unknown" on Bryan the Diamond

From the latest edge logs for `bryan the diamond`:

```
Bio final data: {
  "birthPlace": "Orlando, Florida, United States. He is known for his videos",
  "nationality": "Unknown",
  ...
}
Searlo LLM fallback filled: fullName,profession
```

Two bugs:

1. **Nationality regex is strict-demonym only.** It matches `American`, `British`, etc. as standalone words. Bryan's snippets say "Orlando, Florida, United States" — the country name is present but the demonym word "American" isn't, so the regex misses.
2. **The LLM fallback is told "do not guess".** It correctly refuses to invent `American` from "United States" because the snippet doesn't say it explicitly. So it returns `Unknown` for nationality even when birthplace clearly implies it.
3. **Bonus**: `birthPlace` got polluted with a trailing fragment ("…United States. He is known for his videos"). The birthplace extractor doesn't stop at sentence boundary.

## Fix (all in `supabase/functions/generate-post/index.ts`, no other files)

### 1. Derive nationality from birthPlace country (final fallback)
Right after the existing nationality regex pass (~line 3074), add a deterministic country→demonym lookup. If `bioData.nationality` is still `Unknown`/empty AND `bioData.birthPlace` is known, scan the birthplace string for a country/region (or US state) and map it:

- `United States` / `USA` / `U.S.` / any of the 50 US state names → `American`
- `United Kingdom` / `UK` / `England` / `Scotland` / `Wales` / `Northern Ireland` → `British`
- `Canada` → `Canadian`, `Australia` → `Australian`, `India` → `Indian`, `Germany` → `German`, etc. (cover the same ~60 countries already in the demonym regex on line 3064, just inverted).

Log: `Bio fallback: derived nationality = American from birthPlace = Orlando, Florida, United States`.

### 2. Loosen the Searlo LLM prompt for nationality only
In the user prompt (~line 2857), change the nationality line from:
```
- nationality: e.g. "American"
```
to:
```
- nationality: demonym (e.g. "American", "British"). If the snippets state a country of birth or residence (e.g. "United States", "Florida", "London"), infer the demonym from that. Only use "Unknown" if no country/region is mentioned at all.
```
Keep the system prompt's "do not guess" rule for every other field.

### 3. Clean birthPlace tail
In the birthPlace regex/extraction step (the path that produced `"Orlando, Florida, United States. He is known for his videos"`), after extraction:
- Cut at the first `. ` (sentence end) or at any `.` followed by an uppercase letter.
- Strip trailing connectors: `\s+(?:and|in|where|known|who|is|was)\b.*$` → "".
- Cap to 80 chars.

This stops the "He is known for his videos" tail from showing up in the At a Glance card and lets the country-→demonym mapper see a clean "United States".

### 4. (Optional, while we're here) re-run nationality derivation AFTER cleanup
Order matters: clean birthPlace → run demonym map → sanitize. Move the new fallback below the cleaning step so it sees the cleaned country.

## Validation

Regenerate **Bryan the Diamond** with `skip_duplicate_check=true`. Expect logs:

- `Bio fallback: derived nationality = American from birthPlace = Orlando, Florida, United States`
- `Bio final data` showing `nationality: "American"` and `birthPlace: "Orlando, Florida, United States"` (no trailing junk).

Tom Cruise should be unchanged (Wikidata already wins for him).

## Out of scope
- No template, prompt-template, DB, UI, or bulk-generation changes.
- No new providers or new Searlo calls — pure post-processing on data already collected.
