// Mirrors the slugify rules used by supabase/functions/bulk-generate and
// the topic_slugify Postgres function so client, edge, and DB agree.
export function slugifyTopic(input: string): string {
  return (input || '')
    .toLowerCase()
    .replace(/['\u2019\u2018\u02BC]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}
