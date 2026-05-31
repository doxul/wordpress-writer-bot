I found the issue: the live Fish Taco Slaw post was created by the bulk publisher, and its saved database content still contains the old recipe-card spacing (`padding:24px 32px 8px 32px`) with no `RECIPE-CARD-V3` marker. The current `generate-post` source has V3 code, but the deployed function logs still show the old build tag (`v2026-05-27-subject-proximity-guard`), so the running backend is not using the newly edited recipe renderer yet.

Plan:

1. Update the deployed recipe generator version marker
   - Change `BUILD_TAG` in `supabase/functions/generate-post/index.ts` so logs prove the corrected build is live.
   - Keep recipe template structure locked except for the previously approved bug fix around recipe-card body rendering.

2. Deploy the affected backend functions
   - Deploy `generate-post` so the V3 recipe-card HTML actually reaches the running backend.
   - Deploy `bulk-generate` as well if needed, because bulk jobs are the path creating these live posts.

3. Validate with a direct backend generation test
   - Call `generate-post` for a small recipe topic.
   - Confirm returned content contains `RECIPE-CARD-V3`.
   - Confirm returned content does not contain old recipe-card spacing (`padding:24px 32px 8px 32px`, `padding-top:8px`) or recipe-card `wp-block-list` output.

4. Validate deployed logs
   - Check `generate-post` logs for the new build tag.
   - This confirms the backend is no longer running the old function code.

5. Optional follow-up for already-published posts
   - Existing WordPress posts like `fish-taco-slaw-recipe` will not change automatically.
   - If you want, I can add/use a republish/repair path after the generator is confirmed live.