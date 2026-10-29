/// <reference types="bun" />
import { expect, test } from 'bun:test';
import { loadBulkTopicPages } from './bulkTopics';

test('loads all 4778 website topics beyond the global preview limit', async () => {
  const rows = Array.from({ length: 4778 }, (_, id) => ({ id }));
  const ranges: number[][] = [];
  const loaded = await loadBulkTopicPages(async (from, to) => {
    ranges.push([from, to]);
    return rows.slice(from, to + 1);
  });
  expect(loaded).toEqual(rows);
  expect(ranges).toEqual([[0, 999], [1000, 1999], [2000, 2999], [3000, 3999], [4000, 4999]]);
});

test('does not present a partial list when a later page fails', async () => {
  await expect(loadBulkTopicPages(async (from) => {
    if (from > 0) throw new Error('Topic request failed');
    return Array.from({ length: 1000 }, (_, id) => id);
  })).rejects.toThrow('Topic request failed');
});

test('supports a website with no topics', async () => {
  expect(await loadBulkTopicPages(async () => [])).toEqual([]);
});