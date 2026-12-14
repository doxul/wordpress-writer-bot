/// <reference types="bun" />
import { expect, test } from 'bun:test';
import { findTopicDuplicate, topicDuplicateVariants } from './topicDuplicates';
import { preferredTopic, renameTarget } from '../../supabase/functions/_shared/plural-topics';

test('plumber/plumbers match in either direction and prefer an existing singular URL', () => {
  expect(findTopicDuplicate('gifts for plumbers', new Set(['gifts-for-plumber']), 'gifts')).toBe('gifts-for-plumber');
  expect(findTopicDuplicate('gifts for plumber', new Set(['gifts-for-plumbers']), 'gifts')).toBe('gifts-for-plumbers');
  expect(findTopicDuplicate('gifts for plumbers', new Set(['gifts-for-plumber', 'gifts-for-plumbers']), 'gifts')).toBe('gifts-for-plumber');
});
test('regular-s professions and family recipients use the singular keyword', () => {
  for (const word of ['plumber', 'dad', 'mom', 'mother', 'engineer']) {
    expect(preferredTopic(`gifts for ${word}s`)).toBe(`gifts for ${word}`);
    expect(preferredTopic(`gifts for ${word}`)).toBe(`gifts for ${word}`);
  }
});
test('an existing singular URL is kept; only an existing plural URL is renamed to singular', () => {
  expect(renameTarget('gifts-for-plumber', 'gifts for plumbers')).toBeNull();
  expect(renameTarget('gifts-for-plumbers', 'gifts for plumber')).toBe('gifts-for-plumber');
  expect(renameTarget('gifts-for-plumbers', 'gifts for plumbers')).toBe('gifts-for-plumber');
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