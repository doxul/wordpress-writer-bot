import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { returnedWindowFirst, shouldRunRecovery } from './worker-priority.ts';

Deno.test('Returned paid output takes priority over a newer running batch', () => {
  assertEquals(returnedWindowFirst([{ id: 'new', status: 'running' }, { id: 'paid', status: 'returned' }])?.id, 'paid');
});

Deno.test('No returned window leaves the existing new-topic scan path available', () => {
  assertEquals(returnedWindowFirst([{ status: 'assembled' }, { status: 'submitted' }]), undefined);
});

Deno.test('Imported awaiting-assembly results drain before new duplicate scans', () => {
  assertEquals(returnedWindowFirst([{ id: 'new', status: 'submitted' }, { id: 'saved', status: 'awaiting_assembly' }])?.id, 'saved');
});

Deno.test('A self-continuation never launches competing watchdog continuations', () => {
  assertEquals(shouldRunRecovery('job-id'), false);
  assertEquals(shouldRunRecovery(undefined), true);
});