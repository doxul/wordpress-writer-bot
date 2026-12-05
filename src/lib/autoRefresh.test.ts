/// <reference types="bun" />
import { expect, test } from 'bun:test';
import { reconcileRefresh, startAutoRefresh, AUTO_REFRESH_MS } from './autoRefresh';

test('removes published topics, adds uploaded topics and retains refreshed loaded pages', () => {
  const old = [{ id: 'published' }, { id: 'loaded-page-3' }];
  expect(reconcileRefresh(old, old, [{ id: 'new-upload' }, old[1]]).map(r => r.id))
    .toEqual(['new-upload', 'loaded-page-3']);
});
test('empty successful refresh clears stale rows', () => {
  const old = [{ id: 'last-topic' }];
  expect(reconcileRefresh(old, old, [])).toEqual([]);
});
test('preserves local additions, edits and deletions during a refresh', () => {
  const baseline = [{ id: 'deleted' }, { id: 'edited', name: 'old' }];
  const edited = { id: 'edited', name: 'new' };
  const added = { id: 'added' };
  expect(reconcileRefresh([edited, added], baseline, baseline)).toEqual([edited, added]);
});
test('refreshes on return and reconnection, pauses hidden tabs and cleans up', async () => {
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const win = new EventTarget();
  let calls = 0;
  const stop = startAutoRefresh(async () => { calls++; }, doc as Document, win as Window);
  await Promise.resolve();
  expect(calls).toBe(1);
  doc.visibilityState = 'hidden';
  win.dispatchEvent(new Event('focus'));
  expect(calls).toBe(1);
  doc.visibilityState = 'visible';
  doc.dispatchEvent(new Event('visibilitychange'));
  await Promise.resolve();
  win.dispatchEvent(new Event('online'));
  await Promise.resolve();
  expect(calls).toBe(3);
  stop();
  win.dispatchEvent(new Event('focus'));
  expect(calls).toBe(3);
  expect(AUTO_REFRESH_MS).toBe(30000);
});
test('never overlaps refresh requests', async () => {
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const win = new EventTarget();
  let calls = 0;
  let release: (() => void) | undefined;
  const stop = startAutoRefresh(() => { calls++; return new Promise<void>(resolve => { release = resolve; }); }, doc as Document, win as Window);
  win.dispatchEvent(new Event('focus'));
  win.dispatchEvent(new Event('online'));
  expect(calls).toBe(1);
  release?.();
  await Promise.resolve();
  win.dispatchEvent(new Event('focus'));
  expect(calls).toBe(2);
  stop();
  release?.();
});