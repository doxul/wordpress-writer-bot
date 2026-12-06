// New DeepInfra windows use 200 topics so the fixed batch-queue wait is shared
// by twice as many posts. Existing paid windows keep their original size.
export const DEEPINFRA_MAX_PER_BATCH = 200;

// Decides whether an open batch can serve the current window. DeepInfra batches
// are paid once submitted, so any overlap means reuse — never resubmit them.
export type WindowDecision =
  | { action: 'reuse'; overlap: string[]; leftover: string[] }
  | { action: 'supersede' };

export function decideBatchWindow(isDI: boolean, windowNames: string[], batchNames: Set<string>): WindowDecision {
  if (isDI) {
    const overlap = windowNames.filter((n) => batchNames.has(n));
    if (overlap.length > 0) return { action: 'reuse', overlap, leftover: windowNames.filter((n) => !batchNames.has(n)) };
    return { action: 'supersede' };
  }
  const same = batchNames.size === new Set(windowNames).size && windowNames.every((n) => batchNames.has(n));
  return same ? { action: 'reuse', overlap: windowNames, leftover: [] } : { action: 'supersede' };
}

// Max paid DeepInfra batches a job may throw away before it pauses itself.
export const MAX_WASTED_PAID_BATCHES = 1;

export function shouldPauseForWaste(wastedPaidBatches: number): boolean {
  return wastedPaidBatches > MAX_WASTED_PAID_BATCHES;
}

// An open paid window may only be closed once it holds no unpublished paid output.
export function canCloseOpenWindow(statuses: string[]): boolean {
  return !statuses.some((s) => s === 'returned' || s === 'submitted' || s === 'prepared' || s === 'needs_repair');
}
