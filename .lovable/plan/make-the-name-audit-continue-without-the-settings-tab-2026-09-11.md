# Make the name audit continue without the Settings tab

## Current issue
The audit's background handoff can be rejected by its own still-active lease. When that happens, only the Settings page's browser-based restart wakes it, so closing or leaving the tab makes it appear to stop.

## Fix
1. Change each background handoff to transfer ownership to the next worker instead of being blocked by the previous worker's lease.
2. Keep the current lease and heartbeat protection against genuinely overlapping workers.
3. Resume the current audit and verify that its counters continue advancing with the Settings tab closed.
4. Keep the browser auto-restart only as a secondary safety net; no paid searches or matching rules change.
