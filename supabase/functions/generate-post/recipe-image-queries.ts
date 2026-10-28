// Fallback search ladder for recipe featured photos: from the full dish name
// down to the main food word, so a related photo is always findable.
const FILLER = new Set([
  'recipe', 'recipes', 'copycat', 'easy', 'best', 'homemade', 'simple', 'quick', 'ever',
  'perfect', 'how', 'to', 'make', 'the', 'a', 'an', 'my', 'our', 'ultimate', 'classic',
  'authentic', 'famous', 'original', 'style', 'version', 'healthy', 'delicious', 'step', 'by',
  'minute', 'minutes', 'ingredient', 'ingredients', 'without', 'at', 'home', 'for', 'of', 'like',
  'cinnabon', 'starbucks', 'mcdonalds', "mcdonald's", 'olive', 'garden', 'kfc', 'chipotle', 'panera',
  'cheesecake', 'factory', 'outback', 'applebees', 'chick', 'fil', 'taco', 'bell', 'wendys', 'subway',
  'costco', 'trader', 'joes', 'pioneer', 'woman', 'paula', 'deen', 'ina', 'garten', 'grandma', 'grandmas',
  'philadelphia', 'kraft', 'campbells', 'pillsbury', 'betty', 'crocker',
]);
// Brand words that are also foods: only drop when another food word remains.
const SOFT_BRANDS = new Set(['cheesecake', 'taco', 'olive', 'chipotle', 'garden']);

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').split(/\s+/).filter(Boolean);

export function recipeImageQueries(topic: string): string[] {
  const all = words(topic).filter(w => !/^\d+$/.test(w));
  const base = all.filter(w => w !== 'recipe' && w !== 'recipes');
  let core = all.filter(w => !FILLER.has(w));
  if (core.length === 0) core = all.filter(w => SOFT_BRANDS.has(w) || !FILLER.has(w));
  const out: string[] = [];
  const push = (q: string) => { const t = q.trim(); if (t && !out.includes(t)) out.push(t); };
  push(base.join(' '));
  push(core.join(' '));
  if (core.length > 2) push(core.slice(-2).join(' '));
  const last = core[core.length - 1];
  if (last) push(/s$/.test(last) ? last : `${last}s`);
  push(`${core.join(' ') || base.join(' ')} food photo`);
  return out.slice(0, 5);
}
