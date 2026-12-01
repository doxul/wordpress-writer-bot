# Tighter cons + new pill style + 10-post test

## 1. Cons that read like pros get rejected
Right now a con is only rejected when it starts with "Check / Verify…" or is too short. Some pros still slip into the cons list ("Ideal for jogging and running", "A Disney-themed board book for infants").

New rules a con must pass:
- It must describe a drawback: it needs a drawback word ("might", "may", "could", "can", "not", "no", "only", "requires", "needs", "limited", "small", "heavy", "fragile", "expensive", "difficult", "less"…), or it gets rejected.
- It's rejected if it starts like praise ("Ideal for", "Perfect for", "Great for", "Offers", "Offering", "Provides", "Features", "Includes", "A …", "An …", "Designed for", "Made with").
- It's rejected if it matches one of the same product's pros.
- If fewer than 2 good cons remain, the existing one-time repair rewrites them. The repair prompt shows the rejected lines as examples of what not to write.
- Small tests: "Ideal for jogging and running" and "A Disney-themed board book for infants" are rejected, while "Glass material could be fragile" and "Weight might be too much for small shelves" pass.

## 2. Pill row style (Our Rating, Price, category, Read Reviews)
- Pill text 16px, font weight 400 (the rating number too).
- Text color a softer black (#4A5568 instead of #2D3748).
- More space between pills: 6px → 12px.
- Pill height and padding unchanged.
- Note: 16px text plus wider gaps take more room, so on narrower content columns the row may need to wrap again. I'll keep it on one line where it fits and let it wrap below ~700px so nothing gets cut off. If you'd rather keep one line everywhere, tell me and I'll make the gap smaller instead.

## 3. Test run
- Deploy, then run 10 new QTPie topics (Listicle 2027, Economy Turbo, private), skipping very local or niche topics that Amazon can't fill.
- Report: posts made or skipped, check-style or pro-style cons still found, cost, and a screenshot of one post's pill row.

## Technical details
- `generate-post/listicle-economy.ts`: extend `isWeakCon` (praise starts, required drawback signal) and add a pro-overlap filter in `economyRows`; update tests in `listicle-economy_test.ts`.
- `generate-post/listicle-2027.ts`: `.l27-pills` gap 12px, a wrap media query at 700px; `.l27-pill,.l27-stars` font-size 16px, weight 400, color #4A5568; `.l27-pl`, `.l27-stars b` weight 400.
- New posts only; existing posts are not changed.
