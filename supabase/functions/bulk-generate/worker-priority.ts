// Drain saved output before querying WordPress for a new window.
export function returnedWindowFirst<T extends { status: string }>(rows: T[]): T | undefined {
  return rows.find((row) => row.status === 'returned' || row.status === 'awaiting_assembly');
}

// A direct job request must not also launch the global watchdog, which would
// invoke the same pending job again (and recursively launch more watchdogs).
export function shouldRunRecovery(jobId: unknown): boolean {
  return !jobId;
}