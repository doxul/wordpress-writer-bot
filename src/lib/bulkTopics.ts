// Load only the selected website, not the global recent-topic preview.
export async function loadBulkTopicPages<T>(
  fetchPage: (from: number, to: number) => Promise<T[]>,
  pageSize = 1000,
): Promise<T[]> {
  const topics: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const page = await fetchPage(from, from + pageSize - 1);
    topics.push(...page);
    if (page.length < pageSize) return topics;
  }
}