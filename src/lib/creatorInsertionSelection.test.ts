import { test, expect } from 'bun:test';
import { insertionAction, insertionSelection, loadInsertionStatuses } from './creatorInsertionSelection';

test('select all includes all 84 saved rows, not just the visible 25', () => {
  const rows = Array.from({ length: 84 }, (_, i) => ({ id: String(i), status: i < 38 ? 'applied' : i < 81 ? 'ready' : 'failed' }));
  const selected = insertionSelection(rows);
  expect(selected.applied.length).toBe(38);
  expect(selected.pending.length).toBe(46);
  expect(selected.pending).toContain('83');
});

test('all-row inventory reads beyond the 1000-row limit', async () => {
  const ranges: number[][] = [];
  const rows = await loadInsertionStatuses(async (from, to) => {
    ranges.push([from, to]);
    return Array.from({ length: from === 0 ? 1000 : 1 }, (_, i) => ({ id: String(from + i), status: 'ready' }));
  });
  expect(ranges).toEqual([[0, 999], [1000, 1999]]);
  expect(rows.length).toBe(1001);
  expect(rows[1000].id).toBe('1000');
});

test('failed inventory reads cannot produce a partial select-all', async () => {
  await expect(loadInsertionStatuses(async from => {
    if (from) throw new Error('Read failed');
    return Array.from({ length: 1000 }, (_, i) => ({ id: String(i), status: 'ready' }));
  })).rejects.toThrow('Read failed');
});

test('applied rows use reposition even outside the current page', () => {
  expect(insertionAction('applied')).toBe('reposition');
  expect(insertionAction('ready')).toBe('apply');
  expect(insertionAction('failed')).toBe('apply');
});