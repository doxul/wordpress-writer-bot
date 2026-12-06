import { assertEquals } from 'jsr:@std/assert@1';
import { parseTagReply, ruleTags } from './creator-tags.ts';
Deno.test('parses Llama JSON and normalizes', () => {
  const t = parseTagReply('Sure: {"gender":["Male"],"age":["adults"],"recipients":["dad","robot"],"product_type":["watch"],"themes":["luxury","fashion"]}');
  assertEquals(t, { audience_tags: ['men', 'adult', 'dad'], keywords: ['watch', 'luxury', 'fashion'] });
});
Deno.test('unreadable reply returns null', () => { assertEquals(parseTagReply('no idea'), null); assertEquals(parseTagReply('{"gender":["alien"]}'), null); });
Deno.test('rules fallback reads OLEVS title', () => {
  const t = ruleTags('OLEVS Watch Men Black Watches for Men Luxury Stainless Steel');
  assertEquals(t.audience_tags, ['men', 'adult']); assertEquals(t.keywords.includes('watch'), true); assertEquals(t.keywords.includes('luxury'), true);
});
Deno.test('rules fallback women and kids', () => {
  assertEquals(ruleTags("Women's Leather Wallet").audience_tags, ['women', 'adult']);
  assertEquals(ruleTags('Kids Puzzle Toy').audience_tags, ['kid']);
});
