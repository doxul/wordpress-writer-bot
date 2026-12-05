/// <reference types="bun" />
import { expect, test } from 'bun:test';
import { applyTopicDisplayOrder } from './topicOrder';

function fakeBuilder() {
  const calls: Array<{ column: string; ascending?: boolean; nullsFirst?: boolean }> = [];
  const builder = {
    order(column: string, options?: { ascending?: boolean; nullsFirst?: boolean }) {
      calls.push({ column, ascending: options?.ascending, nullsFirst: options?.nullsFirst });
      return builder;
    },
  };
  return { builder, calls };
}

test('topic list is ordered by keyword number, lowest first', () => {
  const { builder, calls } = fakeBuilder();
  applyTopicDisplayOrder(builder);
  expect(calls[0]?.column).toBe('sort_order');
  expect(calls[0]?.ascending).toBe(true);
});

test('topics without a number come after numbered ones', () => {
  const { builder, calls } = fakeBuilder();
  applyTopicDisplayOrder(builder);
  expect(calls[0]?.nullsFirst).toBe(false);
});

test('same-numbered topics keep their upload order', () => {
  const { builder, calls } = fakeBuilder();
  applyTopicDisplayOrder(builder);
  expect(calls[1]?.column).toBe('created_at');
  expect(calls[1]?.ascending).toBe(true);
});
