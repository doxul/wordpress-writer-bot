export const COUPLE_LIMIT_START = 500;
export const COUPLE_LIMIT_MIN = 100;

/** Halve the couples chunk on a timeout; null means it is already at the floor (fail visibly). */
export function shrinkCoupleLimit(current: number): number | null {
  if (current <= COUPLE_LIMIT_MIN) return null;
  return Math.max(COUPLE_LIMIT_MIN, Math.floor(current / 2));
}

export const isStatementTimeout = (msg: string) => /statement timeout|canceling statement/i.test(msg);
