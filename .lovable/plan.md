# Listicle 2027: pill, spacing and numbering fixes + 50-post Economy Lite test

## 1. Layout fixes (new posts only, Listicle 2027)
- **"Our Rating" pill same size as the others**: right now the star symbols are drawn larger (about 17px) than the 13px text, so that pill is taller. Fix it by making the stars the same size as the pill text and locking the line height so every pill is the same height. The pill width/padding stays as it is.
- **All pill text 14px** (Our Rating, Price, Category, Read Reviews). Weight 500 and the color #4A5568 stay the same. The row still stays on one line on desktop and wraps under 700px.
- **Product photo**: 50px space above it.
- **Buy on Amazon button**: 50px space above and below it.
- **Product numbering**: put "1.", "2.", "3." … in front of each product title, with the same font, size and weight as the title. No "#" symbol. The numbers follow the order on the page, so they stay 1, 2, 3 after a visitor filters or sorts.
- Existing QTPie posts stay unchanged (this follows your earlier choice). Only new posts get the new look.

## 2. 50-post test run
- Take 50 of the 1,303 unused QTPie topics.
- Settings: DeepInfra batch, Listicle 2027, **Economy Lite (8B Turbo single pass)**, the 4-item fix-up threshold, the same QTPie template and color as the last run, and all posts published as **private**.
- Check one of the new posts in a browser to confirm the pills, spacing and numbering.

## 3. Cost report
Compare the new run with the 921-post Economy Turbo run (15.92M input / 7.24M output tokens over 918 posts):
- input tokens per post, output tokens per post, number of AI calls per post
- how many posts went into the fix-up round
- estimated USD per post and per 10,000 posts
- how many posts were published and how many were skipped

## Technical details
- `generate-post/listicle-2027.ts`: in `.l27-pill,.l27-stars`, change font-size to 14px; set `.l27-stars span:not(.l27-pl)` to `font-size:inherit; line-height:1`; set `.l27-imgbox` margin to `50px 0 16px`; set the buy wrapper margin to `50px 0`; add an `l27-num` span inside `h2.l27-title`, numbered with a CSS counter on visible cards (the counter must work with the WordPress-safe one-line CSS with no `*`), or let `build2027Script` set the numbers after sorting/filtering, with a server-rendered fallback number.
- Update the related tests and the AGENTS.md pill-style rule (13px → 14px).
- Deploy `generate-post`, insert the bulk job for 50 topics with `llama-lite`, and read the tokens from the job/AI usage logs.
