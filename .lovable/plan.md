## What is actually happening

The Beckham post was generated from the topic `david beckhams net worth` — note the plural `beckhams`.

The post is already emitted as Gutenberg blocks, so this is no longer the old “one HTML block” deployment issue. The failure is now in the At-a-Glance bio pipeline:

- The displayed values in the stored post are:
  - Profession: `Author`
  - Children: `Not publicly disclosed`
  - Parents: `Not publicly disclosed`
- The code has multiple bio fix layers, but they are still brittle because they depend on the cleaned subject string being correct.
- One lookup path sends the raw cleaned name (`David Beckhams`) directly to Wikidata. Wikidata returns no entity for `david beckhams`, while Wikipedia search does correct it to `David Beckham`.
- The final canonical resolver currently only corrects `fullName` and `birthPlace`. It does not re-apply authoritative Wikidata values for `profession`, `children`, or `parents`, so bad earlier values can survive.
- The generic profession regex can also pick the first broad occupation word it sees, including `author`, even when authoritative occupation data would say footballer / association football player.
- Unknown family values are intentionally converted at render time to `Not publicly disclosed`, which hides the fact that extraction failed instead of proving those facts are genuinely private.

## Plan

### 1. Normalize the subject before every public-data lookup
- Add a generic subject resolver that searches Wikipedia first and returns the canonical page title / Wikidata QID.
- Use that resolved subject for:
  - fast facts
  - bio cascade
  - final canonical resolver
  - Searlo bio queries
- This fixes typo/plural cases like `David Beckhams`, `Stephen Hawkins`, `Kyliei Jenner`, etc. without hardcoding individual names.

### 2. Expand the final canonical resolver
- Extend the current final Wikipedia/Wikidata resolver so it also pulls:
  - `profession` from Wikidata occupation claims
  - `children` from Wikidata children claims
  - `parents` from Wikidata father/mother claims
  - `spouse` from spouse claims with marriage years where available
- Apply these values after the AI/search extraction layers, so authoritative structured data wins over weak regex/LLM values.

### 3. Make profession selection safer
- Add a quality/ranking layer for occupations:
  - prefer direct Wikidata occupations over regex matches
  - prefer domain-defining professions like footballer/athlete/actor/musician/businessperson over incidental labels like author/writer/producer when multiple occupations exist
  - never let a low-confidence regex profession overwrite a structured one
- For Beckham, this should render as `Footballer` or `Former Footballer` rather than `Author`.

### 4. Stop treating missing public family facts as “fixed”
- Keep `Not publicly disclosed` only as the final display fallback.
- Before that fallback, add one last structured lookup pass for famous/public figures if children or parents are still unknown.
- Add logs that distinguish:
  - truly absent from sources
  - lookup failed / timed out
  - rejected by sanitizer
  - corrected by canonical resolver

### 5. Add a regression test harness for known public figures
- Add a small edge-function test/script covering known cases:
  - David Beckham → footballer, Brooklyn/Romeo/Cruz/Harper, David Edward Alan Beckham/Sandra Georgina West
  - Tom Cruise → actor, known children/parents
  - Jackie Chan → actor/martial artist, known family fields
- This prevents the same issue from being “fixed” in one layer and reintroduced by another sanitizer/fallback later.

### 6. Version bump and deploy verification
- Bump the build tag so the deployed function definitely refreshes.
- Deploy `generate-post` and `bulk-generate`.
- Confirm function boot logs show the new build tag.
- Regenerate the Beckham post and inspect the stored `posts.content` before publishing.

## Out of scope

- No template layout changes.
- No prompt/style changes to the locked article template.
- No changes to featured image search.
- No re-adding Perplexity or changing the Searlo cascade order.

## Expected result

A regenerated Beckham post should keep Gutenberg blocks and show accurate At-a-Glance values from authoritative structured sources, instead of letting a typo/plural topic or weak regex fallback produce `Author` / `Not publicly disclosed`.