import { moreHeading } from './listicle-top3.ts';
const eq = (a: string, b: string) => { if (a !== b) throw new Error(`${a} !== ${b}`); };
Deno.test('strips Top 10 Best', () => eq(moreHeading('Top 10 Best Gift Ideas For 80-Year-Old Woman in 2026', 10), '10 More Gift Ideas For 80-Year-Old Woman in 2026'));
Deno.test('strips Best and year', () => eq(moreHeading('Best Gifts For Dad 2026', 10), '10 More Gifts For Dad in 2026'));
Deno.test('plain topic', () => eq(moreHeading('Gift Ideas For 80-Year-Old Woman', 10), '10 More Gift Ideas For 80-Year-Old Woman in 2026'));
Deno.test('idempotent', () => eq(moreHeading('10 More Gifts For Mom in 2026', 10), '10 More Gifts For Mom in 2026'));
