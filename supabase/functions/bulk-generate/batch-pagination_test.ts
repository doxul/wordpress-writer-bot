import { assertEquals, assertRejects } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { loadAllBatchRows } from './batch-pagination.ts';
import { decideBatchWindow } from './batch-window.ts';

Deno.test('All 2000 batch topics load and later topics reuse paid results', async () => {
  const source = Array.from({ length: 2000 }, (_, i) => ({ id: i, topic_name: `t${i}` }));
  const ranges: number[][] = [];
  const rows = await loadAllBatchRows(async (from, to) => {
    ranges.push([from, to]);
    return { data: source.slice(from, to + 1), error: null };
  });
  assertEquals(rows.length, 2000);
  assertEquals(rows.map(r => r.id), source.map(r => r.id));
  assertEquals(ranges, [[0, 499], [500, 999], [1000, 1499], [1500, 1999], [2000, 2499]]);
  assertEquals(decideBatchWindow(true, ['t1500', 't1999'], new Set(rows.map(r => r.topic_name))),
    { action: 'reuse', overlap: ['t1500', 't1999'], leftover: [] });
});

Deno.test('A failed later page throws instead of discarding paid results', async () => {
  await assertRejects(() => loadAllBatchRows(async (from) => from === 0
    ? { data: Array.from({ length: 500 }, (_, i) => i), error: null }
    : { data: null, error: { message: 'temporary database failure' } }), Error, 'temporary database failure');
});