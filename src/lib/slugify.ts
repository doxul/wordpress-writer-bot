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

// Same filler list as bulk-generate's duplicate check.
const FILLER = new Set([
  'net', 'worth', 'networth', 'biography', 'bio', 'birthday', 'age', 'height',
  'weight', 'wiki', 'wikipedia', 'career', 'salary', 'income', 'earnings',
  'wealth', 'fortune', 'comedian', 'actor', 'actress', 'singer', 'rapper',
  'author', 'model', 'football', 'basketball', 'the', 'a', 'an', 'of', 'and',
  'is', 'his', 'her', 'in', 'us', 'usa', 'uk', 'jr', 'sr', 'now', 'today',
  'girlfriend', 'boyfriend', 'dating', 'married', 'wife', 'husband', 'death',
  'died', 'cause', 'house', 'cars', 'lifestyle', 'instagram', 'twitter',
  'how', 'much', 'what', 'when', 'where', 'why', 'who',
]);

function personTokens(name: string): string[] {
  const raw = slugifyTopic(name).split('-').filter(Boolean);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of raw) {
    if (FILLER.has(t) || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out.length ? out : raw;
}

function tokenVariants(t: string): string[] {
  const v = new Set<string>([t]);
  if (t.length > 3) {
    v.add(t.slice(0, -1));
    for (const c of ['e', 'a', 'y', 'i', 's']) v.add(t + c);
    if (t.endsWith('y')) v.add(t.slice(0, -1) + 'ie');
    if (t.endsWith('ie')) v.add(t.slice(0, -2) + 'y');
  }
  return [...v];
}

/**
 * Every slug that would count as "the same article" for this topic — identical
 * to the check bulk generation runs, so a topic accepted on import is never
 * skipped later (plurals like wing/wings, taco/tacos, filler words, name order).
 */
export function slugVariants(name: string): string[] {
  const tokens = personTokens(name);
  const out = new Set<string>([slugifyTopic(name)]);
  if (!tokens.length) return [...out];
  const base = tokens.join('-');
  out.add(base);
  out.add(`${base}-net-worth`);
  for (let i = 0; i < tokens.length; i++) {
    for (const alt of tokenVariants(tokens[i])) {
      if (alt === tokens[i]) continue;
      const swapped = tokens.map((t, j) => (j === i ? alt : t)).join('-');
      out.add(swapped);
      out.add(`${swapped}-net-worth`);
    }
  }
  if (tokens.length === 2) {
    const rev = `${tokens[1]}-${tokens[0]}`;
    out.add(rev);
    out.add(`${rev}-net-worth`);
  }
  return [...out];
}

/** Returns the existing slug this topic duplicates, or null. */
export function findDuplicateSlug(name: string, existing: Set<string>): string | null {
  for (const v of slugVariants(name)) if (existing.has(v)) return v;
  return null;
}
