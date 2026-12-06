import { test, expect } from 'bun:test';
import { wordpressAppearanceUrl } from './creatorAppearance';

test('an appearance links to its QTPie WordPress post, not its Amazon product', () => {
  expect(wordpressAppearanceUrl('https://www.qtpiegifts.com', 6593)).toBe('https://www.qtpiegifts.com/?p=6593');
});
test('an appearance on Cody’s uses Cody’s website', () => {
  expect(wordpressAppearanceUrl('https://www.codysgifts.com/', 123)).toBe('https://www.codysgifts.com/?p=123');
});
test('unpublished app drafts have no WordPress submission link', () => {
  expect(wordpressAppearanceUrl('https://www.qtpiegifts.com', null)).toBeNull();
});
test('stable WordPress links preserve subdirectory installations', () => {
  expect(wordpressAppearanceUrl('example.com/blog', 123)).toBe('https://example.com/blog/?p=123');
});