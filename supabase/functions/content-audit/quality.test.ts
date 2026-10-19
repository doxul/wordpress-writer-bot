import { describe, expect, test } from 'bun:test';
import { inspectQuality } from './quality';
import { isActivePost } from '../_shared/active-audit';

describe('active scan scope', () => {
  test('published included', () => expect(isActivePost('publish')).toBe(true));
  test('scheduled included', () => expect(isActivePost('future')).toBe(true));
  test('private excluded', () => expect(isActivePost('private')).toBe(false));
  test('draft excluded', () => expect(isActivePost('draft')).toBe(false));
});
const wrongBody = '<p>Brad Pitt is an American actor who has worked in many major films throughout his long career. Brad Pitt earned money from acting and producing films. Brad Pitt has many acting credits.</p>';
test('Tom Cruise title with Brad Pitt body is flagged', () => expect(inspectQuality('Tom Cruise Net Worth', 'tom-cruise-net-worth', wrongBody).some((f) => f.verdict === 'subject_mismatch')).toBe(true));
test('co-stars do not cause identity mismatch', () => expect(inspectQuality('Tom Cruise Net Worth', 'tom-cruise-net-worth', wrongBody.replace('Brad Pitt is', 'Tom Cruise is')).some((f) => f.verdict === 'subject_mismatch')).toBe(false));
test('empty body flagged', () => expect(inspectQuality('Tom Cruise Net Worth', 'tom-cruise-net-worth', '<style>x</style><div></div>').some((f) => f.verdict === 'empty_body')).toBe(true));
test('unfinished title flagged', () => expect(inspectQuality('How Much Is', 'how-much-is', wrongBody).some((f) => f.verdict === 'incomplete_title')).toBe(true));
test('unrelated recipe flagged', () => expect(inspectQuality('Chicken Soup Recipe', 'chicken-soup-recipe', '<p>Ingredients and cooking instructions.</p>').some((f) => f.verdict === 'off_topic')).toBe(true));
test('company is not judged as a person', () => expect(inspectQuality('Rockstar Games Net Worth', 'rockstar-games-net-worth', wrongBody).some((f) => f.verdict === 'subject_mismatch')).toBe(false));