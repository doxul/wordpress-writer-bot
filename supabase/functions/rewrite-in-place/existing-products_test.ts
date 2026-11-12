import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { extractExistingProducts } from './existing-products.ts';

const block = (asin: string, n: number, name: string) => `<h3><a href="https://www.amazon.com/dp/${asin}?tag=x&#038;th=1">${n}. ${name}</a></h3>
<a href="https://www.amazon.com/dp/${asin}"><img src="https://m.media-amazon.com/images/I/${asin}.jpg" alt="${name}" /></a>
<p>This is a long description of the ${name} that explains why it works.</p>
<a href="https://www.amazon.com/dp/${asin}?tag=x">Check Price on Amazon</a>`;

Deno.test('extracts products in page order with names and images, once per ASIN', () => {
  const html = block('B08SW6S11X', 1, 'DriveSafe Keychain') + block('B000000002', 2, 'Leather Wallet') + block('B08SW6S11X', 3, 'DriveSafe Keychain');
  const r = extractExistingProducts(html);
  assertEquals(r.map((p) => p.asin), ['B08SW6S11X', 'B000000002']);
  assertEquals(r[0].title, 'DriveSafe Keychain');
  assertEquals(r[1].imageUrl, 'https://m.media-amazon.com/images/I/B000000002.jpg');
  assertEquals(r[1].features.length, 1);
});

Deno.test('skips a product without an image', () => {
  assertEquals(extractExistingProducts('<a href="https://www.amazon.com/dp/B000000003">Mug</a>').length, 0);
});
