import { test, expect } from 'bun:test';
import { acceptName, fallbackName } from './product-name';
const amazon = "OLEVS Watches for Men Luxury Green Big Face Stainless Steel Analog Quartz Waterproof Gift";
test('long Amazon names fall back to a short readable name', () => { const n = fallbackName(amazon); expect(n.split(' ').length).toBeLessThanOrEqual(6); expect(n).toBe('OLEVS Watches'); });
test('rewritten names must name the item and avoid gift wording', () => {
  expect(acceptName('OLEVS Green Big Face Watch', amazon)).toBe('OLEVS Green Big Face Watch');
  expect(acceptName('Perfect Gift For Him Today', amazon)).toBeNull();
  expect(acceptName('Watch', amazon)).toBeNull();
});
