import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { ECONOMY_CHUNK, economyModel, economyTokenLimit, economyPrompts, economyRows, copiedPhrases, economyProseFor, l27BatchPrompt } from './listicle-economy.ts';
import { normalizeCategory } from './listicle-2027.ts';
import { descriptionLengthOk } from './listicle-economy.ts';

Deno.test('One thorough paragraph passes the description word minimum; short descriptions do not', () => {
  const paragraph = 'This ceramic mug holds a generous serving of coffee for a relaxed morning at home. Its wide handle gives the recipient a comfortable place to grip while the solid base helps it sit steadily on a desk beside their breakfast.';
  assertEquals(paragraph.split(/\s+/).length, 40);
  assertEquals(descriptionLengthOk(paragraph), true);
  assertEquals(descriptionLengthOk(paragraph.replace('Its wide', '\n\nIts wide')), true);
  assertEquals(descriptionLengthOk(paragraph.split(/\s+/).slice(0, 39).join(' ')), false);
  assertEquals(descriptionLengthOk('A ceramic mug for morning coffee.\n\nIt sits on a desk.'), false);
  assertEquals(descriptionLengthOk(''), false);
});

Deno.test('Option C keeps prose on 8B', () => {
  assertEquals(economyModel('l27-prose'), 'meta-llama/Meta-Llama-3.1-8B-Instruct');
});
Deno.test('Option C puts grouped titles and extras on 1B', () => {
  assertEquals(economyModel('l27-structured'), 'meta-llama/Llama-3.2-1B-Instruct');
});
Deno.test('Repairs retain 8B quality and other templates are not rerouted', () => {
  assertEquals(economyModel('l27-repair'), 'meta-llama/Meta-Llama-3.1-8B-Instruct');
  assertEquals(economyModel('product'), undefined);
});
Deno.test('Step 1 uses six product chunks and bounded generation', () => {
  assertEquals(ECONOMY_CHUNK, 6);
  assertEquals(economyTokenLimit('l27-prose'), 3000);
  assertEquals(economyTokenLimit('l27-structured'), 2600);
});
Deno.test('Shared description instructions and product facts remain in grouped prompts', () => {
  const prompts = economyPrompts('Gifts for Dad', 'Write four sentences about {product_title} for {topic}.', [{ id: 7, title: 'Coffee Mug', facts: 'Ceramic, 12 ounces' }]);
  assertEquals(prompts.prose.includes('Write four sentences about the corresponding Amazon item for Gifts for Dad.'), true);
  assertEquals(prompts.prose.includes('Ceramic, 12 ounces'), true);
  assertEquals(prompts.structured.includes('Ceramic, 12 ounces'), true);
});
Deno.test('Out of order structured results stay bound to original product IDs', () => {
  const result = economyRows('{"items":[{"id":5,"title":"Ceramic Coffee Mug"},{"id":2,"title":"Wool Throw Blanket"}]}', [2, 5]);
  assertEquals(result.get(2)?.title, 'Wool Throw Blanket');
  assertEquals(result.get(5)?.title, 'Ceramic Coffee Mug');
});
Deno.test('Duplicate IDs, missing rows, unknown IDs and malformed JSON cannot pass', () => {
  const result = economyRows('{"items":[{"id":2,"title":"A"},{"id":2,"title":"B"},{"id":99,"title":"C"}]}', [2, 5]);
  assertEquals(result.size, 0);
  assertEquals(economyRows('bad json', [2]).size, 0);
});

Deno.test('Step 2 categorizes food from Amazon facts without AI', () => {
  assertEquals(normalizeCategory('', 'Premium Assortment Chocolate Candy Gourmet Snacks'), 'Food & Drink');
});
Deno.test('Step 2 categorizes gadgets without AI', () => {
  assertEquals(normalizeCategory('', 'Bluetooth Speaker'), 'Gadgets');
});
Deno.test('Step 2 categorizes hardware without AI', () => {
  assertEquals(normalizeCategory('', 'Cordless Drill Tool Kit'), 'Tools & Hardware');
});

