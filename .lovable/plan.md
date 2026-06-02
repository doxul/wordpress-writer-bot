I checked the two live posts, the saved database rows, and the generator/publisher code paths. The issue is not WordPress cache for the table values: the bad values are saved inside the generated post HTML.

## What is happening now

### Tom Cruise birthplace
Live row:

```text
Birth Place: July 3, 1962 (age 63), Syracuse, New York, U.s
```

Root cause:

- The birth-place extractor is still allowed to parse the combined `Born` field from Google/Bing-style knowledge text.
- That combined field contains date + place in one string, so the date is leaking into `birthPlace`.
- The final city hierarchy fix runs too early and only corrects clean city tokens like `Syracuse`; it does not first remove the leaked date prefix.
- The title-case formatter then changes `U.S` / `U.S.` into `U.s`, so even when the country is detected, it renders incorrectly instead of `USA`.

### Tom Cruise children and parents
Live row:

```text
Children: Unknown
Parents: Unknown
```

Root cause:

- Wikidata does have the correct family data, but later final HTML sanitizing still rejects family rows if they contain the subject’s last-name token.
- This exact old bug still exists in one later sanitizer block even though it was removed from an earlier sanitizer.
- So values like `Suri Cruise`, `Connor Cruise`, and `Thomas Cruise Mapother III` can still be replaced with `Unknown` at the very end.

### Shah Rukh Khan spouse, children, parents
Live row:

```text
Spouse: Unknown
Children: Unknown
Parents: Unknown
```

Root cause:

- The same final sanitizer/backstop is still too aggressive for people sharing a surname.
- The validation also treats some valid family formats as invalid unless they match a narrow person-name pattern.
- For Shah Rukh Khan, correct values such as `Gauri Khan`, `Aryan Khan`, `Suhana Khan`, `AbRam Khan`, `Meer Taj Mohammed Khan`, and `Lateef Fatima Khan` are vulnerable to being stripped or rejected because they overlap with `Khan`.

### Shah Rukh Khan top image
Saved database row has:

```text
featured_image_url: https://images.indianexpress.com/2026/01/shah-rukh-khan-riyadh.jpg?w=1600
```

I also checked the URL and it returns a valid JPEG. The fetched live page markdown also shows an image at the top. So this one is different from the table issue:

- The generator did select an image.
- The database saved the image URL.
- The publisher should inject it as an inline hot-linked image.
- If it appears missing in your browser, the most likely cause is the WordPress/rendering layer, cache, lazy loading, hotlink display behavior, or browser/ad-block behavior rather than no image being generated.

That said, the current image system is still fragile because it hot-links external images directly. If the external host changes behavior or blocks display, the image can fail even though the URL exists.

## Why previous fixes did not fully work

The previous fixes patched individual stages, but this generator has several independent stages that can overwrite or sanitize the same fields:

1. Wikidata/Wikipedia extraction
2. Google/Bing/DDG/Searlo extraction
3. Mistral refinement
4. body mining fallback
5. final family sanitizer
6. final HTML sanitizer
7. publisher image injection

I fixed earlier stages, but one later sanitizer still contained the old “contains subject last name” rejection behavior. Because it runs at the end, it can erase correct values after they were already fixed upstream.

Also, there is no dedicated regression test for the exact public-figure cases, so a change can appear correct in one part of the function but still fail after final rendering.

## Implementation plan

### 1. Fix birthplace normalization at the final render stage
- Add a final `normalizeBirthPlaceDisplay()` function before the At-a-Glance table renders.
- Strip leaked date/age prefixes from `birthPlace`, e.g. `July 3, 1962 (age 63), Syracuse...` → `Syracuse...`.
- Normalize all US variants to `USA`, never `U.s`.
- Apply city hierarchy after cleanup, not before cleanup.
- Confirm Tom renders exactly:

```text
Syracuse, New York, USA
```

### 2. Remove the remaining surname-based family rejection
- Delete the final HTML sanitizer condition that rejects `Spouse`, `Children`, or `Parents` just because the row contains the subject’s last name.
- Keep only true self-match checks, e.g. reject `Tom Cruise` as Tom Cruise’s child, but allow `Suri Cruise`.

### 3. Make structured family data protected once found
- Mark Wikidata/Wikipedia family values as authoritative.
- Prevent later Mistral/body-mining/final-sanitizer passes from downgrading real structured family values to `Unknown`.
- Preserve valid known family rows for Tom Cruise and Shah Rukh Khan.

### 4. Relax valid family formatting safely
- Allow comma-separated full names, marriage annotations, and child lists with count + names.
- Do not require every child list to match one narrow regex.
- Still reject junk like `Biography`, `Net Worth`, `Unknown`, `private`, or sentence fragments.

### 5. Add exact regression tests/debug checks for the three known cases
Validate generated output for:

```text
Tom Cruise
- Birth Place: Syracuse, New York, USA
- Children: Suri Cruise, Isabella Jane Cruise, Connor Cruise or equivalent public list
- Parents: Thomas Cruise Mapother III, Mary Lee Pfeiffer

Shah Rukh Khan
- Spouse: Gauri Khan
- Children: Aryan Khan, Suhana Khan, AbRam Khan
- Parents: Meer Taj Mohammed Khan, Lateef Fatima Khan

Jackie Chan
- Full Name: English/Latin only
- Birth Place: Victoria Peak, Hong Kong
- Parents: Charles Chan, Lee-Lee Chan
```

### 6. Improve image visibility diagnostics
- Keep the current hot-link strategy because project memory says featured images must be search-result hot-links.
- Add logging that records whether the selected image URL was injected into WordPress content.
- For the SRK case, treat it as a display/publish verification issue, not an image-selection miss, because the image URL exists and responds.

## Expected result after implementation

Future regenerated/republished posts should no longer show:

```text
July 3, 1962 (age 63), Syracuse, New York, U.s
Unknown family rows for famous public figures
```

Existing WordPress posts will still need to be regenerated/republished after the code fix, because their current bad table values are already saved into WordPress.