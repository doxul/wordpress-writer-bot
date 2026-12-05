// The Topics page must show keywords in the order they were pasted: #1 at the
// top. Every topic-list read goes through here so display order can never drift
// away from the order Bulk Generate picks topics in.
export function applyTopicDisplayOrder<T extends { order: (...args: any[]) => any }>(query: T): T {
  query.order('sort_order', { ascending: true, nullsFirst: false });
  return query.order('created_at', { ascending: true });
}
