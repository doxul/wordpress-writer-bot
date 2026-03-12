

## Add "Skip Duplicate Check" Toggle to Bulk Generator

### Changes

**1. Database Migration**
Add a `skip_duplicate_check` boolean column (default `false`) to `bulk_generation_jobs` table.

**2. Frontend: `src/components/bulk/BulkGenerator.tsx`**
- Add a `skipDuplicateCheck` state (default `false`)
- Add a toggle with Switch component in the settings panel (next to the auto-publish toggle)
- Pass `skip_duplicate_check: skipDuplicateCheck` when inserting the job into the database

**3. Edge Function: `supabase/functions/bulk-generate/index.ts`**
- Read `job.skip_duplicate_check` from the job record
- Wrap the entire WordPress duplicate check block (~lines 692-780) in a conditional: only run if `skip_duplicate_check` is not `true`
- When skipped, log that duplicate check was disabled and proceed directly to generation

