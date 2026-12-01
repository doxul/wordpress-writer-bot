import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { isGoneFromWp } from './wp-gone.ts';
Deno.test('deleted post is gone', () => assertEquals(isGoneFromWp(404, { code: 'rest_post_invalid_id' }), true));
Deno.test('trashed post is gone', () => assertEquals(isGoneFromWp(200, { id: 1, status: 'trash' }), true));
Deno.test('private post still counts as duplicate', () => assertEquals(isGoneFromWp(200, { id: 1, status: 'private' }), false));
Deno.test('blocked check keeps the duplicate', () => { assertEquals(isGoneFromWp(403, null), false); assertEquals(isGoneFromWp(500, null), false); });
