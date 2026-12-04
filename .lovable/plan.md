# Add "Skip AI check" switch to Bulk Add Topics

## What you'll see
- A new switch directly below "Mark as Skip Topics": **Skip AI quality check (duplicates only)**, with a short note: "Add keywords exactly as typed. Only checks WordPress and this app for duplicates."
- When it's on:
  - The Llama AI review and the review screen are skipped; nothing is reworded or removed for quality.
  - The site niche box is not required.
  - Before adding, the app still refreshes the site's post list from WordPress, then skips keywords already live on the site or repeated / spelling variants within your list — the same duplicate check used before the AI quality check existed.
  - Button reads "Add Topics (duplicate check only)"; the finish message shows added vs. skipped counts, and the skipped list appears as before.
- When it's off: everything works exactly as today.
- If "Mark as Skip Topics" is on, that mode still wins (no duplicate check at all), so the new switch is greyed out then.
- The switch resets to off each time the page opens, so the AI check stays the default.

## Technical details
- `src/components/topics/Topics.tsx`: add `skipAiCheck` state and a `Switch` below the skip-topics row (disabled while `markAsSkip`).
- In `handleBulkAddTopics`, change the AI branch condition to `!markAsSkip && !skipAiCheck && toAdd.length > 0`; the existing fallthrough already does fresh slug sync, `findTopicDuplicate` against live slugs and within-list variants, then `addTopicsBulk`.
- Hide the niche inputs only when `markAsSkip` (unchanged); niche still feeds variant-aware duplicate matching if set.
- Adjust button label and toast text for this mode. No backend or database changes.
- Add one AGENTS.md line: AI topic review is skippable per upload; the duplicate check is never skippable except in Skip Topics mode.
