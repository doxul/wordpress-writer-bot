## Goal
For the "At a Glance" section, run Searlo on **every field still missing** after Wikipedia/Wikidata/Bing/DDG/Google so we ship far fewer "Unknown" values.

## Changes (one file: `supabase/functions/generate-post/index.ts`)

### 1. Raise Searlo call cap from 3 → 4
We currently use up to 2 calls (entity + site:-socials). Add headroom for the new bio-fill call.
```ts
const SEARLO_MAX_CALLS = 4;
```

### 2. Extend `extractSearloSnippets` to cover all "At a Glance" fields
Today it only pulls `spouse`, `children`, `parents`, `height`. Add regex extractors for the remaining bio fields so they can be filled from Searlo snippets too:
- `fullName` — `"Full name: …"`, `"born <FullName>"`, title-line capitalization
- `birthDate` — `"born <Month DD, YYYY>"`, `"(b. <date>)"`, `"DOB: <date>"`
- `birthPlace` — `"born … in <City>, <State/Country>"`, `"birthplace: …"`
- `nationality` — `"American"`, `"British"`, etc. + `"nationality: …"` (whitelist of common demonyms)
- `profession` — `"is a/an <profession>"`, `"<Name> is a <X> and <Y>"`, `"occupation: …"`
- `gender` — infer from pronouns ("he/his/him" → Male, "she/her/hers" → Female) when explicit gender absent

### 3. Add a final Searlo bio-fill pass in the cascade
After the existing Searlo entity call + site-socials call, if **any** of the at-a-glance fields are still missing, run one targeted Searlo query and re-run the snippet extractor:
```ts
const atGlanceKeys = ['fullName','birthDate','birthPlace','nationality','height',
                      'profession','gender','spouse','children','parents'];
const stillMissingFacts = atGlanceKeys.filter(k => !merged[k]);
if (stillMissingFacts.length > 0) {
  const factQuery = `${name} biography ${stillMissingFacts.slice(0,5).join(' ')}`;
  const j3 = await fetchSearloWeb(factQuery, { timeoutMs: 12000, retries: 1 });
  if (j3) merge(extractSearloSnippets(j3), 'searlo-bio');
}
```

The query is dynamic — it asks Searlo specifically for the fields we don't have yet, which keeps the snippet text relevant.

### 4. Extractor merge order (no change to merge logic)
`merge()` already skips fields that are already populated, so the new pass only fills holes — never overrides Wikipedia/Wikidata data.

## Cost / latency

- Worst case: 3 Searlo calls per generation (entity + site-socials + bio-fill). Cap raised to 4 leaves one slot of safety.
- Each call has its own timeout (8s primary, 12s + retries on the secondaries). All execute *after* the parallel Bing/DDG/Wiki block, so the 50s edge function budget still has plenty of room.
- For a figure like Tom Cruise (Wikipedia complete), zero Searlo calls fire — unchanged.

## Validation

- Regenerate Bryan the Diamond → expect `birthDate`, `birthPlace`, `profession`, `nationality` to now be populated from `searlo-bio` or `searlo-snippets`.
- Regenerate a known figure (Tom Cruise) → expect zero new Searlo calls (cascade short-circuits).
- Inspect `Bio source map:` log line; new source label `searlo-bio` should appear for filled fields on niche figures.

## Out of scope
- No template, prompt, DB, UI, or bulk-generation changes.
- No new providers; Perplexity untouched.
- The existing locked extractors (Wikipedia infobox, Wikidata) are unchanged.
