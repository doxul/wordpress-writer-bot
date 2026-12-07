export type InsertionStatus = { id: string; status: string };

export async function loadInsertionStatuses(
  page: (from: number, to: number) => Promise<InsertionStatus[]>,
): Promise<InsertionStatus[]> {
  const rows: InsertionStatus[] = [];
  for (let from = 0; ; from += 1000) {
    const next = await page(from, from + 999);
    rows.push(...next);
    if (next.length < 1000) return rows;
  }
}

export function insertionSelection(rows: InsertionStatus[]) {
  return {
    pending: rows.filter(row => ['ready', 'failed'].includes(row.status)).map(row => row.id),
    applied: rows.filter(row => row.status === 'applied').map(row => row.id),
  };
}

export function insertionAction(status: string | undefined) {
  return status === 'applied' ? 'reposition' : 'apply';
}