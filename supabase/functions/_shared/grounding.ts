// Shared grounding / research-quality helpers.
// Used by generate-post (pre-publish quality gate) and content-audit
// (site-wide report on already published articles), so both judge an
// article by exactly the same rules.

const STOP_WORDS = new Set([
  'The', 'This', 'That', 'These', 'Those', 'He', 'She', 'They', 'It', 'His', 'Her', 'Their',
  'In', 'On', 'At', 'By', 'For', 'From', 'With', 'And', 'But', 'Or', 'As', 'If', 'When', 'While',
  'While', 'Net', 'Worth', 'Frequently', 'Asked', 'Questions', 'Early', 'Life', 'Career',
  'Personal', 'Family', 'Overview', 'Conclusion', 'Summary', 'Introduction', 'Table', 'Contents',
  'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September',
  'October', 'November', 'December', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday',
  'Saturday', 'Sunday', 'American', 'British', 'Canadian', 'Australian', 'Indian', 'However',
  'Although', 'Today', 'Instagram', 'Twitter', 'Facebook', 'YouTube', 'TikTok', 'Wikipedia',
  'Also', 'There', 'Many', 'Most', 'Some', 'One', 'Two', 'Three', 'What', 'Who', 'How', 'Why',
  'Read', 'More', 'About', 'Source', 'Sources', 'Age', 'Height', 'Weight', 'Born', 'Died',
]);