Deno.test('Grouped prose uses ID markers without JSON grammar and retains paragraphs', () => {
  const rows = economyRows('===ITEM 7===\nFirst paragraph.\n\nSecond paragraph.\n===END===\n===ITEM 9===\nOther item.\n===END===', [7, 9]);
  assertEquals(rows.get(7)?.description, 'First paragraph.\n\nSecond paragraph.');
  assertEquals(rows.get(9)?.description, 'Other item.');
});
Deno.test('Truncated prose requires repair instead of accepting an incomplete item', () => {
  assertEquals(economyRows('===ITEM 7===\nTruncated response', [7]).size, 0);
});

Deno.test('Targeted repair identifies the exact six-word Amazon phrase to avoid', () => {
  assertEquals(copiedPhrases('It covers every year since the day of birth.', ['Every year since the day of birth']), ['every year since the day of', 'year since the day of birth']);
  assertEquals(copiedPhrases('A useful gift for everyday comfort.', ['Warm fleece blanket']), []);
});
import { l27MinOk as _l27MinOk } from "./listicle-economy.ts";
Deno.test("l27MinOk: 5 or more products publishes", () => {
  if (!_l27MinOk(5) || !_l27MinOk(30) || _l27MinOk(4)) throw new Error("min rule broken");
});

Deno.test('llama-turbo routes Listicle 2027 prose and repairs to 8B Turbo, structured stays 1B', () => {
  const prose = economyProseFor('llama-turbo');
  assertEquals(prose, 'meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo');
  assertEquals(economyProseFor('llama-only'), 'meta-llama/Meta-Llama-3.1-8B-Instruct');
  assertEquals(economyModel('l27-repair', prose), prose);
  assertEquals(l27BatchPrompt('l27-prose-0', 'x', prose).model, prose);
  assertEquals(l27BatchPrompt('l27-repair-1-3-d', 'x', prose).model, prose);
  assertEquals(l27BatchPrompt('l27-structured-0', 'x', prose).model, 'meta-llama/Llama-3.2-1B-Instruct');
  assertEquals(l27BatchPrompt('l27-prose-0', 'x', prose).presence_penalty, 0.3);
});

import { promptTitle, extrasShort, MAX_PROS, MAX_CONS } from './listicle-economy.ts';
Deno.test('Items are sent as compact lines, not JSON', () => {
  const p = economyPrompts('Gifts', 'x', [{ id: 3, title: 'Mug', facts: 'Ceramic' }]);
  assertEquals(p.prose.includes('[#3] Mug | Ceramic'), true);
  assertEquals(p.prose.includes('"facts"'), false);
});
Deno.test('Structured prompt uses short facts and asks for 3-4 pros and 2-3 cons', () => {
  const p = economyPrompts('Gifts', 'x', [{ id: 3, title: 'Mug', facts: 'Ceramic long facts here', briefFacts: 'Ceramic' }]);
  assertEquals(p.structured.includes('[#3] Mug | Ceramic\n'), true);
  assertEquals(p.structured.includes('long facts here'), false);
  assertEquals(p.prose.includes('long facts here'), true);
  assertEquals(p.structured.includes('3 to 4'), true);
  assertEquals(p.structured.includes('2 to 3 cons'), true);
});
Deno.test('Prompt titles are cut to 90 chars at a word break', () => {
  const t = promptTitle('Insulated Stainless Steel Water Bottle 32oz Double Wall Vacuum Flask with Straw Lid BPA Free Leak Proof for Hiking Camping');
  assertEquals(t.length <= 90, true);
  assertEquals(t.endsWith(' '), false);
  assertEquals(promptTitle('Mug'), 'Mug');
});
Deno.test('Parser keeps up to 4 pros and 3 cons', () => {
  const r = economyRows('{"items":[{"id":1,"title":"Mug","pros":["It holds plenty of coffee","The glaze resists chips well","It is dishwasher safe daily","The handle stays cool always","It stacks neatly in cupboards"],"cons":["Size might be small for some","Weight could feel heavy daily","Color may differ from photos","Batteries might not be included"]}]}', [1]).get(1);
  assertEquals(r?.pros?.length, MAX_PROS);
  assertEquals(r?.cons?.length, MAX_CONS);
});
Deno.test('2 pros and 2 cons pass; fewer is sent to repair', () => {
  assertEquals(extrasShort({ pros: ['a', 'b'], cons: ['c', 'd'] }), false);
  assertEquals(extrasShort({ pros: ['a', 'b'], cons: ['c'] }), true);
  assertEquals(extrasShort({ pros: ['a'], cons: ['c', 'd'] }), true);
  assertEquals(extrasShort({ pros: ['a', 'b', 'c'], cons: ['d'] }), true);
  assertEquals(extrasShort({ pros: ['a', 'b', 'c'], cons: ['d', 'e'] }), false);
});

