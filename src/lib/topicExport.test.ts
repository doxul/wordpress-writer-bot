/// <reference types="bun" />
import { describe, expect, test } from 'bun:test';
import { createTopicsCsv, topicExportValues } from './topicExport';

describe('topic downloads', () => {
  test('includes the topic even when its additional keywords are empty', () => {
    expect(topicExportValues({ name: 'Chicken soup recipe', keywords: [], website: 'Recipes' }))
      .toEqual(['Chicken soup recipe', '', 'Recipes']);
  });
  test('preserves keywords, Unicode, commas, quotes and newlines', () => {
    const csv = createTopicsCsv([{ name: 'Chloé, "chef"\nSoup', keywords: ['chicken', 'soup'], website: 'Recipes' }]);
    expect(csv).toBe('\uFEFF"Topic","Keywords","Website"\r\n"Chloé, ""chef""\nSoup","chicken; soup","Recipes"');
  });
  test('neutralizes spreadsheet formulas', () => {
    expect(createTopicsCsv([{ name: '=1+1', keywords: ['@SUM(A1)'], website: '+site' }]))
      .toContain('"\'=1+1","\'@SUM(A1)","\'+site"');
  });
});