I found why Tom Cruise and Shah Rukh Khan still show `Unknown` while Mamoudou Athie works.

Root causes:

1. **Tom Cruise height is present but rejected**
   - Wikidata returns Tom Cruise’s height as `+170` with a centimeter unit.
   - The generator currently assumes Wikidata height amounts are meters only, so it accepts values between `0.5` and `3`.
   - `170` fails that meter-range check and is discarded, even though it should become `5'7" (170 cm)`.

2. **Shah Rukh Khan has no Wikidata height field**
   - His Wikidata record does not expose height through the `P2048` field.
   - So the generator has to rely on scraped snippets/search results.

3. **Famous people can accidentally skip the height fallback**
   - The cascade marks a bio as “sufficient” when it has core facts like birth date, birthplace, spouse, and enough social links.
   - Famous people often have those fields filled early from Wikidata/social data, so the generator skips the later targeted Searlo/height probes even if `height` is still missing.
   - Lesser-known Mamoudou Athie did not hit that early “sufficient” shortcut, so the targeted `height feet tall` probe ran and filled his height.

Plan to fix:

1. **Make Wikidata height unit-aware**
   - If Wikidata returns meters like `1.70`, convert from meters.
   - If it returns centimeters like `170`, convert from centimeters.
   - Keep rejecting impossible values.

2. **Do not let “bio sufficient” skip missing height**
   - Update the early sufficiency shortcut so a missing height still triggers a height-only repair path.
   - Avoid rerunning unnecessary spouse/children/social lookups.

3. **Add a final focused height fallback**
   - If height is still `Unknown`, run one targeted height query and pass the resulting snippets through the centralized `extractHeight()` parser.
   - Use sources like Wikipedia/IMDb/FamousBirthdays snippets first, not broad net-worth/news results.

4. **Add clear logs**
   - Log whether height came from Wikidata meters, Wikidata centimeters, infobox, IMDb, Searlo height probe, or final height fallback.

Expected result after regeneration:
- Tom Cruise should show about `5'7" (170 cm)`.
- Shah Rukh Khan should no longer be skipped just because other fields were complete; the focused height fallback should populate his widely listed height when snippets include it.