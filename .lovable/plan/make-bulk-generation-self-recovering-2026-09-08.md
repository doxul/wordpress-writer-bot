# Make bulk generation self-recovering

## Confirmed cause

- A worker is allowed to start another parallel group even when too little runtime remains. In the current run, its 150-second handoff target was not checked again until the group finished at 183 seconds, after the runtime had already begun terminating invocations with `early_drop`.
- Continuation is requested from inside the worker that is being terminated. If it dies before that request is sent or completed, the chain ends.
- The five-minute watchdog exists and is firing, but it uses the job's general `updated_at` field. Progress updates from child post generators can keep that field fresh after the coordinating worker is gone, delaying recovery.
- Recovery currently accepts `running` as claimable. That is not an exclusive lease, so a watchdog or duplicate request can overlap an active worker.
- A single post request may wait up to 180 seconds, longer than the coordinator's 150-second budget. This makes a graceful handoff impossible whenever one group runs long.

## Implementation

1. **Add explicit worker ownership**
   - Add `worker_token`, `lease_expires_at`, and `heartbeat_at` to bulk jobs.
   - Claim a pending job, or a running job with an expired lease, atomically in the database.
   - Require the matching token on every progress/checkpoint/status update so an old invocation cannot overwrite a replacement worker.

2. **Make the watchdog authoritative**
   - Keep the independent scheduled watchdog, but make it run every minute.
   - Recover jobs from an expired lease/heartbeat, not `updated_at` or progress text.
   - Have the watchdog invoke only jobs that it successfully moved into a claimable state.
   - Never resume `paused`, `cancelled`, `completed`, or permanently failed jobs.

3. **Handoff before runtime termination**
   - Use a conservative coordinator deadline with enough room to save progress and request continuation.
   - Do not start a new parallel group unless the remaining budget can safely contain it.
   - Bound each child post request to the remaining coordinator time, rather than allowing a 180-second child inside a shorter parent lifetime.
   - Save the checkpoint and release the lease before requesting the next invocation.

4. **Preserve exactly-once results**
   - Keep WordPress slug checks and completed-topic guards.
   - Fence all writes by worker token and make completion/skips idempotent so a late result cannot duplicate a post or erase newer progress.
   - Persist finished topics as each result returns, before any handoff.

5. **Improve visibility and recovery behavior**
   - Record the last heartbeat, lease expiry, worker attempt, and automatic recovery count.
   - Show “recovering automatically” rather than leaving a stale “running” message.
   - Reserve manual Restart for intentionally paused jobs or genuine configuration failures—not ordinary runtime termination.

## Validation

- Deploy the migration and updated bulk worker.
- Run a controlled multi-invocation bulk job and force one worker past its safe deadline.
- Verify automatic continuation within about one minute, a single active lease, no overlapping coordinator, no duplicate WordPress post, and monotonic progress.
- Verify pause/cancel remains respected and article prompts, quality settings, parallelism, and Searlo limits are unchanged.

## Scope

This changes orchestration and recovery only. It does not change article generation, templates, prompts, image selection, publishing format, or Searlo usage rules.