import { isWeakCon } from './listicle-economy.ts';
Deno.test('weak check-style cons are rejected, proper cons kept', () => {
  assertEquals(isWeakCon('Check size'), true);
  assertEquals(isWeakCon('Verify weight before buying'), true);
  assertEquals(isWeakCon('Weight might be too much for small shelves'), false);
  const rows = economyRows(JSON.stringify({ items: [{ id: 1, title: 'Wall Clock', pros: ['a b c d', 'e f g h', 'i j k l'], cons: ['Check size', 'Check weight'] }] }), [1]);
  assertEquals(rows.get(1)?.cons, []);
  assertEquals(extrasShort(rows.get(1) as any), true);
});

import { cleanCons } from './listicle-economy.ts';
Deno.test('pro-style cons are rejected, real drawbacks kept', () => {
  assertEquals(isWeakCon('Ideal for jogging and running'), true);
  assertEquals(isWeakCon('A Disney-themed board book for infants'), true);
  assertEquals(isWeakCon('Glass material could be fragile'), false);
  assertEquals(isWeakCon('Stitching around the edges wears out over time'), false);
  assertEquals(isWeakCon('Colors look duller than the listing photos'), false);
  assertEquals(cleanCons(['Soft fabric is easy to wash', 'Size might be small for adults'], ['Soft fabric is easy to wash']), ['Size might be small for adults']);
});

import { liteCombinedPrompt as _lite, isL27Lite as _isLite, economyProseFor as _proseFor, ECONOMY_PROSE_TURBO as _TURBO, l27BatchPrompt as _bp, economyRows as _rows } from './listicle-economy.ts';
Deno.test('lite: facts sent once, one combined prompt, Turbo model', () => {
  const p = _lite('gifts for dad', 'Write 2 paragraphs about {product_title}.', [{ id: 0, title: 'Mug', facts: 'LONGFACTS', briefFacts: 'Brand: X. 14 oz ceramic' }]);
  if (p.split('14 oz ceramic').length !== 2) throw new Error('facts must appear once');
  if (p.includes('LONGFACTS')) throw new Error('full facts must not be sent');
  if (!_isLite('llama-lite') || _proseFor('llama-lite') !== _TURBO) throw new Error('routing');
  const b = _bp('l27-combined-0', p, _TURBO);
  if (b.model !== _TURBO || b.max_tokens !== 2600) throw new Error('batch params');
  if (_bp('l27-repair-0-3-c', p, _TURBO).model !== _TURBO) throw new Error('repair model');
});
Deno.test('lite: combined JSON parses description + pros/cons', () => {
  const r = _rows(JSON.stringify({ items: [{ id: 2, title: 'Ceramic Coffee Mug', description: 'A mug. Nice.\n\nSecond para.', pros: ['It holds 14 oz of coffee', 'The ceramic body keeps drinks warm', 'It is safe in the dishwasher'], cons: ['It might be too heavy for travel bags.', 'The handle could feel small for large hands.'] }] }), [2]).get(2)!;
  if (!r.description?.includes('\n\n') || r.pros?.length !== 3 || r.cons?.length !== 2) throw new Error(JSON.stringify(r));
});
Deno.test('lite: paragraphs array joins into two paragraphs', () => {
  const r = _rows(JSON.stringify({ items: [{ id: 1, title: 'Ceramic Coffee Mug', paragraphs: ['One. Two.', 'Three. Four.'], pros: ['a b c d'], cons: ['It might be heavy to carry.'] }] }), [1]).get(1)!;
  if (r.description !== 'One. Two.\n\nThree. Four.') throw new Error(r.description);
});
Deno.test('lite: JSON5-style model output still parses', () => {
  const r = _rows("Here: {items:[{id:4,title:'Wool Throw Blanket',paragraphs:['A. B.','C. D.',],pros:['Soft knit yarn'],cons:['It may shed fibres after washing.',],}]}", [4]).get(4)!;
  if (r.title !== 'Wool Throw Blanket' || r.cons?.length !== 1) throw new Error(JSON.stringify(r));
});
Deno.test('lite: broken long output keeps the items that still parse', () => {
  const raw = '{"items":[{"id":0,"title":"Glass Jar","paragraphs":["A. B.","C. D."],"pros":["x y z"],"cons":["It may chip if dropped."]},{"id":1,"title":"Cross",\n { pros: [ broken';
  const m = _rows(raw, [0, 1]);
  if (!m.get(0)?.title || m.has(1)) throw new Error('salvage');
});

