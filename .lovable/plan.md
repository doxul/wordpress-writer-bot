# Rewrite top 20 Browens Gifts posts with the 3-best-products listicle (Llama only), private

## What happens
1. Take the first 20 titles from the published-posts file (newest first, e.g. "Yankees Gifts For Men", "Yeti Gifts For Men", ...).
2. Run a 20-post bulk job on browensgifts.com using the "Listicle with 3 Best Products" template with the existing **Llama 3.1 8B (all steps)** writer, all posts **private**.
3. The original 20 published posts stay untouched and live. The new versions are separate private posts so you can compare quality side by side.
4. Report back: the 20 new private posts, any failures, and exact cost (expected about $0.01 total, ~$0.0005/post).

## Technical details
- No code changes: uses the existing `llama-only` option, live (not batch).
- Insert the 20 titles as topics for browensgifts and queue one bulk job; WordPress gives the new private posts a `-2` slug since the originals exist.

## Open choice
If you'd rather replace the existing 20 posts' content in place (same URL), say so — that overwrites live posts, so it's off by default.
