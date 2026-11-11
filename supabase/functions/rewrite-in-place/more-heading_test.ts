import { fixMoreHeading } from './more-heading.ts';
Deno.test('fixes live heading', () => {
  const h = '<h2 style="font-size: 1.75rem; font-weight: 700; color: #1a202c; margin: 40px 0 30px 0; text-align: center;">Top 10 Best Gift Ideas For 80-Year-Old Woman in 2026</h2>';
  const r = fixMoreHeading(h)!;
  if (r.neu !== '10 More Gift Ideas For 80-Year-Old Woman in 2026') throw new Error(r.neu);
  if (!r.html.includes('>10 More Gift Ideas')) throw new Error('not replaced');
});
Deno.test('top3 heading untouched', () => {
  if (fixMoreHeading('<h2 style="margin:40px 0 20px 0;">Our Top 3 Picks</h2>')) throw new Error('matched');
});