import { needsBatchRepair as _nbr, repairItemCount as _ric } from './listicle-economy.ts';
Deno.test('repair batch needs 4+ distinct failing items', () => {
  const l = (id: number, k = 'c') => `l27-repair-0-${id}-${k}`;
  if (_ric([l(1, 'd'), l(1, 's'), l(2)]) !== 2) throw new Error('count');
  if (_nbr([l(1), l(2), l(3)])) throw new Error('3 items must skip repair');
  if (!_nbr([l(1), l(2), l(3), l(4)])) throw new Error('4 items must repair');
});

import { isWeakPro, cleanPros } from './listicle-economy.ts';
Deno.test('fragment pros are weak; full-sentence pros pass', () => {
  assertEquals(isWeakPro('Real rose'), true);
  assertEquals(isWeakPro("It's a real rose that lasts"), false);
  assertEquals(isWeakPro('Comes with a gift box and'), true);
  assertEquals(cleanPros(['Real rose', 'It comes in a gift box', 'It comes in a gift box.']), ['It comes in a gift box']);
});
Deno.test('one good pro left after cleanup triggers repair', () => {
  const pros = cleanPros(['Real rose', 'Soft fabric', 'It ships with a velvet gift box']);
  assertEquals(extrasShort({ pros, cons: ['It might wilt if left in direct sun', 'The box could arrive slightly dented'] }), true);
});

