import { stripHtml } from '../_shared/grounding.ts';

export interface QualityFinding { verdict: string; confidence: string; evidence: string }
const normalize = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const NET_WORTH = /\b(net\s*worth|wealth|fortune|salary|earnings|income|valuation|richest)\b/i;
const GENERIC = new Set('net worth how much is was the a an of and biography bio wiki age today estimated current'.split(' '));

export function inspectQuality(titleHtml: string, slug: string, html: string): QualityFinding[] {
  const title = stripHtml(titleHtml), text = stripHtml(html), findings: QualityFinding[] = [];
  const add = (verdict: string, confidence: string, evidence: string) => findings.push({ verdict, confidence, evidence });
  const words = text.match(/[\p{L}\p{N}]+/gu) || [];
  if (!words.length) add('empty_body', 'high', 'No readable article text after removing markup, styles and scripts.');
  else if (words.length < 150) add('stub_article', 'medium', `Only ${words.length} readable words; review for an incomplete article.`);
  if (/lorem ipsum|insert (?:name|content|text) here|\{\{\s*(?:name|subject|content)\s*\}\}|\[insert [^\]]+\]/i.test(text)) add('placeholder_content', 'high', 'Article contains unfinished template or placeholder text.');
  if (!title || /^(?:how much(?: is)?|net worth|what is|untitled)(?:\s+\d{4})?\??$/i.test(title) || /\b(?:of|and|with|for|is)\s*[?:-]?$/i.test(title)) add('incomplete_title', 'medium', `Title appears empty or unfinished: ${title || '(empty)'}`);
  if (/\b(?:asdf|qwerty|blah blah|lorem ipsum)\b/i.test(`${title} ${slug}`) || /\b(?:asdf|qwerty|blah blah)\b/i.test(text)) add('nonsense_text', 'high', 'Recognizable filler or keyboard-mash text found in title, slug or article.');
  const normalizedTitle = normalize(title);
  const normalizedSlug = normalize(slug);
  const titleIdentity = normalizedTitle.split(' ').filter((t) => !GENERIC.has(t) && !/^\d+$/.test(t));
  const slugIdentity = normalizedSlug.split(' ').filter((t) => !GENERIC.has(t) && !/^\d+$/.test(t));
  if (titleIdentity.length >= 2 && slugIdentity.length >= 2 && !titleIdentity.some((t) => slugIdentity.includes(t))) add('title_slug_mismatch', 'medium', `Title and address have no subject words in common: ${title} / ${slug}. Review old addresses and aliases.`);
  const corruptTokens = words.filter((w) => /^[a-z]{10,}$/i.test(w) && !/[aeiouy]/i.test(w));
  if (corruptTokens.length >= 10 && corruptTokens.length / Math.max(1, words.length) > 0.2) add('gibberish_body', 'medium', `${corruptTokens.length} unusually long vowel-free words comprise over 20% of the body. Review for corrupted text.`);
  const offTopic = /\b(?:recipe|ingredients|cooking instructions|coupon code|download apk|weather forecast)\b/i;
  if (offTopic.test(title) && !NET_WORTH.test(title)) add('off_topic', 'medium', `Title suggests unrelated material rather than net-worth coverage: ${title}`);
  else if (offTopic.test(text) && !NET_WORTH.test(`${title} ${text}`)) add('off_topic', 'medium', 'Article contains unrelated topic indicators and no net-worth/wealth context.');

  // Strip the title, navigation and summary tables from the identity evidence.
  const withoutChrome = html.replace(/<(h[1-6]|table|nav|header|style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  const paragraphs = [...withoutChrome.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => stripHtml(m[1])).filter((p) => p.split(/\s+/).length >= 12);
  const body = paragraphs.length ? paragraphs.join(' ') : stripHtml(withoutChrome);
  const lead = paragraphs[0] || body.slice(0, 900);
  const subjectTokens = normalize(title).split(' ').filter((t) => !GENERIC.has(t) && !/^\d+$/.test(t));
  const slugTokens = normalize(slug).split(' ');
  const personContext = /\b(?:actor|actress|singer|rapper|comedian|athlete|born|musician)\b/i.test(body);
  const nonSolo = /\b(?:wife|husband|spouse|partner|mother|father|son|daughter|sister|brother|cast|company|games|corporation|founder|creator|and|versus|vs)\b/i.test(title);
  if (subjectTokens.length >= 2 && subjectTokens.length <= 3 && subjectTokens.every((t) => slugTokens.includes(t)) && personContext && !nonSolo) {
    const subject = subjectTokens.join(' '), normalizedBody = ` ${normalize(body)} `;
    const identity = lead.match(/^\s*([\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){1,2})\s+(?:is|was|has been)\s+(?:an?\s+)?/u)?.[1];
    if (identity) {
      const other = normalize(identity);
      const otherTokens = other.split(' ');
      const count = normalizedBody.split(` ${other} `).length - 1;
      if (otherTokens.every((t) => !subjectTokens.includes(t)) && !normalizedBody.includes(` ${subject} `) && count >= 3) add('subject_mismatch', 'high', `Title/slug name ${subject}; opening identifies ${identity}, repeated ${count} times in the body, while the title subject is absent. Review aliases before correcting.`);
    }
  }
  return findings;
}