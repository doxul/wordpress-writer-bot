import { reorderTopLast } from './reorder-top-last.ts';
const blk = (n: number, u: string) => `\n<div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:8px;padding:25px;margin:30px 0;">\n  <h3 class="amztitle" style="x">${n}. P${u}</h3><div><a href="https://a/${u}" target="_blank" class="amzbutton">Buy</a></div>\n</div>`;
const top = `<div><a href="https://a/2" class="amzbutton">x</a><a href="https://a/1" class="amzbutton">x</a><a href="https://a/3" class="amzbutton">x</a></div>`;
const post = `${top}<h2 style="margin: 40px 0 30px 0;">10 More X</h2>` + [1,2,3,4,5,6,7,8,9,10].map((n) => blk(n, String(n))).join('') + '\n</div>';
Deno.test('top 3 become 8,9,10 and renumbered', () => {
  const r = reorderTopLast(post) as { html: string };
  const t = [...r.html.matchAll(/amztitle[^>]*>([^<]*)</g)].map((m) => m[1]);
  if (t.join('|') !== '1. P4|2. P5|3. P6|4. P7|5. P8|6. P9|7. P10|8. P1|9. P2|10. P3') throw new Error(t.join('|'));
  if (!r.html.endsWith('\n</div>')) throw new Error('tail lost');
});
Deno.test('idempotent', () => {
  const r = reorderTopLast((reorderTopLast(post) as { html: string }).html);
  if (!('skip' in r) || r.skip !== 'already') throw new Error(JSON.stringify(r));
});
