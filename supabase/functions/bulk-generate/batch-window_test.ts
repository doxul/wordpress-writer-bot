import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { decideBatchWindow, DEEPINFRA_MAX_PER_BATCH, shouldPauseForWaste } from './batch-window.ts';

Deno.test('new DeepInfra windows contain 200 topics', () => {
  assertEquals(DEEPINFRA_MAX_PER_BATCH, 200);
});

const batch = new Set(Array.from({ length: 1000 }, (_, i) => `t${i}`));

Deno.test('DeepInfra window running past the batch end reuses the batch', () => {
  const win = Array.from({ length: 200 }, (_, i) => `t${900 + i}`); // t900..t1099
  const d = decideBatchWindow(true, win, batch);
  assertEquals(d.action, 'reuse');
  if (d.action === 'reuse') { assertEquals(d.overlap.length, 100); assertEquals(d.leftover.length, 100); }
});

Deno.test('DeepInfra window fully inside the batch reuses it with no leftover', () => {
  const d = decideBatchWindow(true, ['t5', 't6'], batch);
  assertEquals(d, { action: 'reuse', overlap: ['t5', 't6'], leftover: [] });
});

Deno.test('DeepInfra window with no overlap supersedes', () => {
  assertEquals(decideBatchWindow(true, ['x1'], batch).action, 'supersede');
});

Deno.test('Mistral needs an exact window match', () => {
  assertEquals(decideBatchWindow(false, ['t1'], batch).action, 'supersede');
  assertEquals(decideBatchWindow(false, ['a', 'b'], new Set(['a', 'b'])).action, 'reuse');
});

Deno.test('Pause after more than one wasted paid batch', () => {
  assertEquals(shouldPauseForWaste(1), false);
  assertEquals(shouldPauseForWaste(2), true);
});

import { canCloseOpenWindow as _cc } from './batch-window.ts';
Deno.test('open window with unpublished paid results is not closable', () => {
  if (_cc(['assembled', 'returned'])) throw new Error('returned must block');
  if (_cc(['submitted'])) throw new Error('submitted must block');
  if (!_cc(['assembled', 'retry_next_batch', 'carried'])) throw new Error('fully handled closable');
});
