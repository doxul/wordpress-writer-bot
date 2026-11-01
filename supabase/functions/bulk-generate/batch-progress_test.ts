import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { firstUnhandledTopicIndex, shouldSettleBatchTopic } from './batch-progress.ts';

Deno.test('An unrelated drained batch cannot advance past unhandled topics', () => {
  const topics = Array.from({ length: 9390 }, (_, i) => ({ name: `topic-${i}` }));
  const completed = topics.slice(0, 4000).map((t) => ({ topic: t.name }));
  assertEquals(firstUnhandledTopicIndex(topics, completed, []), 4000);
});

Deno.test('Recovery revisits earlier missing topics rather than using published count', () => {
  assertEquals(firstUnhandledTopicIndex([{ name: 'a' }, { name: 'b' }, { name: 'c' }], [{ topic: 'a' }, { topic: 'c' }], []), 1);
});

Deno.test('Skipped duplicates settle paid batch rows without generating again', () => {
  assertEquals(shouldSettleBatchTopic('returned', true), true);
  assertEquals(shouldSettleBatchTopic('needs_repair', true), true);
  assertEquals(shouldSettleBatchTopic('returned', false), false);
  assertEquals(shouldSettleBatchTopic('assembled', true), false);
});

Deno.test('Completion requires every topic to have an outcome, including skips and terminal failures', () => {
  assertEquals(firstUnhandledTopicIndex([{ name: 'published' }, { name: 'skipped' }, { name: 'failed' }], [{ topic: 'published' }, { topic: 'skipped' }], [{ topic: 'failed' }]), 3);
});