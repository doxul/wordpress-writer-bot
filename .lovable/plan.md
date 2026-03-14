

## Prevent Template Fetch Failures from Killing Bulk Jobs

### Problem
The job failed at index 9,264 because a single transient database error when fetching the template caused the entire job to be marked as `failed`. The template exists — it was just a momentary connection issue.

### Solution
Add retry logic for the template fetch, so a transient DB error doesn't permanently kill a long-running job.

### Changes in `supabase/functions/bulk-generate/index.ts`

1. **Wrap template fetch in a retry loop (3 attempts, 2s delay):** Replace the single `supabase.from('content_templates').select('*')` call with a retry helper that attempts up to 3 times before giving up. This covers transient connection timeouts.

2. **Add a retry helper function** at the top of the file:
   ```typescript
   async function fetchWithRetry<T>(fn: () => Promise<T>, retries = 3, delayMs = 2000): Promise<T> {
     for (let i = 0; i < retries; i++) {
       try { return await fn(); } 
       catch (e) { if (i === retries - 1) throw e; await delay(delayMs); }
     }
     throw new Error('Unreachable');
   }
   ```

3. **Apply retry to the template query** (lines ~252-254): Wrap the template select in `fetchWithRetry`, so if the DB connection drops momentarily the job retries instead of failing.

No database changes needed.

