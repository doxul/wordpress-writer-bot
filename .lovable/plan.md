## Why the current job is stuck

The job `4b266e1c-f96c-4899-8c3c-9f6bf9dc2e8e` (19 joke topics) is stuck in `running` because the worker **crashed instantly** on its first instruction.

### Edge function log (proof)
```
event loop error: TypeError: Cannot read properties of undefined (reading 'toLowerCase')
  at Object.slugify (bulk-generate/index.ts:866)
  at processJob (bulk-generate/index.ts:955)
```
…logged immediately after `=== Duplicate scan: topics 1-15/19 ===`. So it died on the very first duplicate-check call, before any topic was processed.

### Root cause
The job row was inserted with `topics` as **plain strings**:
```json
"topics":["bad jokes","black jokes","deez nuts jokes", …]
```
But `bulk-generate/index.ts` treats every entry as a `TopicItem` object:
```ts
const topicSlug = dupHelpers.slugify(topic.name);  // topic.name = undefined → crash
```
`slugify(undefined).toLowerCase()` throws, the background loop dies, the job is never marked `failed`, so it sits at `status=running` forever.

### Where the bad payload came from
- `BulkGenerator.tsx` correctly submits `topics: selectedTopics.map(t => ({ name: t.name, keywords: [] }))`.
- **`BulkJobHistory.tsx` (Retry Failed Topics) does not.** `getFailedTopics()` returns `string[]`, and line 257 inserts those strings straight into `bulk_generation_jobs.topics`. Every job created via "Retry Failed" hits this bug. The 19-topic job that's stuck matches this exactly (19 = the failures from the previous 99-topic joke run).

## Fix plan

### 1. `src/components/history/BulkJobHistory.tsx`
Wrap the failed topics into the same shape the worker expects before inserting:
```ts
topics: failedTopics.map((name) => ({ name, keywords: [] })),
```
That alone prevents any future "Retry Failed" job from crashing.

### 2. `supabase/functions/bulk-generate/index.ts` (defensive)
Right after `const topics = job.topics as TopicItem[];` (line 220), normalize so the worker is bulletproof against legacy/manual rows:
```ts
const topics: TopicItem[] = (job.topics || []).map((t: any) =>
  typeof t === 'string' ? { name: t, keywords: [] } : { name: t?.name ?? '', keywords: t?.keywords ?? [] }
).filter(t => t.name);
```
No layout, prompt, harvester, or template behavior changes — just input normalization.

### 3. Unstick the current job
Two options:
- **A. Mark it failed** so it disappears from "running" and the user can re-run cleanly.
- **B. Fix-and-resume**: rewrite the job's `topics` column to objects (`[{name, keywords:[]}]`), reset `status` to `pending`, and re-invoke `bulk-generate` with its `jobId`. With fix #2 in place this will run to completion.

I recommend **B** so the 19 failed joke topics actually get retried as the user originally intended.

### Out of scope (not touching)
- Joke template layout, prompt, fonts, voting, card design — locked.
- `generate-post` AI-only joke loop — already reverted, leave as is.
- `BulkGenerator.tsx` submission path — already correct.

## What this achieves
- The stuck job gets unblocked.
- "Retry Failed Topics" stops creating self-destructing jobs.
- The worker can never again be killed by a malformed `topics` shape.
