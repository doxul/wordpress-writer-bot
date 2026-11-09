# Keep "Pros" and "Cons" out of the table of contents

## Why it happens
The table of contents plugin builds its list from every heading in the post. "Pros:" and "Cons:" are currently set up as small headings, so the plugin lists them.

## Change
- In the 3-best-products template only, "Pros:" and "Cons:" become regular bold text instead of headings.
- They keep the same look: bold, slightly bigger text with the same spacing as now.
- The table of contents will then list only the intro and product titles.
- Every other template stays the same.

## Check
- Add a test confirming "Pros:" and "Cons:" are no longer headings.
- Make 1 private test post on browensgifts.com and confirm they are missing from the table of contents.

## Note
This affects new posts only. Existing posts, including the knitting one, keep their current headings unless I update them. I can update the test posts already made if you want.

## Technical details
- In `supabase/functions/generate-post/listicle-top3.ts`, the `list()` helper changes from `<h4>` to `<p style="font-size:1.1rem;font-weight:700;line-height:1.5em;margin:18px 0 8px 0;">`.
- Redeploy `generate-post`.
