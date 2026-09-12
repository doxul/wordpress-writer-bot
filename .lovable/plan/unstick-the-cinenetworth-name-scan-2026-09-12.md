# Unstick the CineNetWorth name scan

## Confirmed cause

The lookalike stage declares its loaded names as a local variable named `pool`, which hides the existing parallel-work helper with the same name. When Wikipedia fallback begins, the function tries to call the names array as a function and fails with `TypeError: pool is not a function`.

The watchdog then restarts the same failed work. Each retry renews the heartbeat before failing, so the card appears alive while the durable lookalike cursor remains empty and the counts do not advance.

## Fix

1. Rename the local names collection so the parallel-work helper remains callable.
2. Persist lookalike progress before and after each verification block, including when a block fails, so retries resume instead of replaying the same 146 candidates.
3. Make visible progress distinguish real cursor movement from a retry heartbeat, and surface repeated stage errors rather than displaying an apparently healthy scan.
4. Redeploy the name audit and resume the existing job `0bd662d5-f969-4be1-82a2-5ef0acbb8d45`; do not start another full scan.
5. Verify that the cursor and cache counts advance, confirm Key Upton is evaluated against Kate Upton, and ensure paid-search usage remains zero during this free stage.

## Safety and validation

- Keep this report-only: no WordPress edits, merges, privacy changes, or redirects.
- Preserve all existing article templates and generation prompts.
- Test the affected function, inspect fresh function logs, and confirm the running job advances beyond `lookalike` before reporting completion.
