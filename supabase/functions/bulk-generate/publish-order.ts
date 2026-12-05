// Keeps WordPress order identical to the keyword numbering on the Topics page.
// Posts published now (not scheduled) get a date of job start + topic number
// seconds, so a post finished late (e.g. after a repair batch) still sits in
// its numbered place instead of jumping ahead of lower-numbered posts.
export function orderedPublishDate(jobCreatedAt: string | null | undefined, topicIndex: number, nowMs = Date.now()): string | null {
  const base = jobCreatedAt ? new Date(jobCreatedAt).getTime() : NaN;
  if (!Number.isFinite(base) || !Number.isFinite(topicIndex) || topicIndex < 0) return null;
  const ms = Math.min(base + topicIndex * 1000, nowMs - 1000);
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, '');
}

// Lowest topic number first, then stable id order.
export function byTopicIndex<T extends { topic_index?: number | null; id?: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => (Number(a.topic_index) || 0) - (Number(b.topic_index) || 0) || String(a.id ?? '').localeCompare(String(b.id ?? '')));
}
