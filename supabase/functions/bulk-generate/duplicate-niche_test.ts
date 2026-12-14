import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { nicheDuplicateVariants } from './duplicate-niche.ts';

const slug = (name: string) => name.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-');
const bio = () => ['gifts-for-girlfriend', 'gifts-for-christmas'];

Deno.test('gift birthday keyword cannot match the generic girlfriend post', () => {
  assertEquals(nicheDuplicateVariants('gifts for girlfriends birthday', 'Gifts', slug, bio), ['gifts-for-girlfriends-birthday', 'gift-for-girlfriends-birthday']);
});
Deno.test('gift Christmas keyword retains its recipient', () => {
  assertEquals(nicheDuplicateVariants('gifts for girlfriend christmas', 'Gifts', slug, bio), ['gifts-for-girlfriend-christmas', 'gift-for-girlfriend-christmas']);
});
Deno.test('unknown niches match only the gift/gifts spelling', () => {
  assertEquals(nicheDuplicateVariants('gifts for a girlfriend\'s birthday', null, slug, bio), ['gifts-for-a-girlfriends-birthday', 'gift-for-a-girlfriends-birthday']);
});
Deno.test('biography sites keep existing typo duplicate protection', () => {
  assertEquals(nicheDuplicateVariants('Charli Kirk Birthday', 'Celebrity Net Worth', slug, () => ['charlie-kirk-net-worth']), ['charlie-kirk-net-worth']);
});