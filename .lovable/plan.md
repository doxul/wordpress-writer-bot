# Rewrite Browens Gifts top posts in place with DeepSeek

## Before starting
- Wait for your uploaded list of 500+ top posts. Match each row to its live post (by link or slug), skip the 5 already rewritten, and tell you about any rows that can't be matched.

## Step 1: Catch more vague product names
- Add words like "excitement" (and similar mood or occasion words that don't name an item) to the vague-name check, so names like "Excitement Stand" get redone.
- Add a small test for it.

## Step 2: Bulk in-place rewrite
- Same setup as the "-3" run: DeepSeek V4 Flash 0731 on DeepInfra for every step, with all current safeguards (exact-title Amazon search, Amazon order top 3, gender filter, name checks, proper capitals, stray-line cleanup).
- Each post is replaced on the spot. Only the post text changes. Title, web address, featured image, author, categories, publish date and status stay the same.
- Links each post already had to other Browens Gifts posts are carried over.
- A backup of every post's old text is saved in the app's database (not temporary storage), so any post can be put back.
- After each update, the title, web address, featured image and author are checked. Any post that doesn't match is reported, not retried endlessly.
- Runs a few posts at a time, so it takes roughly 2–4 hours.

## Cost
- About $0.0013 per post, so roughly $0.70–$0.90 for 500–650 posts.

## After the run
- Report: posts done, failures, exact cost, and any weak names left.
- Note: Cloudflare may show old text for up to 4 hours per page unless the cache is purged.
