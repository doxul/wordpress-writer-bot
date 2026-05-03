## Goal
For figures like *Bryan the Diamond*, the targeted Searlo probes already fire (`birthDate`, `birthPlace`, `nationality`, `profession`, …) but the data never reaches the post. Logs show two distinct failures:

1. Almost every Searlo call returns **HTTP 429** (rate limited) → empty snippets.
2. When snippets DO come back, `extractSearloSnippets` only matches narrow regex patterns (`Birthplace:`, `Nationality:`, `born on Month DD, YYYY`, etc.). Real Google snippets ("Bryan the Diamond is a 27-year-old American rapper from Atlanta, GA…") slip through.

Both fixes live in **`supabase/functions/generate-post/index.ts`** — no DB, prompt, template, or UI changes.

## Single-file changes

### 1. Stop hitting Searlo 429
In `fetchSearloWeb` (~line 2442):
- Add a small **inter-call gap** (~600 ms) before every Searlo request (not just on retries) so back-to-back probes don't trip the rate limiter.
- On `status=429`, **always retry at least once** with a longer backoff (2.5 s → 6 s), even when `retries` was passed as 0. Cap at 2 extra attempts.
- Log the retry: `Searlo: 429 retry in Xms for query=…`.

This is the highest-leverage fix — the current logs show 6 of 8 probes failing purely because of 429.

### 2. Reorder probes so bio fields come first
In `runBioCascade` (~line 2750), before the targeted probes block:
- Move the **dedicated socials site:-scoped query** (line 2777) to run **after** the per-field bio probes, not before.
- Reason: today the socials probe burns 1 call (with `retries: 2`, which can re-hit the 429 budget) *before* the bio probes start. For Bryan, socials were already harvested from the initial Searlo call, so the dedicated socials probe is wasted quota.
- Gate the socials probe stronger: only run if **2+** socials are still missing (current is `>= 1`).

### 3. LLM fallback over Searlo snippets (the real fix)
After the targeted probes loop finishes, add a small step:

```
const stillMissingBio = ['fullName','birthDate','birthPlace','nationality',
                         'height','profession','spouse','children','parents','gender']
                        .filter(k => !merged[k]);
if (stillMissingBio.length > 0 && searloRawSnippets.length > 0) {
  // Concatenate ALL snippet text harvested across every Searlo probe
  // (we already have the raw items inside each `j` returned). Pass to Lovable AI
  // (google/gemini-2.5-flash) with a strict prompt:
  //   "From these search snippets about <name>, extract ONLY these fields if
  //    explicitly supported. Reply JSON. Use 'Unknown' if not stated."
  // Merge result with source 'searlo-llm'.
}
```

To make this work, accumulate the snippet text inside `runBioCascade`:
- Keep a `searloRawSnippets: string[]` array.
- After every `fetchSearloWeb` call inside the probes loop (and the initial name call), push `items.map(i => `${i.title}. ${i.snippet}`).join('\n')` into it.
- The LLM call uses the existing `LOVABLE_API_KEY` path already used elsewhere in the file (model `google/gemini-2.5-flash`, ~600-token output, 12 s timeout). One call max.

This recovers all the cases where Searlo returned good text but the regex didn't match — which is most of the long tail (rappers, streamers, micro-influencers).

### 4. Tighten the bad `parents` capture
Logs show `"parents":"Chris and"` for Bryan — the regex `\bson\s+of\s+([A-Z]…(?:\s+and\s+[A-Z]…)?)` captured a truncated fragment.
- Reject captures that end in a stop-word like `and|or|the|of|with|but` or are shorter than 6 chars.
- Reject captures that contain no surname (require ≥ 2 words on each side of `and` when "and" is present).

## Validation
1. Regenerate **Bryan the Diamond** (`skip_duplicate_check=true`). Expect logs:
   - `Searlo: 429 retry in 2500ms …` (or similar) showing successful retry.
   - `searlo-llm` appearing in the Bio source map.
   - `birthDate`, `birthPlace`, `nationality`, `profession` populated in `Bio final data`.
2. Regenerate **Tom Cruise**. Expect `Searlo bio-fill: calls= 0` (Wikipedia still wins) — no regression.
3. No new Edge Function timeouts; the LLM fallback adds at most one ~10 s call and only when needed.

## Out of scope
- No template, prompt-template, DB, UI, or bulk-generation changes.
- Wikipedia/Wikidata/DDG/Bing extractors unchanged.
- No new providers; the LLM call uses the existing Lovable AI Gateway.
