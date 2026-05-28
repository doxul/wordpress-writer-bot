Findings

- Wrong top images:
  - Article posts are inserting the selected image directly at the top of the content as an inline `<img>`.
  - The article generator currently calls `searchFeaturedImage(topic)` and accepts the first scraped Google/Bing image URL with almost no subject validation.
  - That is why Pepi Sonuga got a `Pedi_Triangle.jpg` URL and Mamoudou Athie got an unrelated church image. The scraper found an image file, but the code did not verify it belonged to the person.
  - The article response also returns `featuredImageUrl: null`, so the image is not being handled through the safer featured-image field; it is only embedded inline.

- Children showing `0`:
  - The final bio sanitizer explicitly allows pure numbers for `children`, so `0` survives and gets rendered in the At a Glance table.
  - This should be normalized to `Unknown` or `None` before rendering.

- H2 body sections still one paragraph:
  - Your custom prompts are being passed into the AI calls.
  - The previous fix only helps when the AI omits H2 headings entirely and the code has to inject them from the outline.
  - These posts already contain H2s, so that fallback does not run. The AI is following headings but still often compressing each section into one paragraph.
  - The safer fix is to add a post-processing step after heading normalization that splits long one-paragraph H2 sections into two balanced paragraphs automatically, while leaving already multi-paragraph sections alone.

- Annie Monroe date of birth as city:
  - Logs show `birthDate` was set to `Los Angeles, California` from the DDG/bio cascade.
  - The final sanitizer does not validate that `birthDate` is actually a date/year, so a city can pass through into the At a Glance table.

Implementation plan

1. Harden article image selection
   - Update `searchFeaturedImage()` / image selection logic for article posts so it does not blindly accept the first scraped image.
   - Reject obviously off-subject image URLs/domains/filenames when the URL does not contain meaningful subject tokens.
   - Prefer person-specific image results where the URL/metadata contains the subject name tokens.
   - If no safe person image is found, fall back to no inline image rather than embedding an unrelated image.
   - Return the accepted `articleImageUrl` as `featuredImageUrl` too, so downstream publishing can hot-link it consistently instead of relying only on the inline `<img>`.

2. Normalize children values
   - Add final bio cleanup before the At a Glance rows:
     - `0`, `zero`, `0 children`, `no children`, `no known children` → `Unknown` or `None`.
   - I will use `Unknown` to match the rest of this template’s missing-data convention unless you explicitly prefer `None`.
   - Keep real child names unchanged.

3. Validate date of birth
   - Add a strict `birthDate` validator before rendering:
     - Allow formats like `Month D, YYYY`, `Month YYYY`, or `YYYY`.
     - Reject location-like values such as `Los Angeles, California`.
     - If rejected, set Date of Birth to `Unknown` rather than showing the wrong value.
   - Keep Birth Place separate and unaffected.

4. Auto-split one-paragraph H2 sections
   - After `normalizeArticleHeadings()`, add a targeted post-processor for article content:
     - For each `<h2>...</h2>` section, count prose paragraphs.
     - If a section has exactly one long paragraph, split it into two balanced paragraphs at a sentence boundary.
     - Skip very short sections, tables, lists, FAQ blocks, and sections that already have 2+ paragraphs.
   - This preserves your custom prompt while enforcing the 2-paragraph visual structure when the AI compresses text.

5. Add logging for verification
   - Log when an image is rejected as off-subject.
   - Log when a one-paragraph H2 section is split.
   - Log when invalid DOB or numeric children values are normalized.

6. Verify
   - Deploy the updated `generate-post` function.
   - Regenerate Pepi Sonuga, Mamoudou Athie, and Annie Monroe.
   - Confirm:
     - Pepi/Mamoudou no longer get unrelated top images.
     - Children no longer displays `0`.
     - Annie Monroe Date of Birth no longer displays a city.
     - Body H2 sections render as two paragraphs when the generated section is long enough to split.