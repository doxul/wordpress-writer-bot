import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { byTopicIndex, orderedPublishDate } from './publish-order.ts';

const start = '2026-12-05T10:00:00Z';
const now = Date.parse('2026-12-05T12:00:00Z');

Deno.test('lower keyword numbers get earlier WordPress dates', () => {
  assertEquals(orderedPublishDate(start, 0, now), '2026-12-05T10:00:00');
  assertEquals(orderedPublishDate(start, 1, now), '2026-12-05T10:00:01');
  assertEquals(orderedPublishDate(start, 101, now), '2026-12-05T10:01:41');
});

Deno.test('a repaired post finished later keeps its numbered place', () => {
  const repairedLate = orderedPublishDate(start, 4, now)!;
  const publishedEarly = orderedPublishDate(start, 5, now)!;
  assertEquals(repairedLate < publishedEarly, true);
});

Deno.test('dates never land in the future', () => {
  assertEquals(orderedPublishDate('2026-12-05T11:59:59Z', 500, now), '2026-12-05T11:59:59');
  assertEquals(orderedPublishDate(null, 3, now), null);
});

Deno.test('rows are handled lowest number first', () => {
  const rows = byTopicIndex([{ id: 'c', topic_index: 7 }, { id: 'a', topic_index: 2 }, { id: 'b', topic_index: 2 }]);
  assertEquals(rows.map((r) => r.id), ['a', 'b', 'c']);
});
