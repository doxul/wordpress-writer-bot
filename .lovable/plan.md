## Why the rule isn't holding

Your instruction is being applied in two places — but only one of them is section-aware, and the AI prompt itself isn't strong enough.

### Issue 1 — The earlier post-processor is NOT section-aware

`supabase/functions/generate-post/index.ts` lines 7456–7485, function `normalizeNetWorthMentions`, runs **before** the final HTML sanitizer. It splits the article by **lines** (not by `<h2>`/`<h3>` sections) and rewrites any `$X million` / range on any line that contains the words "net worth".

So if the AI writes inside the "Yearly Earnings & Salary in 2026" section something like:

> "Tom earns roughly $50 million per year, contributing to his total net worth."

That single line contains "net worth", so the `$50 million` gets force-replaced with the heading figure (e.g. `$600 Million`). Result: the yearly figure on the page becomes the total net worth figure. This is exactly the symptom you're seeing on the Tom Cruise and Shah Rukh Khan posts.

The later sanitizer at line 8587 is section-aware and correctly skips earnings sections — but by then the damage is already done by the earlier pass.

### Issue 2 — The prompt is too soft

Lines 4807 / 4866 / 4890 tell the AI:

> "This rule does NOT apply to yearly earnings… those may differ from the total net worth."

That tells the AI it *may* differ — but doesn't forbid it from quoting the total net worth in that section. So the AI sometimes still writes the total net worth figure in the earnings section, which then matches the rule and looks "correct" but defeats the purpose.

## Fix plan

1. **Make `normalizeNetWorthMentions` section-aware** (lines 7456–7485). Mirror the final-sanitizer logic:
   - Split the HTML by `<h2>` / `<h3>` headings.
   - For each chunk, detect the heading text and test it against the same `EARNINGS_HEADING_RE` already defined at line 8594 (`/yearly|annual|salary|earnings|per\s*(?:year|film|movie|episode|project|show|match|season|fight)|income/i`).
   - If the chunk's heading is an earnings/salary section → leave the chunk untouched.
   - Otherwise → run the existing range + single-figure replacement.
   - Apply to `articleContent`, `introSectionContent`, and `section2Content`.
   - Extract `EARNINGS_HEADING_RE` to a single module-level constant so both passes share one source of truth.
   - Log: `Post-processing: normalized net worth figures to <figure>; skipped <N> earnings/salary section(s)`.

2. **Strengthen the prompt instruction** (lines 4807, 4866, 4890). Replace the soft "may differ" wording with an explicit rule:

   ```
   IMPORTANT — Net worth figure rule:
   • The total net worth is exactly ${headingFigure}. Use this exact figure
     wherever you mention total / overall / cumulative net worth.
   • In ANY section whose heading mentions "Yearly Earnings", "Annual Salary",
     "Income in <year>", "Per Film / Per Project / Per Episode / Per Match",
     "Endorsements", "Brand Deals", or any other per-year / per-project figure:
        – Do NOT quote, restate, or reference the total net worth figure.
        – Write ONLY about the realistic annual / per-project amount for that
          specific income stream.
        – Do not use the phrase "net worth" in these sections at all.
   ```

   Apply the same wording in all three prompt locations.

3. **Bump `BUILD_TAG`** to `v2026-06-03-yearly-earnings-section-isolated` and let the function redeploy.

4. **Verification.** Republish Tom Cruise and Shah Rukh Khan. In edge logs, confirm both:
   - `Post-processing: normalized net worth figures to <figure>; skipped 1 earnings/salary section(s)`
   - `Final HTML sanitizer: normalized net-worth figures to <figure>; skipped 1 earnings/salary section(s)`
   Then visit both posts and confirm the "Yearly Earnings & Salary in 2026" body shows a realistic annual figure (e.g. `$50 million per year`), not the total net worth.

## Out of scope

- No changes to template structure, At a Glance, featured images, or any other section.
- No changes to the heading figure extraction logic itself — the total-net-worth normalization rule still applies everywhere outside earnings/salary sections.