export function fold(s: string): string {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stripHtml(html: string): string {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#8217;|&#39;/g, "'").replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

export const HEDGE_PHRASES = /(no (?:publicly )?(?:available|reliable|verified|confirmed) information|not publicly (?:known|available|disclosed|documented)|information (?:is|was) (?:not|un)available|as of my (?:knowledge|last update)|there (?:is|are) no (?:public|reliable) (?:records?|sources?|details?)|cannot be (?:verified|confirmed)|little(?: to no)? information|remains? unknown|it is (?:believed|rumored|speculated)|has not been (?:disclosed|confirmed|revealed))/gi;

// Concrete specifics an article claims: multi-word proper nouns, years, money.
export function extractClaims(text: string, subjectName = ''): {
  names: string[]; years: string[]; money: string[];
} {
  const subjTokens = new Set(fold(subjectName).split(' ').filter(Boolean));
  const names = new Set<string>();
  const properRuns = text.match(/\b[A-Z][a-zA-Z'’-]+(?:\s+[A-Z][a-zA-Z'’-]+){1,3}\b/g) || [];
  for (const run of properRuns) {
    const parts = run.split(/\s+/).filter((p) => !STOP_WORDS.has(p));
    if (parts.length < 2) continue;
    const candidate = parts.join(' ');
    const f = fold(candidate);
    if (!f) continue;
    // Ignore the subject's own name — it is trivially grounded.
    const cTokens = f.split(' ');
    if (cTokens.every((t) => subjTokens.has(t))) continue;
    names.add(candidate);
  }
  const years = new Set<string>();
  for (const y of text.match(/\b(19\d{2}|20[0-4]\d)\b/g) || []) years.add(y);
  const money = new Set<string>();
  for (const m of text.match(/\$\s?[\d.,]+\s?(?:thousand|million|billion|k|m|b)?/gi) || []) {
    money.add(m.replace(/\s+/g, ' ').trim().toLowerCase());
  }
  return { names: [...names], years: [...years], money: [...money] };
}

export interface GroundingReport {
  checked: number;
  ungrounded: number;
  ratio: number;
  hedgeCount: number;
  hedgeRatio: number;
  repeatedMoney: boolean;
  missing: string[];
  examples: string[];
}

// Compare the article's specifics against the evidence we actually collected.
export function groundingReport(articleText: string, evidence: string, subjectName = ''): GroundingReport {
  const ev = fold(evidence);
  const claims = extractClaims(articleText, subjectName);
  const check = [
    ...claims.names.map((n) => ({ kind: 'name', v: n })),
    ...claims.years.map((y) => ({ kind: 'year', v: y })),
  ];
  const examples: string[] = [];
  let ungrounded = 0;
  for (const c of check) {
    const f = fold(c.v);
    const present = c.kind === 'year' ? ev.includes(f) : fold(c.v).split(' ').every((t) => ev.includes(t));
    if (!present) {
      ungrounded++;
      if (examples.length < 8) examples.push(c.v);
    }
  }
  const hedgeCount = (articleText.match(HEDGE_PHRASES) || []).length;
  const words = articleText.split(/\s+/).length || 1;
  // Same figure printed many times is the invented-number signature.
  const moneyCounts = new Map<string, number>();
  for (const m of articleText.match(/\$\s?[\d.,]+\s?(?:thousand|million|billion)?/gi) || []) {
    const k = m.replace(/\s+/g, '').toLowerCase();
    moneyCounts.set(k, (moneyCounts.get(k) || 0) + 1);
  }
  const distinctMoney = moneyCounts.size;
  const topMoney = Math.max(0, ...moneyCounts.values());
  const repeatedMoney = distinctMoney <= 1 && topMoney >= 6;

  const missing: string[] = [];
  if (!/\b(born|birth)\b/i.test(articleText)) missing.push('date of birth');
  if (claims.names.length < 3) missing.push('named people/works');
  if (!claims.years.length) missing.push('dates');

  return {
    checked: check.length,
    ungrounded,
    ratio: check.length ? ungrounded / check.length : 0,
    hedgeCount,
    hedgeRatio: hedgeCount / (words / 1000),
    repeatedMoney,
    missing,
    examples,
  };
}

export interface ResearchScore {
  score: number;
  missing: string[];
  thin: boolean;
}

// How much real material do we have BEFORE writing?
export function scoreResearch(researchBlock: string, bioFields: Record<string, unknown> = {}): ResearchScore {
  const text = String(researchBlock || '');
  const missing: string[] = [];
  let score = 0;

  const has = (re: RegExp) => re.test(text);
  const bioVal = (k: string) => {
    const v = bioFields?.[k];
    return typeof v === 'string' && v.trim() && !/not publicly|unknown|no record/i.test(v);
  };

  if (has(/\bborn\b[^.]{0,60}\b(19\d{2}|20\d{2})\b/i) || bioVal('birthDate')) score += 2; else missing.push('date of birth');
  if (has(/\b(born|raised|grew up|from)\b[^.]{0,80},\s*[A-Z][a-z]+/) || bioVal('birthPlace')) score += 1; else missing.push('birthplace');
  if (has(/\b(actor|actress|singer|rapper|model|performer|author|writer|director|producer|athlete|player|comedian|entrepreneur|host|musician|youtuber|influencer)\b/i) || bioVal('profession')) score += 1; else missing.push('occupation');
  if ((text.match(/\b(19\d{2}|20[0-2]\d)\b/g) || []).length >= 3) score += 1; else missing.push('career dates');
  if (has(/\b(starred|appeared|released|debut|signed|won|nominated|founded|published|joined)\b/i)) score += 2; else missing.push('career milestones');
  if (has(/\b(married|spouse|husband|wife|partner|children|son|daughter|parents|mother|father|siblings?)\b/i) || bioVal('spouse') || bioVal('children')) score += 1; else missing.push('family');
  if (has(/\b(school|university|college|graduated|studied)\b/i)) score += 1; else missing.push('education');
  if (has(/\bnet worth\b[^.]{0,60}\$/i)) score += 1; else missing.push('sourced net worth');

  const sourceCount = (text.match(/^\[\d+\]/gm) || []).length;
  if (sourceCount >= 3) score += 1;
  if (text.length < 1200) missing.push('very little source text');

  return { score, missing, thin: score < 5 || text.length < 1200 };
}
