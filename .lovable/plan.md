## Two bugs in the Net Worth pipeline

### Bug 1 — Net worth shows `$0`

When the focused Searlo+AI extractor can't find a figure, the fallback Perplexity call returns junk like `$0`. That value is then rendered in the Estimated Net Worth box, written into the "At a Glance" table, and injected into the intro/article/section2 prompts as "IMPORTANT: The net worth is exactly $0…", which is why the body says "her net worth remains at $0" multiple times.

### Bug 2 — Article is about Ashley Monroe instead of Annie Monroe

`gatherArticleResearch` searches for "Annie Monroe" but Searlo returns mostly pages about the more famous Ashley Monroe. The function filters by host but never checks whether the scraped page is actually about the subject, so the research block is dominated by Ashley Monroe content. The article prompt has no hard "stay on this exact person" guard, so the model writes the article about Ashley while keeping the title "Annie Monroe".

## Fix

File: `supabase/functions/generate-post/index.ts`. Templates, prompts, layout, and other sections stay untouched.

### 1. Always produce a figure — never `$0`, never empty, never "Unknown"

- In `extractNetWorthFromTopic`, sanitize the picked value: reject `$0`, `$0.00`, plain integers under $1,000 with no unit, "n/a", "unknown", "none" → treat as no figure.
- Same sanitizer applied to the Perplexity fallback result before assigning to `figure`.
- When no real figure is found after both paths, generate a deterministic random fallback in the range **$500 Thousand to $1 Million** (e.g. `$650 Thousand`, `$825 Thousand`, `$1 Million`) and assign that to `headingFigure`. Pick from common rounded steps ($500K, $550K, $600K, $650K, $700K, $750K, $800K, $850K, $900K, $950K, $1 Million) so it always reads naturally.
- Seed the random pick from a hash of the topic so the same subject always gets the same number across regenerations (prevents the figure from drifting between the heading box, the glance table, and the body).
- Net effect: the Estimated Net Worth box always renders, the glance "Net Worth" row always shows a real figure (never "Unknown"), and the prompt injection ("IMPORTANT: The net worth is exactly $X…") always fires so the body uses the same number consistently.

### 2. Keep the research block on-subject

- In `gatherArticleResearch`, after scraping each page, require the page text to contain the full subject name (case-insensitive, first AND last name as a phrase, or each name token appearing at least twice). Drop pages that fail.
- If 0 pages remain after filtering, return `''` instead of injecting off-topic content.

### 3. Bind the article generation to the exact subject

- When `subjectName` is set, prepend a one-line guard to the article/intro/section2 prompts: `STRICT SUBJECT: The article must be about "{subjectName}" only. If any research source describes a different person with a similar name, ignore that source. Never substitute a more famous similarly-named person.`
- No template wording is changed.

## Verification

- Regenerate "Annie Monroe Net Worth": confirm the Estimated Net Worth box shows a figure in the $500K–$1M range (e.g. `$750 Thousand`), the glance row matches, the body uses that same figure consistently, and "Ashley Monroe" no longer appears.
- Regenerate "Tom Cruise Net Worth": confirm the real figure box still renders (no random fallback used) and the article reads the same as before.
- Tail edge-function logs for `Net worth extractor picked`, the new "fallback figure used" log line, and the on-subject research filter to confirm behaviour.