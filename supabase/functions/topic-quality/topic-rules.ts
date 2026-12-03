// Free, deterministic keyword cleanup that runs before the AI niche check.
export type Verdict = 'keep' | 'fixed' | 'removed';
export interface RuleResult { original: string; cleaned: string; verdict: Verdict; reason: string }

const MONTHS = 'january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec';

// Common misspellings seen in gift/recipe/celebrity keyword lists.
export const TYPOS: Record<string, string> = {
  gfits: 'gifts', giftes: 'gifts', gitfs: 'gifts', giffts: 'gifts',
  girfriend: 'girlfriend', grilfriend: 'girlfriend', girlfreind: 'girlfriend',
  boyfreind: 'boyfriend', boyfrend: 'boyfriend', aniversary: 'anniversary', anniversery: 'anniversary', annivesary: 'anniversary',
  birtday: 'birthday', birthdat: 'birthday', bday: 'birthday', 'b-day': 'birthday', brithday: 'birthday',
  chirstmas: 'christmas', christmass: 'christmas', xmas: 'christmas', chrismas: 'christmas',
  valentins: 'valentines', valentimes: 'valentines', valintines: 'valentines',
  wedding: 'wedding', weding: 'wedding', personalised: 'personalized', personlized: 'personalized',
  recieve: 'receive', freind: 'friend', freinds: 'friends', firend: 'friend', grandpa: 'grandpa',
  womens: "women's", mens: "men's", childrens: "children's",
  glama: 'grandma', glamma: 'grandma', glammas: 'grandmas', glamas: 'grandmas',
  kidult: 'adult collector', kidults: 'adult collectors',
  quince: 'quinceanera', quinces: 'quinceanera', quinceaneras: 'quinceanera',
  srna: 'nurse anesthetist', srnas: 'nurse anesthetists', crna: 'nurse anesthetist', crnas: 'nurse anesthetists',
  ldr: 'long distance',
  // US-English site: common Spanish recipient words become their English search term.
  madres: 'mothers', madre: 'mother', padres: 'fathers', abuela: 'grandma', abuelas: 'grandmas', abuelo: 'grandpa', abuelos: 'grandparents',
  retiros: 'retirees', retirados: 'retirees', hermana: 'sister', hermano: 'brother', esposa: 'wife', esposo: 'husband',
  novia: 'girlfriend', novio: 'boyfriend', maestra: 'teacher', maestro: 'teacher', maestras: 'teachers', maestros: 'teachers', vaqueros: 'cowboys',
  teh: 'the', ofr: 'for', adn: 'and', wiht: 'with',
  recipie: 'recipe', receipe: 'recipe', recipies: 'recipes', receipes: 'recipes', chiken: 'chicken',
  netowrth: 'net worth', networth: 'net worth', biograpy: 'biography',
};

const FILLERS_ONLY = /^(the|a|an|for|of|and|to|in|on|with|best|top|good|new|ideas?|gifts?)$/;

export function stripDates(s: string): string {
  let out = s;
  out = out.replace(new RegExp(`\\b(${MONTHS})\\.?\\s+\\d{1,2}(st|nd|rd|th)?,?\\s+(19|20)\\d{2}\\b`, 'gi'), ' ');
  out = out.replace(new RegExp(`\\b(${MONTHS})\\.?\\s+(19|20)\\d{2}\\b`, 'gi'), ' ');
  out = out.replace(/\b\d{1,2}[/.-]\d{1,2}[/.-](19|20)?\d{2}\b/g, ' ');
  out = out.replace(/\b(19|20)\d{2}\s*[-/–]\s*(19|20)?\d{2}\b/g, ' ');
  out = out.replace(/\b(in|for|of|from)?\s*(19[5-9]\d|20[0-4]\d)\b/gi, (match, _preposition, _year, offset: number) => {
    const before = out.slice(0, offset);
    const after = out.slice(offset + match.length);
    return /[$€£]\s*$/.test(before) || /^\s*(dollars?|bucks?|pounds?|euros?)\b/i.test(after) ? match : ' ';
  });
  out = out.replace(/\b(this|next|last) year\b/gi, ' ');
  return out;
}

