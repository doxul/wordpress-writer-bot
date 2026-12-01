/// <reference types="bun" />
import { describe, expect, test } from 'bun:test';
import { resolveBulkModel, DEEPINFRA_RECIPE_HYBRID_MODEL } from './bulkModelSelection';

describe('automatic DeepInfra recipe hybrid', () => {
  test('keeps Llama prose for Recipe templates with Mistral as the new default', () => {
    expect(resolveBulkModel('deepinfra', 'recipe', 'deepseek-ai/DeepSeek-V4-Flash'))
      .toBe('meta-llama/Meta-Llama-3.1-8B-Instruct');
  });

  test('keeps chosen DeepSeek V4 Flash and Llama 70B on recipe and standard templates', () => {
    for (const t of ['recipe', 'article']) {
      expect(resolveBulkModel('deepinfra', t, 'deepseek-ai/DeepSeek-V4-Flash-0731')).toBe('deepseek-ai/DeepSeek-V4-Flash-0731');
      expect(resolveBulkModel('deepinfra', t, 'meta-llama/Meta-Llama-3.1-70B-Instruct')).toBe('meta-llama/Meta-Llama-3.1-70B-Instruct');
    }
    expect(resolveBulkModel('deepinfra', 'article', 'meta-llama/Meta-Llama-3.1-8B-Instruct')).toBe('meta-llama/Meta-Llama-3.1-8B-Instruct');
  });

  test('selects Mistral Small 24B for an unknown model on standard templates', () => {
    expect(resolveBulkModel('deepinfra', 'article', 'llama-only'))
      .toBe('mistralai/Mistral-Small-24B-Instruct-2501');
  });

  test('uses the DeepInfra default while templates are still loading', () => {
    expect(resolveBulkModel('deepinfra', undefined, 'claude-sonnet-4-20250514'))
      .toBe('mistralai/Mistral-Small-24B-Instruct-2501');
  });

  test('preserves manual model selection for other providers on recipes', () => {
    expect(resolveBulkModel('deepseek', 'recipe', 'deepseek-chat')).toBe('deepseek-chat');
  });
});
describe('3-best-products listicle on DeepInfra', () => {
  test('uses Llama 3.1 8B for every step', () => {
    expect(resolveBulkModel('deepinfra', 'listicle_top3', 'x')).toBe('llama-only');
    expect(resolveBulkModel('deepinfra', 'listicle_top3', 'llama-qwen')).toBe('llama-qwen');
    expect(resolveBulkModel('deepinfra', 'listicle_top3', 'deepseek-only')).toBe('deepseek-only');
    expect(resolveBulkModel('deepinfra', 'recipe', 'x')).toBe(DEEPINFRA_RECIPE_HYBRID_MODEL);
  });
});

describe('Listicle 2027 models', () => {
  test('submits the existing economy hybrid profile for Listicle 2027', () => {
    expect(resolveBulkModel('deepinfra', 'listicle_2027', 'llama-only')).toBe('llama-only');
    expect(resolveBulkModel('deepinfra', 'listicle_2027', 'unknown')).toBe('llama-turbo');
    expect(resolveBulkModel('deepinfra', 'listicle_2027', 'llama-turbo')).toBe('llama-turbo');
    expect(resolveBulkModel('deepinfra', 'listicle_top3', 'llama-turbo')).toBe('llama-only');
  });
  test('uses the same DeepInfra listicle models as the 3 Best Products template', () => {
    expect(resolveBulkModel('deepinfra', 'listicle_2027', 'deepseek-only')).toBe('deepseek-only');
    expect(resolveBulkModel('deepinfra', 'listicle_2027', 'mistralai/Mistral-Small-24B-Instruct-2501')).toBe(resolveBulkModel('deepinfra', 'listicle_top3', 'x'));
  });
});
