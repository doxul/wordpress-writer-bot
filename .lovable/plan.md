## Goal
Add a per-job toggle in **Bulk Generate** labeled "Scrape Google for lesser-known people". When ON, `generate-post` runs the existing Searlo Google-scrape research + bio cascade. When OFF (default), generation skips all Searlo calls and produces content purely from the AI model — same as a normal article write.

## UI (src/components/bulk/BulkGenerator.tsx)
- Add a `Switch` + label "Scrape Google for lesser-known people" near the AI provider/template controls.
- Helper text: "Slower but pulls real facts (net worth, bio, socials) from Google via Searlo. Leave off for general topics."
- Default: OFF.
- Persist the value into the `bulk_generation_jobs` row on job creation.

## Database
Add column `use_research boolean not null default false` to `public.bulk_generation_jobs`.

## Bulk worker (supabase/functions/bulk-generate/index.ts)
- Read `job.use_research` and forward it in the `generate-post` POST body as `useResearch: boolean`.

## Generate-post (supabase/functions/generate-post/index.ts)
- Accept `useResearch` from request body (default `false`).
- Gate all Searlo-driven paths behind it. When `useResearch === false`:
  - Skip `searloWebSearch` research injection (the "Inject Searlo-scraped research as ground truth" block).
  - Skip the focused net-worth Searlo lookup (PHASE 1 net-worth path falls straight through to AI heading generation).
  - Skip the bio cascade's Searlo bio-fill / Mistral-refine step (spouse/children/parents extraction).
  - Skip `searchSocialsViaSearlo` for outbound social links.
  - Keep joke harvester (`fetchSearloJokes`) on its existing template-type gating — unrelated to people lookups; do not touch.
- When `useResearch === true`: behavior unchanged from today (subject-proximity guard still active).
- Add a one-line log at entry: `Research mode: ${useResearch ? 'ON (Searlo)' : 'OFF (AI only)'}`.

## Scope guarantees
- No template/prompt edits.
- No changes to single-post `GenerateForm` (toggle lives only in Bulk Generate as requested).
- No changes to joke / recipe / fashion-news / listicle pipelines beyond the bio/research gating already shared with article+networth.

## Verification
1. Create a bulk job with toggle OFF → confirm logs show `Research mode: OFF` and zero `Searlo` fetch lines for that topic.
2. Create a bulk job with toggle ON for "Pepi Sonuga Net worth" → confirm Searlo research runs and subject-proximity guard still rejects bad spouse/children.
