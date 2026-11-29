# Fix the deals countdown and the broken filter bar (Listicle 2027)

## What went wrong
The post that was just saved has a second small script sitting right after the deals box and right before the filter bar. That script is new.
- WordPress reworks the post text before showing it. It can wrap or split pieces of the script, and characters like "<" in the script can make it read part of the code as page markup. When that happens the countdown code never starts, so it stays at 00h 00m 00s.
- The filter bar comes straight after that script, so the damaged markup lands on it. That's why the filters now sit stacked one under another instead of in one line.
- The filter script that was already there kept working before this change, so it's a safe place for the countdown code too.

## The fix
1. Remove the separate deals script.
2. Move the countdown and the "hide after the sale ends" logic into the existing filter script, which already runs on your pages. It finds the deals box by its name, not by its position, so extra paragraphs or line breaks from WordPress can't break it.
3. Write the timer code without the characters WordPress tends to change.
4. Make the deals box and filter bar markup sturdy against WordPress line-break handling:
   - one compact line each
   - no blank lines inside
   - a CSS rule that hides any stray empty paragraphs WordPress adds inside the filter bar
5. Fix existing posts that already have the deals box (the 44-year-old man post and any others from today). Rebuild just those two parts in place and update only the post content in WordPress. Titles, links, images and products stay unchanged.

## Checks
- A test confirms the post has a single script and no "<" or "&&" inside it.
- A page test with a WordPress-style line-break pass applied checks two things: the timer counts down, and the filter bar stays on one line.
- After the fix I'll recheck the live qtpiegifts page. If Cloudflare still shows the old copy, that page's cache needs a purge.

## Technical details
- `listicle-2027.ts`: `renderDealsBox` drops its `<script>`; `build2027Script` gains `initDeals(root)`, which runs `querySelectorAll('.l27d')`, uses `>` comparisons only and nested `if`s instead of `&&`, and ticks with `setInterval`.
- Add `.l27-filters>p:empty,.l27-filters br{display:none}` and collapse whitespace in `build2027FilterBar`.
- Repair script: posts whose content contains `class="l27d"` get the deals/filter fragments and the script re-rendered via string replacement; WordPress gets a `content` update only, following the in-place rewrite safety rules (back up first).
