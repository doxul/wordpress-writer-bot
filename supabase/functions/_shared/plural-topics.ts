// Only regular-s people/occupation nouns are canonicalized; never personal names,
// quantities, age-specific audiences, occasion words or arbitrary edit-distance matches.
const PEOPLE = new Set(`plumber engineer dad mom mother father parent grandparent grandmother grandfather grandma grandpa uncle aunt nephew niece cousin brother sister son daughter grandson granddaughter husband wife boyfriend girlfriend friend coworker colleague boss teacher nurse doctor surgeon dentist lawyer attorney accountant architect mechanic electrician carpenter welder farmer gardener runner cyclist swimmer golfer gamer programmer developer designer artist writer author reader baker chef cook musician dancer singer photographer traveler traveller camper hiker hunter fisherman retiree veteran soldier firefighter officer pilot driver trucker barber stylist therapist counselor counsellor librarian scientist researcher professor student graduate coach athlete secretary receptionist entrepreneur manager mentor neighbor neighbour employee volunteer pastor minister deacon godparent godmother godfather stepdad stepmom stepfather stepmother stepsister stepbrother stepdaughter stepson`.split(' '));
export function topicSlug(input: string): string {
  return input.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['\u2019\u2018\u02BC]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
function eligible(tokens: string[], i: number): boolean {
  const f = tokens.indexOf('for');
  return f >= 0 && i > f && i === tokens.length - 1 && !tokens.slice(f + 1).some(t => /^\d/.test(t) || ['a','an','one','two','single','year','old'].includes(t));
}
export function pluralTopicVariants(input: string): string[] {
  const slug = topicSlug(input), tokens = slug.split('-'), out = new Set([slug]);
  tokens.forEach((word, i) => {
    if (!eligible(tokens, i)) return;
    const base = word.endsWith('s') ? word.slice(0, -1) : word;
    if (!PEOPLE.has(base) || base.endsWith('s') || base.endsWith('y') || base === 'wife' || base === 'fisherman') return;
    const next = [...tokens]; next[i] = word === base ? base + 's' : base; out.add(next.join('-'));
  });
  return [...out];
}
// Singular wins: the user reversed the earlier plural-first rule.
export function preferredTopicSlug(input: string): string {
  const slug = topicSlug(input);
  return pluralTopicVariants(input).find(v => v.length < slug.length) ?? slug;
}
export function preferredTopic(input: string): string {
  const slug = topicSlug(input), preferred = preferredTopicSlug(input);
  if (slug === preferred) return input;
  return input.replace(/([a-z]+)s(\s*)$/i, '$1$2');
}
// Non-null only when an existing plural URL should become the singular one.
export function renameTarget(oldSlug: string, topic: string): string | null {
  const preferred = preferredTopicSlug(topic);
  return oldSlug !== preferred && pluralTopicVariants(topic).includes(oldSlug) ? preferred : null;
}
