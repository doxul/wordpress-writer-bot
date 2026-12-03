# Every keyword checked by AI; unsure and nonsense keywords removed

## What changes for you
- No keyword ever shows "not AI-checked" again, in the review list, the CSV or the review history.
- If the AI check fails for part of a list, those keywords are sent again automatically: first in the same small group, then in smaller groups, then one at a time, with a short pause between tries.
- If the AI is still down after all retries (for example the AI provider is out of credit or offline), the review stops and shows "AI check unavailable — try again". Nothing from that run is added or saved as rule-checked only. Your pasted list stays in the box, so you can press Add again.
- Keywords the AI is unsure about are removed, with the reason "removed: AI unsure". "gifts for everyone fitness and sports" is one example.
- Keywords whose AI fix was blocked by the safety checks are removed, not kept. Today these show "original kept; unsafe correction".
- Odd mixes like "boston terrier gifts for men" are left to the AI. It is told to mark awkward mixes of a theme or breed with a gender as nonsense. Natural ones like "golf gifts for men" can still pass. Anything the AI is unsure about is removed anyway.
- You can still tick a removed keyword back in by hand on the review screen before confirming.

## Steps
1. Keyword checker (AI review rules)
   - An unsure AI verdict means remove. Today it keeps the original.
   - A blocked "unsafe correction" also means remove.
   - A keyword the AI judged niche=false or sense=false is always removed, even when its reason is filed as "other".
   - Add an instruction to the AI: mark awkward theme/breed + gender mixes ("boston terrier gifts for men") as nonsense, and keep natural hobby keywords ("golf gifts for men"). No fixed local rule for this.
   - When the AI reply is missing a keyword, the checker marks it "needs retry" instead of "not AI-checked". It also no longer falls back to a rules-only result when the AI call fails; it returns a retry signal instead.
   - A missing site niche already stops the add on the Topics tab, so nothing reaches the checker without one.
2. Topics tab (add and Clean up)
   - Retry keywords marked "needs retry": up to 3 rounds, splitting groups 8 → 4 → 1.
   - Progress shows "Re-checking N keywords".
   - If anything is still unchecked, stop with a clear message and save nothing for that run.
   - Remove the "Some topics were only rule-checked" message.
3. Review history: stop showing "part not AI-checked". Old history records stay as they are.
4. Tests for each new rule:
   - unsure → removed
   - unsafe correction → removed
   - AI nonsense verdict on a theme + gender mix → removed
   - a failed group is retried in smaller groups and ends with every keyword checked
   - a run with a persistent failure saves nothing
5. Deploy the checker and run your examples live, then press Clean up on QTPie to re-check the current list.

## Technical details
- `supabase/functions/topic-quality/topic-decisions.ts`, `applyAiReviews`:
  - `confidence === 'uncertain'` → removed (`AI unsure: <explanation>`)
  - the `unsafe correction` branch → removed
  - `grammarOnly` keep path removed
  - unparsed rows get `reason: 'retry'` and `incomplete = true`
- `supabase/functions/topic-quality/index.ts`: the catch path returns `{ retry: true }` per row (HTTP 200 with `aiError`) instead of rules-only "not AI-checked" rows.
- `src/lib/topicQuality.ts`, `checkTopicQuality`:
  - collect rows with `reason === 'retry'` or failed chunks
  - re-invoke with chunk sizes [8, 4, 1] and backoff of 2s/5s/10s
  - return `{ rows, unchecked }`
  - `Topics.tsx` aborts when `unchecked > 0`
- `TopicReviewHistory.tsx`: drop the `ai_unchecked` label. The column stays for old records.
- Tests:
  - `topic-decisions_test.ts` (update the existing tests that expect unsure keywords to be kept, such as "gifts for dogs birthday" under uncertainty)
  - `src/lib/topicQualityBatch.test.ts` for retry behaviour
- AGENTS.md in topic-quality: replace the rule "uncertain classifications preserve valid originals" with "uncertain or unsafe → removed; every keyword must receive an AI verdict or the run aborts".

## Risk to know
Removing every unsure keyword will also drop some good ones the AI hesitates on, such as "gifts for dogs birthday" or "gifts for step dads". The review screen still lets you tick them back in before confirming.
