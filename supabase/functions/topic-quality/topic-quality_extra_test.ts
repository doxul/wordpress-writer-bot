import { applyRules, safeAiRewrite } from './topic-rules.ts';
Deno.test('platform tags stripped, spiritual gifts removed, gendered repeat collapsed', () => {
  const [a, b, c, d] = applyRules(["gifts for mother's day reddit", 'scripture about using your gifts for god', "men's best gifts for men", 'gifts for old men on amazon'], 'gifts');
  if (a.cleaned !== "gifts for mother's day") throw new Error(a.cleaned);
  if (b.verdict !== 'removed') throw new Error('scripture kept');
  if (c.cleaned !== 'best gifts for men') throw new Error(c.cleaned);
  if (d.cleaned !== 'gifts for old men') throw new Error(d.cleaned);
});
Deno.test('hyphenated acronym and decade rewrites are safe', () => {
  if (!safeAiRewrite('gifts for sahms', 'gifts for stay-at-home moms')) throw new Error('sahms');
  if (!safeAiRewrite('gifts for 70s', 'gifts for 70 year olds')) throw new Error('70s');
  if (safeAiRewrite('gifts for 70s', 'gifts for 80 year olds')) throw new Error('80 accepted');
});
