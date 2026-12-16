/// <reference types="bun" />
import { describe, expect, it } from 'bun:test';
import { bulkJobStyle } from './bulkJobStyle';

describe('bulkJobStyle', () => {
  it('saves the recipe template colour and font on the job at start', () => {
    expect(bulkJobStyle({ themeColor: '#C87A47', fontFamily: 'Outfit' }, '', '', false))
      .toEqual({ style_color: '#C87A47', style_font: 'Outfit' });
  });

  it('keeps each job on its own colour when the template is changed between starts', () => {
    const first = bulkJobStyle({ themeColor: '#C87A47' }, '', '', false);
    const second = bulkJobStyle({ themeColor: '#568267' }, '', '', false);
    expect(first.style_color).toBe('#C87A47');
    expect(second.style_color).toBe('#568267');
  });

  it('uses the colour and font picked on the form where the template offers that choice', () => {
    expect(bulkJobStyle({ themeColor: '#C87A47', fontFamily: 'Outfit' }, '#F2545B', 'Poppins', true))
      .toEqual({ style_color: '#F2545B', style_font: 'Poppins' });
  });

  it('ignores a form colour for templates without that choice, and an unfinished colour code', () => {
    expect(bulkJobStyle({ themeColor: '#568267' }, '#F2545B', 'Poppins', false).style_color).toBe('#568267');
    expect(bulkJobStyle({ themeColor: '#568267' }, '#F25', '', true).style_color).toBe('#568267');
  });

  it('saves nothing when the template has no colour or font', () => {
    expect(bulkJobStyle(undefined, '', '', false)).toEqual({ style_color: null, style_font: null });
  });
});
