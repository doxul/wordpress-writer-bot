# Rewrite Browens Gifts top posts in place with DeepSeek

## The list
- Your file has 586 rows: 570 posts, plus 16 that aren't posts (6 broken links, 5 categories, 4 pages, 1 author page). Only the 570 posts are used.
- The 5 posts already rewritten in the "-3" run are skipped, leaving about 565.
- Each row is matched to its live post by web address. Any that can't be matched are listed in the report, not guessed.

## Step 1: Catch more vague product names
- Add words like "excitement" (and similar mood or occasion words that don't name an item) to the vague-name check, so names like "Excitement Stand" get redone.
- Add a small test for it.

## Step 2: Bulk in-place rewrite
- Same setup as the "-3" run: DeepSeek V4 Flash 0731 on DeepInfra for every step, with all current safeguards (exact-title Amazon search, Amazon order top 3, gender filter, name checks, proper capitals, stray-line cleanup).
- Each post is replaced on the spot. Only the post text changes. Title, web address, featured image, author, categories, publish date and status stay the same.
- Links each post already had to other Browens Gifts posts are carried over.
- A backup of every post's old text is saved in the app's database, so any post can be put back.
- After each update, title, web address, featured image and author are checked. Any post that fails is reported after a limited number of retries.
- Runs a few posts at a time; roughly 2–4 hours total.

## Cost
- About $0.0013 per post, so roughly $0.75 for 565 posts.

## After the run
- Report: posts done, failures, unmatched rows, exact cost, and any weak names left.
- Cloudflare may show old text for up to 4 hours per page unless the cache is purged.
