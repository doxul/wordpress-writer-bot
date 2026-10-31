import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { classifyBatchFailure, shouldCarry, orderNextBatch } from './batch-carry.ts';

Deno.test('timeouts and capacity errors are temporary', () => {
  assertEquals(classifyBatchFailure('Request timed out'), 'transient');
  assertEquals(classifyBatchFailure('Model is at capacity, try later'), 'transient');
  assertEquals(classifyBatchFailure('upstream error', 503), 'transient');
  assertEquals(classifyBatchFailure('Repair batch expired: no output'), 'transient');
});

Deno.test('malformed JSON is a content problem, not carried', () => {
  assertEquals(classifyBatchFailure('Unexpected end of JSON input'), 'content');
  assertEquals(shouldCarry('content', 0), false);
});

Deno.test('unknown errors fail visibly', () => {
  assertEquals(classifyBatchFailure('invalid model name'), 'fatal');
});

Deno.test('a topic is carried at most 2 times', () => {
  assertEquals(shouldCarry('transient', 0), true);
  assertEquals(shouldCarry('transient', 1), true);
  assertEquals(shouldCarry('transient', 2), false);
});

Deno.test('carried topics go before new topics in the next batch', () => {
  const r = orderNextBatch([{ name: 'c1' }], [{ name: 'n1' }, { name: 'c1' }, { name: 'done' }], new Set(['done']), 10);
  assertEquals(r.map((t) => t.name), ['c1', 'n1']);
});
