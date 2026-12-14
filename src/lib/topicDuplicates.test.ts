/// <reference types="bun" />
import { expect, test } from 'bun:test';
import { findTopicDuplicate, topicDuplicateVariants } from './topicDuplicates';
import { preferredTopic, renameTarget } from '../../supabase/functions/_shared/plural-topics';

test('the four doctor forms are one keyword and only "gifts for doctors" is kept', () => {
  const forms = ['gifts for doctors', 'gift for doctors', 'gifts for doctor', 'gift for doctor'];
  for (const k of forms) {
    expect(preferredTopic(k)).toBe('gifts for doctors');
    for (const other of forms) expect(findTopicDuplicate(k, new Set([other.replace(/ /g, '-')]), 'gifts')).toBe(other.replace(/ /g, '-'));
  }
  expect(findTopicDuplicate('gift for doctor', new Set(['gifts-for-doctor', 'gifts-for-doctors']), 'gifts')).toBe('gifts-for-doctors');
});
test('regular-s professions and family recipients use the plural keyword', () => {
  for (const word of ['plumber', 'dad', 'mom', 'mother', 'engineer']) {
    expect(preferredTopic(`gifts for ${word}s`)).toBe(`gifts for ${word}s`);
    expect(preferredTopic(`gifts for ${word}`)).toBe(`gifts for ${word}s`);
  }
});
test('every non-plural URL is renamed to "gifts-for-doctors"; the plural URL is kept', () => {
  for (const slug of ['gift-for-doctors', 'gifts-for-doctor', 'gift-for-doctor']) expect(renameTarget(slug, 'gifts for doctors')).toBe('gifts-for-doctors');
  expect(renameTarget('gifts-for-doctors', 'gift for doctor')).toBeNull();
});
test('"gift" becomes "gifts" except in fixed phrases', () => {
  expect(preferredTopic('birthday gift for mom')).toBe('birthday gifts for moms');
  expect(preferredTopic('gift for 1 year old boy')).toBe('gifts for 1 year old boy');
  for (const k of ['gift ideas for kids', 'gift basket for kids', 'gift card for kids', 'gift set for kids', 'gift box for kids']) expect(preferredTopic(k)).toBe(k);
});
test('personal names, quantities, ages, occasions and direction stay protected', () => {
  for (const keyword of ['gifts for James', 'gifts for Chris', 'gifts for boss', 'gifts for kids', 'gifts for a dad', 'gifts for 2 dads', 'gifts for 1 year old boy', 'gifts from mom', 'gifts for dad birthday']) expect(preferredTopic(keyword)).toBe(keyword);
  expect(findTopicDuplicate('gifts for engineer', new Set(['gifts-for-engineers-birthday']), 'gifts')).toBeNull();
});

test('gift recipients are never discarded as biography filler', () => {
  const existing = new Set(['gifts-for-boyfriend']);
  expect(findTopicDuplicate('gifts for girlfriend', existing, 'gifts')).toBeNull();
  expect(findTopicDuplicate('gifts for husband', existing, 'gifts')).toBeNull();
  expect(findTopicDuplicate('gifts for boyfriend', existing, 'gifts')).toBe('gifts-for-boyfriend');
});

test('gift occasions, ages and relationship direction remain distinct', () => {
  for (const [a, b] of [
    ['gifts for dad birthday', 'gifts for dad christmas'],
    ['gifts for 13 year old boy', 'gifts for 14 year old boy'],
    ['gifts from daughter', 'gifts for daughter'],
  ]) expect(findTopicDuplicate(b, new Set(topicDuplicateVariants(a, 'gifts')), 'gifts')).toBeNull();
});

test('same actual WordPress URL still counts as duplicate', () => {
  expect(findTopicDuplicate('Gifts for Dad!', new Set(['gifts-for-dad']), 'gifts')).toBe('gifts-for-dad');
});

test('existing biography variants remain unchanged', () => {
  expect(findTopicDuplicate('Tom Cruise biography', new Set(['tom-cruise-net-worth']), 'celebrity net worth')).toBe('tom-cruise-net-worth');
});