/// <reference types="bun" />
import { expect, test } from 'bun:test';
import { findTopicDuplicate, topicDuplicateVariants } from './topicDuplicates';

test('gift recipients are never discarded as biography filler', () => {
  const existing = new Set(topicDuplicateVariants('gifts for boyfriend', 'gifts'));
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