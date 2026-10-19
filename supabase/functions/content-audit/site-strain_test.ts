import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { isSiteStrained } from './site-strain.ts';

Deno.test('backs off on 429, 503 or replies slower than 5 seconds', () => {
  assertEquals(isSiteStrained(429, 200), true);
  assertEquals(isSiteStrained(503, 200), true);
  assertEquals(isSiteStrained(200, 5001), true);
  assertEquals(isSiteStrained(200, 1200), false);
  assertEquals(isSiteStrained(404, 300), false);
});
