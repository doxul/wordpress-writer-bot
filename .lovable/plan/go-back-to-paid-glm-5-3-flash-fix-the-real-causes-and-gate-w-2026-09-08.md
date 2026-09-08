# Go back to paid GLM-5.3-Flash, fix the real causes, and gate weak articles before publishing

## What I checked

The paused run (topic 1,802 of 10,521) is on the free model for writing and facts. It produced **24 live articles** today between 08:36 and 10:36, WordPress IDs 125959–125984.

Two things the data shows clearly:

- **The "Charli Kirk" article you flagged (125949) was written on the paid model**, at 08:19 — before the free switch. So the missed correction-and-skip is **not** a free-model problem. The database already holds "CharlieKirk", "Charlie Kirk Birthday", "Charles Kirk", "Charlie Kirk Biography" and now "Charli Kirk" as separate published articles, all from paid runs. This is the duplicate/name-matching logic, and it will keep happening on the paid model unless it's fixed.
- **Debbie Gallagher (125962) was correctly identified as fictional** — its first line reads "does not have a net worth because she is not a real person… fictional character from the Showtime series Shameless". What went wrong is that it then still ran the full ~20,000-character real-person article shape around that. So detection worked; the *article form* for a fictional subject didn't.

Anya Banerjee's profile links: the diagnostics on that post carry no social data at all, which means the links shown were produced by the generic guess-from-search path rather than a verified account.

## What changes

### 1. Back to the paid model (as asked)

- Writing and fact extraction return to paid GLM-5.3-Flash in the bulk generator, the single-post generator, and the paused job.
- Photo checking returns to the paid vision model, Lovable AI behind it.
- The free models stay selectable but clearly marked experimental; nothing picks them automatically.
- Pacing returns to the faster ladder (2 → 3 → 4 → 6), so roughly 40 seconds per article instead of 110.

### 2. Fix the duplicate / near-name misses

- The duplicate check compares the topic against existing articles after stripping filler words ("biography", "birthday", "comedian", "actor", "net worth") and after collapsing spacing, so "CharlieKirk", "Charlie Kirk Biography" and "Charlie Kirk Birthday" all resolve to the same person as "Charlie Kirk".
- A one-letter difference in a first name ("Charli" vs "Charlie") counts as the same person for the *duplicate* check even when the name-correction rules refuse to rewrite it. The two decisions are separated: correcting a title and detecting we already covered someone are different questions, and the second should be the more suspicious one.
- Every skip keeps showing its reason and the matched article, as it does now.

### 3. Fictional subjects get a fictional-shaped article

- When the subject is fictional, the article stops using the real-person section plan: no personal earnings/assets/lifestyle sections, no invented figures, no real-person fact rows. It becomes a shorter character piece — the character, the work, and the real actor's actual career and earnings — with the character fact box.
- Profile links for a fictional subject come only from the actor's or the show's verified accounts, or are omitted.

### 4. Real profile links, or none

- A social link is published only when it can be tied to the subject (verified account claim from the encyclopedia record, or a handle that matches the subject's name tokens *and* a page whose text names the subject).
- Anything that can't be tied is dropped rather than shown. An empty Profiles box is removed instead of filled with strangers.

### 5. A quality gate before anything reaches the site

A check runs on the finished article; a failure means the article is **not published and not scheduled**, and the topic is recorded on the run with its reason so you can see and re-run it:

- A net-worth figure that appears nowhere in the research (invented number).
- A fictional subject with a personal net worth, salary, house or car claim anywhere in the text.
- Repeated hedging ("no information available", "not publicly known") above a threshold, or a fact box where most rows are empty.
- Placeholder or model-artifact text ("as an AI", unresolved `{topic}`, empty section bodies).
- Social links that failed verification.
- Length far below the template's normal range.

Real people are still never rejected merely for being obscure — that rule stays. The gate targets articles that are wrong, not articles that are thin.

The failures appear in Bulk Job History with the reason and are included in the CSV export, so nothing disappears silently.

### 6. Redo the free-model articles

The 24 articles from today's free run are regenerated on the paid model with the fixes above and replaced **in place** — same WordPress IDs, same URLs, same scheduled state. Nothing new is created, nothing deleted, no duplicate URLs. Then the run resumes from 1,802.

I'll also re-check the earlier "Charli Kirk" article (125949): with the duplicate fix it becomes a duplicate of the existing Charlie Kirk article, so I'll report it for you to decide whether to unpublish it rather than deleting it myself.

## Technical notes

- `supabase/functions/generate-post/index.ts`: `ZAI_VISION_MODEL` and `ZAI_FACTS_FALLBACK` back to `glm-5.3-flash`; keep `zaiFetchWithRetry` and the reasoning-escalation ladder; keep the paid-fallback counters (they'll read zero).
- Fictional path: branch the section plan on `subjectClass.isFictional` before the writer builds its prompts, so the character shape is chosen rather than post-filtered; profile links via the actor/franchise entity claims only.
- Quality gate: extend the existing post-write gate so it applies the wrong-content checks to every subject (invented figure, fictional money claim, placeholder text, unverified socials, fact-box emptiness) while the thin-research rejection stays fictional-only. Return `rejected: true` + `rejectReason`; `bulk-generate` already records that shape into `completed_posts` and skips publishing.
- Duplicate check in `supabase/functions/bulk-generate/index.ts`: normalise against `wp_slug_cache` with a filler-word strip plus a Damerau-Levenshtein ≤1 match on the person tokens, independent of the name-correction accept/reject rules.
- `src/components/bulk/BulkGenerator.tsx`, `src/components/generate/GenerateForm.tsx`: default `provider === 'zai'` back to `glm-5.3-flash` (Recommended); free models labelled experimental.
- `supabase/functions/bulk-generate/index.ts`: restore `CONCURRENCY_LADDER = [2, 3, 4, 6]` with the Z.ai ceiling; drop the free-tier start-at-1/cooldown-doubling branch; leave lease/fencing/watchdog recovery untouched.
- Job `988d5ba4-867f-477d-a12f-17dd1cad47aa`: set `ai_model` and `facts_model` to `glm-5.3-flash` before resuming.
- Regeneration reuses each post's existing `wordpress_post_id` through the update path in `publish-post`; no new WordPress posts.
- Bump `BUILD_TAG` and `BULK_BUILD_TAG`; redeploy `generate-post` and `bulk-generate`. No template layout, prompt-text, schema or Searlo-cascade changes beyond the fictional section plan.

## Verification

After the 24 regenerations I'll report per article: fictional subjects in character form with no money claims, profile links verified or absent, any article stopped by the quality gate with its reason, plus tokens, Searlo credits and seconds per article on the paid model.
