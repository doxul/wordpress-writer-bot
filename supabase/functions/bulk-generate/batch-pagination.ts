import { withTransientRetry } from './transient-errors.ts';

// Stay below the Data API's default row cap; never treat a failed page as empty.
export const BATCH_PAGE_SIZE = 500;

export async function loadAllBatchRows<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += BATCH_PAGE_SIZE) {
    const data = await withTransientRetry(async () => {
      const { data, error } = await fetchPage(from, from + BATCH_PAGE_SIZE - 1);
      if (error) throw new Error(`Batch topic page ${from}: ${error.message}`);
      if (!data) throw new Error(`Batch topic page ${from}: missing data`);
      return data;
    });
    rows.push(...data);
    if (data.length < BATCH_PAGE_SIZE) return rows;
  }
}