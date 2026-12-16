// Fallback search ladder for recipe featured photos: from the full dish name
// down to the main dish noun, so a related photo is always findable.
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
// Words that start a side/topping clause: the dish itself comes before them.
const CLAUSE = new Set(['with', 'and', 'in', 'topped', 'using', 'served', 'over', 'on']);

const words = (s: string) => s.toLowerCase()
  // Keep ampersand food names whole: "m&ms" / "m&m's" -> "m&m", "mac & cheese" -> "mac and cheese".
  .replace(/\bm\s*&\s*m'?s?\b/g, 'm&m')
  .replace(/\s&\s/g, ' and ')
  .replace(/[^a-z0-9'& ]+/g, ' ').split(/\s+/).filter(Boolean);

export function recipeImageQueries(topic: string): string[] {
  const all = words(topic).filter(w => !/^\d+$/.test(w));
  const base = all.filter(w => w !== 'recipe' && w !== 'recipes');
  let core = all.filter(w => !FILLER.has(w));
  if (core.length === 0) core = all.filter(w => SOFT_BRANDS.has(w) || !FILLER.has(w));
  // Main dish = words before the first side/topping clause ("cookies with m&ms" -> "cookies").
  const cut = core.findIndex((w, i) => i > 0 && CLAUSE.has(w));
  const head = (cut > 0 ? core.slice(0, cut) : core).filter(w => !CLAUSE.has(w));
  const meaningful = head.filter(w => w.length > 2);
  const out: string[] = [];
  const push = (q: string) => { const t = q.trim(); if (t && !out.includes(t)) out.push(t); };
  push(base.join(' '));
  push(core.join(' '));
  if (head.length && head.length < core.length) push(head.join(' '));
  if (meaningful.length > 2) push(meaningful.slice(-2).join(' '));
  // A bare last word ("pies") loses the flavour and finds the wrong dish, so it
  // is only tried after the dish-plus-"food photo" query.
  push(`${(meaningful.length ? meaningful : core).join(' ') || base.join(' ')} food photo`);
  const last = meaningful[meaningful.length - 1];
  if (last && meaningful.length < 2) push(/s$/.test(last) ? last : `${last}s`);
  return out.slice(0, 6);
}

// Describing words a real photo's file name or page title rarely repeats
// ("basic scones" photos are named scones.jpg). Only the dish noun is required
// to keep a candidate; the vision check still confirms it shows that dish.
const PHOTO_WORDS = new Set(['food', 'photo', 'photos', 'image', 'images', 'picture', 'pictures']);

/** The main dish noun a recipe photo's URL/title must mention, or '' when none. */
export function recipeSubjectNoun(subject: string): string {
  const all = words(subject).filter(w => !/^\d+$/.test(w) && !PHOTO_WORDS.has(w));
  let core = all.filter(w => !FILLER.has(w));
  if (core.length === 0) core = all.filter(w => SOFT_BRANDS.has(w) || !FILLER.has(w));
  const cut = core.findIndex((w, i) => i > 0 && CLAUSE.has(w));
  const head = (cut > 0 ? core.slice(0, cut) : core).filter(w => !CLAUSE.has(w));
  const meaningful = head.filter(w => w.length > 2 && w !== 'm&m');
  return (meaningful[meaningful.length - 1] || '').replace(/'s$/, '');
}