function stripSymbols(s: string): string {
  return s
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/[“”"«»`]/g, ' ')
    .replace(/[‘’]/g, "'")
    .replace(/^\s*(#?\d+[.)\]:-]|[-*•]+)\s+/, '')
    .replace(/[|{}<>\[\]()^~=_*\\]+/g, ' ')
    .replace(/[?!.,;:]+$/g, '')
    .replace(/\s*&\s*/g, ' and ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function fixTypos(s: string, niche = ''): string {
  let fixed = s.split(' ').map((w) => TYPOS[w] ?? w).join(' ');
  // GIFs and GF (gluten-free) are real words outside a gift-recipient query.
  if (/gift/i.test(niche) && /\b(gifs|gits) for\b/.test(fixed)) fixed = fixed.replace(/\b(gifs|gits) for\b/g, 'gifts for');
  return fixed.replace(/\bstep[ -]+(dads?|moms?|fathers?|mothers?|sons?|daughters?|parents?)\b/g, 'step$1')
    .replace(/\bco[ -]+workers?\b/g, (w) => w.replace(/[ -]/g, ''))
    .replace(/\b(home[ -]+owners?|fire[ -]+fighters?|god[ -]+moms?)\b/g, (w) => w.replace(/[ -]/g, ''))
    .replace(/\b(mother|father|son|daughter|brother|sister|parents?)[ -]*in[ -]*laws?\b/g, (w) => w.replace(/[ -]*in[ -]*law/, '-in-law'))
    .replace(/\bin[ -]*laws\b/g, 'in-laws').replace(/\binlaw\b/g, 'in-law')
    .replace(/\b(\d+)\s*yrs?\b/g, '$1 year');
}

function singular(w: string): string {
  if (w in INFLECTIONS) return INFLECTIONS[w];
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  return w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w) ? w.slice(0, -1) : w;
}

// "teacher gifts for teacher appreciation" / "man gifts for men": the recipient is said twice.
export function dropRepeatedRecipient(s: string): string {
  s = s.replace(/^(men|women|boy|girl|kid)'?s ((?:[a-z]+ )*?)(gifts?) for (men|women|boys?|girls?|kids?)\b/, (m, a: string, mid: string, g: string, b: string) =>
    singular(a) === singular(b.replace(/'s$/, '')) ? `${mid}${g} for ${b}` : m);
  return s.replace(/\b([a-z]+) (gifts?|presents?) for ([a-z]+)\b/g, (m, a: string, g: string, b: string) =>
    singular(a) === singular(b) ? `${g} for ${b}` : m);
}

// Affiliate posts need "gift(s) for X", never "X for gifts".
export function giftAfterForReason(s: string): string | null {
  const f = s.search(/\bfor\b/), g = s.search(/\bgifts?\b/);
  return f >= 0 && g > f ? 'gift after "for"' : null;
}

// US affiliate lists do not use budgets denominated in another country's currency.
const NON_US_CURRENCY_NAMES = /\b(?:rupees?|inr|pesos?|yen|yuan|rmb|euros?|naira|taka|dirhams?|riyals?)\b/i;
const NON_US_CURRENCY_CODES = 'pkr|mxn|php|jpy|cny|krw|eur|gbp|ngn|zar|aed|sar|bdt|try|vnd|cad|aud';
const CONTEXTUAL_CURRENCIES = 'won|rand|lira|pounds?';
export function nonUsCurrencyReason(s: string): string | null {
  const codeBesideAmount = new RegExp(`\\b(?:\\d+(?:\\.\\d+)?\\s*(?:${NON_US_CURRENCY_CODES}|${CONTEXTUAL_CURRENCIES})|(?:${NON_US_CURRENCY_CODES}|${CONTEXTUAL_CURRENCIES})\\s*\\d+(?:\\.\\d+)?)\\b`, 'i');
  if (/[₹€£¥₩₱₦₨]/.test(s) || NON_US_CURRENCY_NAMES.test(s) || codeBesideAmount.test(s) || /\brs\.?\s*\d/i.test(s) || /\b\d+(?:\.\d+)?\s*rs\.?\b/i.test(s)) {
    return 'non-US currency / non-US budget';
  }
  return null;
}

// "gifts for 86" has no recipient; explicit ages and ordinal occasions remain valid.
export function bareNumberGiftRecipientReason(s: string): string | null {
  const match = s.match(/\bgifts?\s+for\s+\d+(st|nd|rd|th)?\b(.*)$/);
  if (!match || match[1]) return null;
  const rest = match[2];
  if (/^\s*(?:-\s*)?(?:years?|yrs?|months?)(?:\s+old)?\b/.test(rest) || /^\s+birthday\b/.test(rest)) return null;
  return 'bare number has no clear recipient, age or occasion';
}

// News statements and idea/tip sentences are informational, not commercial keywords.
const INFO = /\b(is|are|was|were|will be)\s+(releasing|launching|announcing|coming|selling|recalling|opening|closing|offering)\b|\b(releases|announces|launches|unveils|recalls)\b|^(fun|creative|easy|simple|cute|clever|unique|cool|best)?\s*(ways?|tips|things|ideas on how|steps)\s+(to|for giving|on)\b|\bways to\b/;
export function informationalReason(s: string): string | null {
  return INFO.test(s) ? 'informational, not commercial' : null;
}

// Affiliate topics are product lists; questions and how-tos are not.
export function questionReason(s: string): string | null {
  return /^(how|why|what|when|where|who|which|can|should|is|are|do|does)\b/.test(s) ? 'question / how-to' : null;
}

// Order and prepositions stay (from ≠ for); only plurals/possessives collapse.
export function fuzzyKey(s: string): string {
  return normalizeKey(s).replace(/'/g, '').split(' ').map(singular).join(' ');
}

export function junkReason(s: string): string | null {
  if (/https?:|www\.|\.(com|net|org|io)\b/.test(s)) return 'url';
  if (/\S+@\S+\.\S+/.test(s)) return 'email';
  if (/\d{3}[\s.-]?\d{3}[\s.-]?\d{4}/.test(s)) return 'phone number';
  if (/^[\d\s$€£.,%-]+$/.test(s)) return 'numbers only';
  const words = s.split(' ').filter(Boolean);
  const real = words.filter((w) => !FILLERS_ONLY.test(w));
  if (words.length < 2 || real.length < 1) return 'too short';
  return null;
}

export function normalizeKey(s: string): string {
  // Do not sort or drop prepositions: gifts FROM a daughter is not gifts FOR her.
  return s.toLowerCase().normalize('NFKC').replace(/[‘’]/g, "'").replace(/[^\p{L}\p{N}']+/gu, ' ').replace(/\s+/g, ' ').trim();
}

// Search-platform tags are not part of a post title: "gifts for mom reddit" -> "gifts for mom".
export function stripPlatformTags(s: string): string {
  return s.replace(/\s+(?:on\s+)?(reddit|tiktok|pinterest|youtube|quora|forums?|amazon prime|amazon)\s*$/g, '').trim();
}
// Region-specific festivals and relative terms do not fit a US-English gift site.
const NON_US_OCCASIONS = /\b(rakhi|raksha ?bandhan|bhai ?dooj|diwali|deepavali|eid|eidi|karva ?chauth|karwa ?chauth|onam|pongal|lohri|holi|bhabhi|bhabi|jiju|nanad)\b/;
export function nonUsOccasionReason(s: string): string | null {
  return NON_US_OCCASIONS.test(s) ? 'non-US festival / region-specific' : null;
}
// Shopping clutter is not part of a gift-guide title: "valentine's day gifts for her sale" -> "... for her".
export function stripShoppingClutter(s: string): string {
  const out = s.replace(/\s+(?:on sale|for sale|sales?|deals?|promo(?:tions?)?(?: codes?)?|coupons?(?: codes?)?|discounts?|clearance|near me|free shipping)\s*$/, '').trim();
  return out !== s && /\bgifts?\b/.test(out) && !/\b(for|and|of|to)$/.test(out) ? out : s;
}
// Consoles are not recipients; their players are: "gifts for xbox" -> "gifts for xbox gamers".
const GAMING_DEVICES = 'xbox(?: one| series [xs])?|playstation(?: \\d)?|ps[345]|nintendo switch|nintendo|switch|steam deck|gaming pc|wii|oculus|meta quest|vr';
export function gamingAudience(s: string): string {
  return s.replace(new RegExp(`\\b(gifts? for (?:an? )?)(${GAMING_DEVICES})$`), '$1$2 gamers');
}
// Three-letter recipients must be a recognizable word or acronym (qma, bsf are not).
const KNOWN_SHORT = new Set(('mom dad men him her kid boy guy mum nan pop vet bff ceo cfo cto coo cna lpn emt ems dog cat son pet gal fan sis bro pal nun art tea car man gym dds dvm mba phd cpa rns nps god cop doc pig cow owl fox bee elk ram hen emu tot bae boo you all two one six ten she gfs bfs qbs dnd pta').split(' '));
export function obscureAcronymReason(s: string): string | null {
  const m = s.match(/\bgifts? for ([a-z]{3})s?$/);
  return m && !KNOWN_SHORT.has(m[1]) && !KNOWN_SHORT.has(s.match(/([a-z]+)$/)![1]) ? 'nonsense: obscure acronym with no clear recipient' : null;
}
// "Gifts" as spiritual talents, not products to buy.
export function spiritualGiftReason(s: string): string | null {
  return /\b(scripture|bible verses?|verses? about|spiritual gifts?|gifts? (?:of|from) (?:the )?(?:holy )?(?:god|spirit)|gifts? for god)\b/.test(s) ? 'spiritual gifts, not products' : null;
}
// Private first names are not gift-guide audiences: "gifts for barbara" (also typo'd "barbera").
const FIRST_NAMES = new Set(('barbara barbera robyn robin michael david james john robert william richard thomas christopher daniel matthew anthony donald steven paul andrew joshua kenneth kevin brian george timothy ronald jason edward jeffrey ryan jacob gary nicholas eric jonathan stephen larry justin scott brandon benjamin samuel gregory alexander patrick dennis tyler aaron jose adam nathan henry zachary douglas peter kyle noah ethan jeremy walter christian keith roger terry austin sean gerald carl harold dylan arthur lawrence jordan jesse bryan billy bruce gabriel joe logan alan juan albert willie elijah wayne randy vincent liam mason ' +
  'mary patricia jennifer linda elizabeth susan jessica sarah karen lisa nancy betty sandra margaret ashley kimberly emily donna michelle carol amanda melissa deborah stephanie rebecca sharon laura cynthia dorothy amy kathleen angela shirley brenda emma anna pamela nicole samantha katherine christine helen debra rachel carolyn janet maria catherine heather diane olivia julie joyce victoria ruth virginia lauren kelly christina joan evelyn judith andrea hannah megan cheryl jacqueline martha madison teresa gloria sara janice kathryn abigail sophia frances jean alice judy isabella julia beverly denise danielle marilyn amber brittany diana natalie charlotte kayla alexis lori ava mia harper ella chloe zoey riley nora lily aria jenna becky kathy debbie tammy wendy').split(' '));
export function personalNameReason(s: string): string | null {
  const m = s.match(/\bgifts?\s+for\s+([a-z]+)$/);
  return m && FIRST_NAMES.has(m[1]) ? "nonsense: a private person's first name" : null;
}

// Digital/abstract audiences are not giftable personas.
export function vagueAudienceReason(s: string): string | null {
  return /\bgifts?\s+for\s+(?:my\s+|your\s+)?(followers|subscribers|viewers|likers|users|members|audiences?|everyone|anyone|people)$/.test(s) ? 'too vague: no clear recipient persona' : null;
}

// A material word on a non-anniversary occasion is clutter: "pearl gifts for valentine's day" -> "valentine's day gifts".
const MATERIALS = 'pearl|wood|wooden|gold|golden|silver|leather|crystal|diamond|paper|cotton|tin|copper|bronze|steel|iron|glass|ruby|sapphire|emerald|lace|silk|wool';
export function dropOccasionMaterial(s: string): string {
  if (/anniversary/.test(s)) return s;
  const m = s.match(new RegExp(`^(?:${MATERIALS})\\s+gifts?\\s+for\\s+((?:valentine'?s?|mother'?s?|father'?s?|christmas|easter|halloween|thanksgiving|hanukkah|new year'?s?|graduation|birthday)(?:\\s+day|\\s+eve)?)$`));
  if (m) return `${m[1]} gifts`;
  const n = s.match(new RegExp(`^(?:${MATERIALS})\\s+((?:valentine'?s?|mother'?s?|father'?s?|christmas|easter|halloween|thanksgiving)(?:\\s+day)?\\s+gifts?)$`));
  return n ? n[1] : s;
}

// Video-game NPC gift guides are not physical products: "gifts for top hat hello kitty".
const GAME_GUIDES = /\b(hello kitty island(?: adventure)?|top ?hat hello kitty|stardew(?: valley)?|animal crossing|genshin|honkai|skyrim|baldur'?s gate|fire emblem|disney dreamlight|dreamlight valley|palia|coral island|fields of mistria)\b/;
export function gameGuideReason(s: string): string | null {
  return GAME_GUIDES.test(s) ? 'in-game gift guide, not real products' : null;
}
// Raw search syntax to natural titles: "gifts for him 40" -> "40th birthday gifts for him",
// "gifts for him accessories" -> "accessory gifts for him", "running gifts for father's day" -> "father's day gifts for runners".
const ORD = (n: number) => n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
const PERSONAS: Record<string, string> = { running: 'runners', golf: 'golfers', golfing: 'golfers', fishing: 'fishermen', hiking: 'hikers', cycling: 'cyclists', biking: 'cyclists', camping: 'campers', gardening: 'gardeners', cooking: 'cooks', baking: 'bakers', yoga: 'yoga lovers', coffee: 'coffee lovers', hunting: 'hunters', reading: 'readers', gaming: 'gamers', music: 'music lovers', travel: 'travelers', tennis: 'tennis players', soccer: 'soccer fans', football: 'football fans', baseball: 'baseball fans', basketball: 'basketball fans' };
const CATS: Record<string, string> = { accessories: 'accessory', accessory: 'accessory', jewelry: 'jewelry', clothes: 'clothing', clothing: 'clothing', gadgets: 'gadget', gadget: 'gadget', tech: 'tech', tools: 'tool', shoes: 'shoe', watches: 'watch' };
export function naturalOrder(s: string): string {
  let m = s.match(/^gifts? for (him|her|men|women|dad|mom|husband|wife|boyfriend|girlfriend) (\d{2})$/);
  if (m) { const n = +m[2]; return n >= 13 ? `${n}${ORD(n)} birthday gifts for ${m[1]}` : s; }
  m = s.match(/^gifts? for (him|her|men|women|dad|mom|husband|wife|boyfriend|girlfriend|kids|teens) ([a-z]+)$/);
  if (m && CATS[m[2]]) return `${CATS[m[2]]} gifts for ${m[1]}`;
  m = s.match(/^([a-z]+) gifts? for ((?:valentine'?s|mother'?s|father'?s|christmas|easter|graduation|retirement)(?: day)?)$/);
  if (m && PERSONAS[m[1]]) return `${m[2]} gifts for ${PERSONAS[m[1]]}`;
  return s.replace(/^wood ((?:wedding )?anniversary|\d+(?:st|nd|rd|th) anniversary|gifts?)\b/, 'wooden $1')
    .replace(/^canvas (gifts?)\b/, 'canvas art $1')
    .replace(/^gifts? for (?:real estate )?closings?$/, 'real estate closing gifts');
}

export function applyRules(lines: string[], niche = ''): RuleResult[] {
  const seen = new Set<string>();
  return lines.map((original) => {
    let cleaned = stripSymbols(stripDates(stripSymbols(original.toLowerCase())));
    cleaned = cleaned.replace(/\b(for|in|of|and|with|the)\s*$/g, '').trim();
    cleaned = stripPlatformTags(cleaned);
    cleaned = fixTypos(cleaned, niche).replace(/\s+/g, ' ').trim();
    cleaned = dropOccasionMaterial(dropRepeatedRecipient(cleaned.split(' ').filter((w, i, ws) => i === 0 || w !== ws[i - 1]).join(' ')));
    if (/gift/i.test(niche)) cleaned = naturalOrder(gamingAudience(stripShoppingClutter(cleaned)));
    const junk = junkReason(cleaned) ?? questionReason(cleaned) ?? informationalReason(cleaned) ?? giftAfterForReason(cleaned) ?? nonUsCurrencyReason(cleaned) ?? bareNumberGiftRecipientReason(cleaned) ?? spiritualGiftReason(cleaned) ?? personalNameReason(cleaned) ?? vagueAudienceReason(cleaned) ?? (/gift/i.test(niche) ? nonUsOccasionReason(cleaned) ?? gameGuideReason(cleaned) : null);
    if (junk) return { original, cleaned, verdict: 'removed' as const, reason: junk };
    const key = fuzzyKey(cleaned);
    if (seen.has(key)) return { original, cleaned, verdict: 'removed' as const, reason: 'duplicate after fixing' };
    seen.add(key);
    const changed = cleaned !== original.trim().toLowerCase().replace(/\s+/g, ' ');
    const unusual = cleaned.split(' ').length > 8 || /[^\x00-\x7F]/.test(cleaned) || cleaned.split(' ').some((w) => w.length > 25 || (w.length > 5 && !/[aeiouy]/.test(w)));
    const brand = /^[a-z]{3,}(online|shop|store)\b/.test(cleaned);
    return { original, cleaned, verdict: changed ? 'fixed' as const : 'keep' as const, reason: brand ? 'review: brand prefix' : /[()]/.test(original) ? 'review: brackets' : unusual ? 'review: unusual wording' : changed ? 'cleaned' : '' };
  });
}

const FUNCTION_WORDS = /^(the|a|an|for|of|and|to|in|on|with|at|from|by|is|are)$/;
const INFLECTIONS: Record<string, string> = { men: 'man', women: 'woman', children: 'child', retirees: 'retired' };

function meaningTokens(s: string): string[] {
  return fixTypos(s.toLowerCase().replace(/[‘’]/g, "'")).replace(/'s\b/g, 's').replace(/'/g, '').split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !FUNCTION_WORDS.test(w))
    .map((w) => INFLECTIONS[w] ?? (w.length > 4 && w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w) ? w.slice(0, -1) : w));
}

function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 0; i < a.length; i++) {
    const next = [i + 1];
    for (let j = 0; j < b.length; j++) next.push(Math.min(next[j] + 1, row[j + 1] + 1, row[j] + (a[i] === b[j] ? 0 : 1)));
    row = next;
  }
  return row[b.length];
}

function preservesNumbersAndDirection(before: string, after: string): boolean {
  if (/\bfrom\b/i.test(before) !== /\bfrom\b/i.test(after)) return false;
  const numbers = (s: string) => (normalizeKey(s).match(/\b\d+(?:st|nd|rd|th)?/g) ?? []).sort();
  return numbers(before).join('|') === numbers(after).join('|');
}

// Require every content word and number to survive; never punish a rejected edit.
export function keepsMeaning(before: string, after: string): boolean {
  if (!preservesNumbersAndDirection(before, after)) return false;
  const a = meaningTokens(before); const b = meaningTokens(after);
  if (!a.length || a.length !== b.length) return false;
  const unmatched = [...b]; const missing: string[] = [];
  for (const w of a) {
    const idx = unmatched.indexOf(w);
    if (idx >= 0) unmatched.splice(idx, 1); else missing.push(w);
  }
  if (!missing.length) return true;
  // Only one spelling correction, not a series of semantic substitutions.
  if (missing.length !== 1 || unmatched.length !== 1) return false;
  const [x] = missing; const [y] = unmatched;
  const recipients = new Set(['sister', 'sitter', 'mother', 'father', 'daughter', 'nephew', 'niece', 'brother', 'husband', 'wife', 'boyfriend', 'girlfriend']);
  if (recipients.has(x) && recipients.has(y)) return false;
  if (/\d/.test(x + y) || Math.min(x.length, y.length) < 5) return false;
  return editDistance(x, y) <= (Math.min(x.length, y.length) >= 7 ? 2 : 1);
}

const QUANTITY_WORDS = /^(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)$/;
const RELATIONSHIP_WORDS = new Set(['mother', 'father', 'mom', 'dad', 'mum', 'mommy', 'daddy', 'son', 'daughter', 'child', 'brother', 'sister', 'sitter', 'husband', 'wife', 'boyfriend', 'girlfriend', 'grandma', 'grandpa', 'grandmother', 'grandfather', 'aunt', 'uncle', 'cousin', 'nephew', 'niece']);

// Minimum guards for a rewrite of an original the AI judged broken: ages, quantities,
// from/for direction, relationship words and a short recipient must survive.
export function criticalGuards(before: string, after: string): boolean {
  const forLen = (x: string) => (x.toLowerCase().match(/\bfor\s+(.*)$/)?.[1] ?? '').split(/\s+/).filter(Boolean).length;
  if (forLen(after) > Math.max(4, forLen(before)) || !preservesNumbersAndDirection(before, after)) return false;
  const quantities = (s: string) => meaningTokens(s).filter((w) => QUANTITY_WORDS.test(w)).sort().join('|');
  if (quantities(before) !== quantities(after)) return false;
  if (/\bgifts?\b/.test(before) && !/\bgifts?\b/.test(after)) return false;
  const kept = meaningTokens(after); const had = meaningTokens(before);
  if (!had.filter((w) => RELATIONSHIP_WORDS.has(w)).every((w) => kept.includes(w))) return false;
  // Never invent a recipient: the new "for ..." phrase must reuse an original word (clarifiers aside).
  const recipient = meaningTokens(after.toLowerCase().match(/\bfor\s+(.*)$/)?.[1] ?? '').filter((w) => !/^(fan|lover|gamer|player|patient|people|owner|enthusiast|collector)$/.test(w));
  return !recipient.length || recipient.some((w) => had.includes(w));
}

// AI may expand shorthand or add a clarifier, but may not discard the original idea.
export function safeAiRewrite(before: string, after: string): boolean {
  // Themed gifts must not become store locations: "texas gifts for him" -> "gifts for him in texas".
  if (/\bin\s+[a-z]+$/.test(after.trim().toLowerCase()) && !/\bin\s+[a-z]+$/.test(before.trim().toLowerCase())) return false;
  if (safeAiRewriteCore(before, after)) return true;
  // Single-theme simplification: one modifier word before "gift(s)" may be dropped
  // when the rest still names who/what it is for (stacked recipients, mashups).
  const m = before.trim().toLowerCase().match(/^([a-z'’-]+)\s+((?:\S.*\s)?gifts?\b.*\bfor\s+\S.*)$/);
  if (!m || RELATIONSHIP_WORDS.has(m[1]) || !/^[a-z'’-]+\s+(\S+\s+)?gifts?\b/.test(before.trim().toLowerCase())) return false;
  if (meaningTokens(after).includes(m[1])) return false;

  return safeAiRewriteCore(m[2], after);
}

function safeAiRewriteCore(before: string, after: string): boolean {
  // Unwieldy recipients make bad titles: cap the phrase after "for" at 4 words unless the original was as long.
  const forLen = (x: string) => (x.toLowerCase().match(/\bfor\s+(.*)$/)?.[1] ?? '').split(/\s+/).filter(Boolean).length;
  if (forLen(after) > Math.max(4, forLen(before))) return false;
  if (!preservesNumbersAndDirection(before, after)) return false;
  const quantities = (s: string) => meaningTokens(s).filter((w) => QUANTITY_WORDS.test(w)).sort().join('|');
  if (quantities(before) !== quantities(after)) return false;
  if (keepsMeaning(before, after)) return true;

  const original = meaningTokens(before);
  const unmatched = [...meaningTokens(after)];
  let abbreviationUsed = false;
  for (const word of original) {
    const exact = unmatched.indexOf(word);
    if (exact >= 0) { unmatched.splice(exact, 1); continue; }

    // Joined/split compounds are equivalent: goodluck = good luck.
    let compound = -1;
    for (let i = 0; i < unmatched.length - 1; i++) {
      if (unmatched[i] + unmatched[i + 1] === word) { compound = i; break; }
    }
    if (compound >= 0) { unmatched.splice(compound, 2); continue; }

    // Stem extensions clarify a recipient: trades -> tradesmen / tradespeople.
    const stemBase = word.replace(/s$/, '');
    const stem = word.length >= 4 && !RELATIONSHIP_WORDS.has(word)
      ? unmatched.findIndex((w) => w.length > word.length && w.startsWith(word.length > 4 ? word : stemBase) &&
        /^(s)?(men|man|women|woman|people|person|persons|folks?)$/.test(w.slice(word.length > 4 ? word.length : stemBase.length)))
      : -1;
    if (stem >= 0) { unmatched.splice(stem, 1); continue; }

    // Professional acronyms may expand when every initial lines up: pmhnp ->
    // psychiatric mental health nurse practitioners. This avoids arbitrary long guesses.
    const phraseExpansion = !abbreviationUsed && word.length >= 4 && word.length <= 6 && !RELATIONSHIP_WORDS.has(word)
      ? [3, 2].map((len) => len <= word.length ? unmatched.findIndex((_, start) => start + len <= unmatched.length &&
        unmatched.slice(start, start + len).map((w) => w[0]).join('') === (len === word.length ? word : word.slice(-len))) : -1)
      : [-1, -1];
    const pLen = phraseExpansion[0] >= 0 ? 3 : phraseExpansion[1] >= 0 ? 2 : 0;
    if (pLen) { unmatched.splice(phraseExpansion[pLen === 3 ? 0 : 1], pLen); abbreviationUsed = true; continue; }
    // Hyphenated expansions keep their small words in the initials: sahm -> stay-at-home mom.
    const acro = word.replace(/s$/, '');
    const hyphen = !abbreviationUsed && acro.length >= 3 && acro.length <= 5 && !RELATIONSHIP_WORDS.has(word)
      ? (after.toLowerCase().match(/[a-z]+(?:-[a-z]+)+\s+[a-z]+/g) ?? []).find((ph) => ph.split(/[\s-]+/).map((x) => x[0]).join('') === acro)
      : undefined;
    if (hyphen) {
      for (const part of meaningTokens(hyphen)) { const k = unmatched.indexOf(part); if (k >= 0) unmatched.splice(k, 1); }
      abbreviationUsed = true; continue;
    }
    // Decades read as ages: 70s -> 70 year olds.
    const decade = word.match(/^(\d{2})s$/);
    if (decade) {
      const k = unmatched.indexOf(decade[1]);
      if (k >= 0 && /\b\d{2}\s+years?(\s+olds?)?\b|\b\d{2}s\b/.test(after)) { unmatched.splice(k, 1); continue; }
    }

    // Permit one recognizable short-form expansion, such as qbs -> quarterbacks.
    const expansion = !abbreviationUsed && word.length <= 4 && !RELATIONSHIP_WORDS.has(word)
      ? unmatched.findIndex((w) => w.length >= 4 && w[0] === word[0]) : -1;
    if (expansion >= 0) { unmatched.splice(expansion, 1); abbreviationUsed = true; continue; }
    return false;
  }
  return true;
}
