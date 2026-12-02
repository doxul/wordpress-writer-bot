# Topic review CSV + per-site review history

## What you get
- Every time the DeepSeek topic check finishes (adding topics or cleaning up existing ones), the review is saved automatically for that website — even if you cancel the review popup.
- The CSV download is split into three clearly separated sections: **Kept**, **Fixed**, **Rejected**. Each section has a heading row and a count, then its keywords (original, cleaned version, reason). Fixed rows show "original → cleaned".
- A new **Review history** panel in the Topics tab for the selected website lists past reviews newest first: date/time, Add or Clean up, totals (kept / fixed / rejected), whether any part couldn't be AI-checked, and whether you confirmed or cancelled. Each entry has a **Download CSV** button and a delete button.
- If you untick or re-include rows before confirming, the saved entry is updated to reflect your final choice (a manually rejected keyword lands in Rejected, a re-included one in Kept/Fixed).

## Technical details
- New table `topic_quality_reviews`: site_id, user_id, mode ('add'|'cleanup'), rows jsonb (original, cleaned, verdict, reason, include), kept_count, fixed_count, rejected_count, ai_unchecked int, status ('pending'|'confirmed'|'cancelled'), created_at. GRANTs + RLS matching the existing anonymous-auth pattern (owner by auth.uid()). Index on (site_id, created_at desc).
- `src/lib/topicQuality.ts`: replace `reviewRowsCsv` with sectioned output (`final verdict` = removed if !include, else verdict); add `saveReview`, `updateReview`, `listReviews`, `deleteReview`. Unit test for section grouping and include overrides.
- `Topics.tsx`: insert row when the check returns; update status/rows on confirm or cancel; mount new `TopicReviewHistory.tsx` (react-query keyed by site) under the topic list. CSV built on click from stored rows, with filename `<site>-topic-review-<date>.csv`.
- `TopicQualityReview.tsx`: existing Download button uses the new sectioned CSV.
- Templates, the topic-quality function and its rules are untouched.
