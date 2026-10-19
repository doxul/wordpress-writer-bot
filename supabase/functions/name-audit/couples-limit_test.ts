import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { shrinkCoupleLimit, isStatementTimeout, COUPLE_LIMIT_START } from './couples-limit.ts';

Deno.test('couples chunk starts at 500 and halves down to 100', () => {
  assertEquals(COUPLE_LIMIT_START, 500);
  assertEquals(shrinkCoupleLimit(500), 250);
  assertEquals(shrinkCoupleLimit(250), 125);
  assertEquals(shrinkCoupleLimit(125), 100);
  assertEquals(shrinkCoupleLimit(100), null);
});

Deno.test('detects database statement timeouts only', () => {
  assertEquals(isStatementTimeout('canceling statement due to statement timeout'), true);
  assertEquals(isStatementTimeout('permission denied'), false);
});
