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
// "gift" before one of these is a fixed phrase ("gift ideas", "gift basket") and stays singular.
const GIFT_COMPOUNDS = new Set('idea ideas basket baskets card cards set sets box boxes guide guides wrap wrapping bag bags shop shops exchange certificate certificates registry tag tags'.split(' '));
function giftIndexes(tokens: string[]): number[] {
  return tokens.flatMap((t, i) => (t === 'gift' || t === 'gifts') && !GIFT_COMPOUNDS.has(tokens[i + 1] || '') ? [i] : []);
}
function recipientIndex(tokens: string[]): number {
  const i = tokens.length - 1, word = tokens[i] || '';
  if (!eligible(tokens, i)) return -1;
  const base = word.endsWith('s') ? word.slice(0, -1) : word;
  return !PEOPLE.has(base) || base.endsWith('s') || base.endsWith('y') || base === 'wife' || base === 'fisherman' ? -1 : i;
}
function form(tokens: string[], gifts: boolean, plural: boolean): string {
  const next = [...tokens], r = recipientIndex(tokens);
  for (const i of giftIndexes(tokens)) next[i] = gifts ? 'gifts' : 'gift';
  if (r >= 0) { const base = next[r].endsWith('s') ? next[r].slice(0, -1) : next[r]; next[r] = plural ? base + 's' : base; }
  return next.join('-');
}
// Every gift/gifts x singular/plural spelling of one keyword; the typed slug comes first.
export function pluralTopicVariants(input: string): string[] {
  const slug = topicSlug(input), tokens = slug.split('-'), out = new Set([slug]);
  for (const gifts of [true, false]) for (const plural of [true, false]) out.add(form(tokens, gifts, plural));
  return [...out];
}
// Plural wins: only "gifts for <plural recipient>" is kept (the user went back to plural-first).
export function preferredTopicSlug(input: string): string {
  return form(topicSlug(input).split('-'), true, true);
}
export function preferredTopic(input: string): string {
  const tokens = topicSlug(input).split('-'), r = recipientIndex(tokens);
  let out = input.replace(/\bgift\b(?!['\u2019])(?!\s+([a-z]+))|\bgift\b(?!['\u2019])(?=\s+([a-z]+))/gi, (m, _a, nextWord) => nextWord && GIFT_COMPOUNDS.has(nextWord.toLowerCase()) ? m : m + (m === m.toUpperCase() ? 'S' : 's'));
  if (r >= 0 && !tokens[r].endsWith('s')) out = out.replace(/([a-z]+)(\s*)$/i, '$1s$2');
  return out;
}
// Non-null only when an existing non-plural URL should become the plural one.
export function renameTarget(oldSlug: string, topic: string): string | null {
  const preferred = preferredTopicSlug(topic);
  return oldSlug !== preferred && pluralTopicVariants(topic).includes(oldSlug) ? preferred : null;
}
