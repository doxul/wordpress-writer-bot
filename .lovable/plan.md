## What is actually happening

These posts were generated at **2026-06-02 10:35 UTC** in the latest bulk job, and the saved database rows confirm the bad values are in the generated HTML itself — this is not a WordPress display/cache issue.

### 1. Tom Cruise old image
The selected image URL is:

```text
people.com/.../tom-cruise-top-gun-1986-...
```

The current image search still allows an old on-subject image as a fallback when it cannot find a “fresh” on-subject result. So even though old-image detection exists in code, the logic still says: “if nothing better is found, use the old image.” That is why the 1986 Top Gun image can still win.

### 2. Birthplace still missing region/country
For Tom Cruise, the table shows only `Syracuse`; for Jackie Chan it shows `Victoria Peak, Australia`.

There are two causes:

- The current Wikidata enrichment is too shallow. It takes the immediate place label, then tries one admin/country lookup, but it does not robustly walk/validate the place hierarchy.
- The reconciliation with Wikipedia infobox data is not strong enough. Jackie’s article body correctly says Hong Kong, but the table path still trusts the bad structured value.

### 3. Children/parents are being erased even when source data exists
Wikidata does have the missing family data:

```text
Tom Cruise parents: Thomas Cruise Mapother III, Mary Lee Pfeiffer
Tom Cruise children: Suri Cruise, Isabella Jane Cruise, Connor Cruise

Jackie Chan parents: Charles Chan, Lee-Lee Chan
Jackie Chan children: Jaycee Chan / Etta Ng style data depending source labels

Shah Rukh Khan spouse: Gauri Khan
Shah Rukh Khan children: Aryan Khan, Suhana Khan, Abram Khan
Shah Rukh Khan parents: Taj Mohammed Khan, Lateef Fatima
```

The generator’s final sanitizer is the main bug here. It rejects spouse/children/parents if the value contains the subject’s last name. That was added to prevent self-contamination, but it is wrong for real families because relatives often share the same surname:

```text
Suri Cruise contains “Cruise” → rejected
Thomas Cruise Mapother III contains “Cruise” → rejected
Aryan Khan contains “Khan” → rejected
Charles Chan contains “Chan” → rejected
```

After that, the table renderer masks the failure as `Not publicly disclosed`.

### 4. Jackie Chan full name still non-English
The code now contains a Latin-script guard, but this published post still rendered `陳港生`. That means either:

- the deployed generator version that created the 10:35 job did not include the latest guard yet, or
- another downstream merge/render path still allowed the non-Latin value before final output.

Either way, the fix needs a deployment/version check plus a final hard guard immediately before rendering.

## Plan to fix it properly

1. **Add a generator version log**
   - Add a clear `generate-post version` log line so we can prove future posts are using the latest deployed code.

2. **Fix featured image selection**
   - Treat old/movie-era image URLs as disallowed, not acceptable fallbacks.
   - Bias queries toward `current year`, `latest`, `recent`, `red carpet`, `2026`, `2025`.
   - If all search sources only return old/movie-still images, publish without a featured image rather than using an obviously old one.

3. **Fix family-field sanitizer**
   - Remove the blanket “contains subject last name” rejection.
   - Replace it with a stricter self-match check that only rejects the subject’s own full/stage/legal name, not relatives sharing a surname.
   - Keep the existing junk/status phrase protections.

4. **Make Wikidata family data authoritative for public figures**
   - Prefer structured Wikidata `P26`, `P40`, `P22`, `P25` for spouse, children, and parents.
   - Do not let later Searlo/Mistral/body-mining overwrite good structured names with `Unknown` or generic text.

5. **Fix birthplace hierarchy and validation**
   - Resolve place of birth to `City, Region, Country` reliably.
   - Normalize examples like `United States of America → USA`, `Hong Kong / British Hong Kong / Hong Kong, China → Hong Kong`.
   - Cross-check against Wikipedia/intro text and reject impossible mismatches like `Victoria Peak, Australia`.

6. **Enforce English/Latin full name at final render**
   - If `fullName` contains CJK/Cyrillic/Arabic/etc., render the English Wikidata label or cleaned topic name instead.
   - For Jackie Chan, this should render `Jackie Chan` or a Latin birth-name alternative, never `陳港生`.

7. **Validate with the exact three cases before finishing**
   - Generate/test Tom Cruise, Jackie Chan, and Shah Rukh Khan through the function.
   - Confirm:
     - Tom: recent/non-1986 image; `Syracuse, New York, USA`; children/parents populated.
     - Jackie: English full name; `Victoria Peak, Hong Kong`; parents populated.
     - Shah Rukh Khan: spouse, children, and parents populated.

8. **Republish/regenerate the affected posts if you want these live URLs corrected**
   - Code fixes only affect future generations.
   - The existing WordPress URLs need to be republished or regenerated after the generator is fixed.