import { completeProse, PROSE_CUTOFF_CHARS } from './listicle-economy.ts';
const P1 = 'This ceramic mug holds a generous serving of coffee for a relaxed morning at home. Its wide handle gives a comfortable grip.';
const P2 = 'The glaze is dishwasher safe, so cleaning up takes very little effort. It suits a dad who enjoys a slow start to the day';
const one = (body: string, tail = '\n===END===') => economyRows(`===ITEM 3===\n${body}${tail}`, [3]).get(3)?.description;
Deno.test('parser: a complete two-paragraph description ending with a period is returned unchanged', () => {
  assertEquals(one(`${P1}\n\n${P2}.`), `${P1}\n\n${P2}.`);
});
Deno.test('parser: a complete description missing only its last full stop is kept and gets a period', () => {
  assertEquals(one(`${P1}\n\n${P2}`), `${P1}\n\n${P2}.`);
  assertEquals(descriptionLengthOk(one(`${P1}\n\n${P2}`)!), true);
});
Deno.test('parser: closing quotation marks and brackets are preserved', () => {
  assertEquals(one(`${P1}\n\nThe lid carries the engraved message "Best Dad Ever."`), `${P1}\n\nThe lid carries the engraved message "Best Dad Ever."`);
  assertEquals(one(`${P1}\n\nThe lid carries the engraved message "Best Dad Ever"`), `${P1}\n\nThe lid carries the engraved message "Best Dad Ever".`);
  assertEquals(one(`${P1}\n\nThe lid carries the engraved message “Best Dad Ever.”`), `${P1}\n\nThe lid carries the engraved message “Best Dad Ever.”`);
  assertEquals(one(`${P1}\n\nIt arrives in a sturdy gift box (ribbon included)`), `${P1}\n\nIt arrives in a sturdy gift box (ribbon included).`);
});
Deno.test('parser: an exclamation or question mark ending is returned unchanged', () => {
  assertEquals(one(`${P1}\n\nHe will reach for it every single morning!`), `${P1}\n\nHe will reach for it every single morning!`);
  assertEquals(one(`${P1}\n\nWho would not enjoy that?`), `${P1}\n\nWho would not enjoy that?`);
});
Deno.test('parser: a genuinely truncated final sentence is still rejected', () => {
  assertEquals(one(`${P1}\n\nThe glaze is dishwasher safe and it comes with a`), undefined);
  assertEquals(one(`${P1}\n\nThe glaze is dishwasher safe,`), undefined);
  assertEquals(one(`${P1}\n\nIt suits`), undefined);
  assertEquals(economyRows('===ITEM 3===\nThis ceramic mug holds a generous serving of coffee for a relaxed morning', [3]).size, 0);
  // Ending on a whole word is not enough when the reply is long enough to have hit the output limit.
  const long = `===ITEM 2===\n${'Filler sentence for a very long reply. '.repeat(Math.ceil(PROSE_CUTOFF_CHARS / 39))}\n===END===\n===ITEM 3===\n${P1}\n\n${P2}`;
  assertEquals(economyRows(long, [2, 3]).has(3), false);
  assertEquals(economyRows(long, [2, 3]).has(2), true);
});
Deno.test('parser: a description below the minimum word count still fails the length check', () => {
  const short = one('A nice mug for dad.\n\nIt holds his morning coffee');
  assertEquals(short, 'A nice mug for dad.\n\nIt holds his morning coffee.');
  assertEquals(descriptionLengthOk(short!), false);
});
Deno.test('parser: missing or malformed item markers are never accepted', () => {
  assertEquals(economyRows(`${P1}\n\n${P2}.`, [3]).size, 0);
  assertEquals(economyRows(`===ITEM three===\n${P1}\n\n${P2}.\n===END===`, [3]).size, 0);
  assertEquals(economyRows(`== ITEM 3 ==\n${P1}\n\n${P2}.\n===END===`, [3]).size, 0);
  assertEquals(economyRows(`===ITEM 8===\n${P1}\n\n${P2}\n===END===`, [3]).size, 0);
  assertEquals(economyRows(`===ITEM 3===\n${P1}\n\n${P2}\n===END===\n===ITEM 3===\n${P1}\n===END===`, [3]).size, 0);
  // Leftover marker text inside a body is not a description.
  assertEquals(one(`${P1}\n\n===ITEM NOT USED HERE ===`, ''), undefined);
});
Deno.test('parser: multiple sentences and paragraphs keep their breaks, and each item keeps its own ID', () => {
  const rows = economyRows(`===ITEM 3===\n${P1}\n\n${P2}\n===END===\n===ITEM 4===\nFirst. Second. Third.\n\nFourth. Fifth.\n===END===`, [3, 4]);
  assertEquals(rows.get(3)?.description, `${P1}\n\n${P2}.`);
  assertEquals(rows.get(4)?.description, 'First. Second. Third.\n\nFourth. Fifth.');
});
Deno.test('parser: a final item followed by ===END=== without terminal punctuation is recovered', () => {
  const rows = economyRows(`===ITEM 8===\nOther item.\n===END===\n===ITEM 9===\n${P1}\n\n${P2}\n\n===END===`, [8, 9]);
  assertEquals(rows.get(9)?.description, `${P1}\n\n${P2}.`);
  assertEquals(rows.get(8)?.description, 'Other item.');
});
Deno.test('parser: a broken end marker after a finished description is removed, not treated as a cut-off', () => {
  for (const tail of ['\n\n ===END', '\n===END==', '\n\n===END ===', '\n### END ###', '\n\n---', '\n\n ===END!==']) {
    assertEquals(one(`${P1}\n\n${P2}.`, tail), `${P1}\n\n${P2}.`);
  }
  assertEquals(one(`${P1}\n\n${P2}.\n ===END==`, '\n===ITEM 4===\nNext.\n===END==='), `${P1}\n\n${P2}.`);
  assertEquals(completeProse('===END'), '');
});
Deno.test('parser: a rambling over-length reply without a final full stop is not recovered', () => {
  const ramble = `${P1}\n\n${'it keeps going on about gifts and more gifts '.repeat(20)}for the day`;
  assertEquals(one(ramble), undefined);
  assertEquals(one(`${ramble}.`), `${ramble}.`);
});

import { l27ChunkSize, LEGACY_ECONOMY_CHUNK, LITE_CHUNK as _LITE_CHUNK } from './listicle-economy.ts';
import { chunkIndexes as _groups } from './listicle-top3.ts';
const SENT = 'This ceramic mug holds a generous serving of coffee for a relaxed morning at home.';
// A batch as the provider returns it: one prose text per group label, written for the groups of the given size.
const batchTexts = (count: number, size: number) => Object.fromEntries(_groups(count, size).map((ids, g) =>
  [`l27-prose-${g}`, ids.map((id) => `===ITEM ${id}===\nItem ${id} text. ${SENT}\n===END===`).join('\n')]));
