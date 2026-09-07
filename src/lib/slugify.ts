// Mirrors the slugify rules used by supabase/functions/bulk-generate and
// the topic_slugify Postgres function so client, edge, and DB agree.
// Accented letters are folded to ASCII (á -> a, ë -> e, ñ -> n) the way
// WordPress's sanitize_title does, not dropped.
export function slugifyTopic(input: string): string {
  return (input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['\u2019\u2018\u02BC]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}
