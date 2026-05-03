## Goal
Instead of one generic `"{name} biography ..."` Searlo call for all missing "At a Glance" fields, run **field-specific queries** that mirror how a human would search, then extract that field (plus any obvious bystander fields) from the snippets. This produces far more relevant snippet text and meaningfully reduces "Unknown" values on niche figures like *Bryan the Diamond*.

## Single-file change: `supabase/functions/generate-post/index.ts`

### 1. Raise the Searlo call cap
Targeted queries can fire several times. Bump the cap so we have enough headroom while keeping a guard:
```ts
const SEARLO_MAX_CALLS = 8;
```

### 2. Replace the generic bio-fill block in `runBioCascade`
Today (~line 2786) we run one combined query. Replace it with a **prioritized list of targeted probes**, each gated on the relevant field still being missing:

```ts
const probes: Array<{ keys: string[]; query: string }> = [
  { keys: ['fullName'],                              query: `${name} real name full name` },
  { keys: ['birthDate','birthPlace','nationality'],  query: `${name} date of birth and birthplace` },
  { keys: ['height'],                                query: `${name} height feet` },
  { keys: ['profession'],                            query: `${name} profession occupation career` },
  { keys: ['spouse'],                                query: `${name} wife husband spouse married` },
  { keys: ['children'],                              query: `${name} children kids` },
  { keys: ['parents'],                               query: `${name} parents mother father` },
  { keys: ['gender'],                                query: `${name} biography` }, // pronoun inference
];

for (const probe of probes) {
  if (searloCallCount >= SEARLO_MAX_CALLS) break;
  const stillNeeded = probe.keys.some(k => !merged[k]);
  if (!stillNeeded) continue;
  const j = await fetchSearloWeb(probe.query, { timeoutMs: 10000, retries: 1 });
  if (!j) continue;
  const sn = extractSearloSnippets(j);
  if (sn) merge(sn, `searlo-bio:${probe.keys[0]}`);
}
```

The existing `merge()` already skips fields that are populated, so each probe only fills holes — Wikipedia/Wikidata still win.

### 3. Tighten the spouse regex (cleanup from previous pass)
`extractSearloSnippets` currently produced false positive `"where shall we go"` for the spouse field on Bryan the Diamond. Anchor it more strictly:
- Drop the bare `\bmarried\s+...` pattern (too loose).
- Require either an explicit "Spouse:" / "wife is" / "husband is" label, or `(m. YYYY)` proximity.
- Reject capture if the captured tokens contain a stop-word like `where|what|when|shall|will|can|the|a|an`.

### 4. Logging
Each probe logs which key it targeted and how many items came back (using existing `console.log` in `fetchSearloWeb`). Add a single end-of-cascade log:
```ts
console.log('Searlo bio-fill: calls=', searloCallCount, 'filled=', Object.keys(merged).join(','));
```

## Cost / latency
- Worst case (nothing found anywhere else): up to 8 Searlo calls. Each is 10s timeout + 1 retry, but they run sequentially **after** the parallel Bing/DDG/Wikipedia block, so the 50s edge function budget remains comfortable for typical cases (most probes short-circuit because Wikipedia already filled the field).
- Wikipedia-complete figures (e.g., Tom Cruise) → 0 Searlo calls. Unchanged.
- Bryan the Diamond → expected 4–6 targeted calls.

## Validation
1. Regenerate **Bryan the Diamond** with `skip_duplicate_check=true`. Check edge function logs for `searlo-bio:*` entries and confirm `birthDate`, `birthPlace`, `nationality`, `profession`, `gender` are populated.
2. Regenerate **Tom Cruise**. Confirm 0 Searlo calls fired (`Searlo bio-fill: calls= 0`).
3. Confirm spouse no longer shows `"where shall we go"` style false positives.

## Out of scope
- No template, prompt, DB, UI, or bulk-generation changes.
- No new providers or extractor logic for non–At-a-Glance fields.
- Wikipedia/Wikidata extractors unchanged.