// What assembly does: regroup with the resolved size, then read each group's text by its label.
const assemble = (count: number, texts: Record<string, string>, saved?: unknown) => {
  const out = new Map<number, string>();
  _groups(count, l27ChunkSize(false, true, saved)).forEach((ids, g) => {
    for (const [id, row] of economyRows(texts[`l27-prose-${g}`] || '', ids)) out.set(id, row.description || '');
  });
  return out;
};
const allInOrder = (m: Map<number, string>, count: number) => {
  assertEquals([...m.keys()].sort((a, b) => a - b), Array.from({ length: count }, (_, i) => i));
  for (let id = 0; id < count; id++) assertEquals(m.get(id)?.startsWith(`Item ${id} text.`), true);
};
Deno.test('group size: new live and new batch work both use 6 (Lite stays 5)', () => {
  assertEquals(l27ChunkSize(false), 6);
  assertEquals(l27ChunkSize(false, false, 10), 6);
  assertEquals(l27ChunkSize(true), _LITE_CHUNK);
});
Deno.test('group size: 30 products make five groups of six, each index exactly once and in order', () => {
  const g = _groups(30, l27ChunkSize(false));
  assertEquals(g.map((x) => x.length), [6, 6, 6, 6, 6]);
  assertEquals(g.flat(), Array.from({ length: 30 }, (_, i) => i));
});
Deno.test('group size: non-divisible counts end in one partial group and lose nothing', () => {
  assertEquals(_groups(23, l27ChunkSize(false)).map((x) => x.length), [6, 6, 6, 5]);
  assertEquals(_groups(7, l27ChunkSize(false)).map((x) => x.length), [6, 1]);
  assertEquals(_groups(5, l27ChunkSize(false)).map((x) => x.length), [5]);
  for (const n of [1, 5, 6, 7, 11, 12, 13, 23, 29, 30]) assertEquals(_groups(n, l27ChunkSize(false)).flat(), Array.from({ length: n }, (_, i) => i));
});
Deno.test('group size: new batch labels are deterministic and unique', () => {
  const labels = () => _groups(30, l27ChunkSize(false)).flatMap((_, g) => [`l27-prose-${g}`, `l27-structured-${g}`]);
  assertEquals(labels(), labels());
  assertEquals(new Set(labels()).size, 10);
});
Deno.test('group size: a batch prepared before the change (no saved size) still assembles with groups of 10', () => {
  assertEquals(l27ChunkSize(false, true, undefined), LEGACY_ECONOMY_CHUNK);
  assertEquals(LEGACY_ECONOMY_CHUNK, 10);
  for (const n of [30, 24, 13, 8]) allInOrder(assemble(n, batchTexts(n, 10)), n);
  // Lite batches were always 5 and stay 5.
  assertEquals(l27ChunkSize(true, true, undefined), 5);
});
Deno.test('group size: regrouping an old batch by the new size would lose paid items, which is why assembly never does', () => {
  const texts = batchTexts(30, 10);
  const wrong = new Map<number, string>();
  _groups(30, 6).forEach((ids, g) => { for (const [id, row] of economyRows(texts[`l27-prose-${g}`] || '', ids)) wrong.set(id, row.description || ''); });
  assertEquals(wrong.size < 30, true);
});
Deno.test('group size: a newly prepared batch (saved size 6) assembles with groups of 6', () => {
  for (const n of [30, 23, 7]) allInOrder(assemble(n, batchTexts(n, 6), 6), n);
  // The saved size wins even if the current size changes again later.
  allInOrder(assemble(30, batchTexts(30, 10), 10), 30);
});
Deno.test('group size: an unreadable saved size fails loudly instead of being guessed', () => {
  for (const bad of [0, -1, 2.5, 'six', {}]) {
    let threw = false;
    try { l27ChunkSize(false, true, bad); } catch { threw = true; }
    assertEquals(threw, true);
  }
});
Deno.test('group size: repair labels stay bound to the absolute product index', () => {
  assertEquals(l27RepairLabel(0, 17, 'd'), 'l27-repair-0-17-d');
  assertEquals(l27RepairLabel(0, 29, 's'), 'l27-repair-0-29-s');
});
import { l27RepairLabel } from './listicle-economy.ts';
