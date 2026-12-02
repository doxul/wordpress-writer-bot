/// <reference types="bun" />
import { describe, it, expect } from 'bun:test';
import { reviewRowsCsv, finalVerdict, type TopicReviewRow } from './topicQuality';

const row = (o: Partial<TopicReviewRow>): TopicReviewRow => ({ original: 'a', cleaned: 'a', verdict: 'keep', reason: '', include: true, ...o });

describe('topic review csv', () => {
  it('unticked rows count as rejected, re-included rejects as kept', () => {
    expect(finalVerdict(row({ include: false }))).toBe('removed');
    expect(finalVerdict(row({ verdict: 'removed', include: true }))).toBe('keep');
  });
  it('splits into kept, fixed and rejected sections', () => {
    const csv = reviewRowsCsv([
      row({ original: 'gifts for men' }),
      row({ original: 'man gifts for men', cleaned: 'gifts for men', verdict: 'fixed' }),
      row({ original: 'how to wrap', verdict: 'removed', include: false, reason: 'question / how-to' }),
    ]);
    const kept = csv.indexOf('KEPT (1)'), fixed = csv.indexOf('FIXED (1)'), rej = csv.indexOf('REJECTED (1)');
    expect(kept).toBeGreaterThan(-1);
    expect(fixed).toBeGreaterThan(kept);
    expect(rej).toBeGreaterThan(fixed);
    expect(csv.slice(rej)).toContain('how to wrap');
    expect(csv.slice(fixed, rej)).toContain('man gifts for men');
  });
});
