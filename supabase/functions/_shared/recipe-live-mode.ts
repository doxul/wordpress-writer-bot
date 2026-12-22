// Explicitly approved live transitions only; other recipe/listicle jobs stay batched.
const LIVE_RECIPE_JOBS = new Set([
  '9536d0ea-3bc0-4e40-af3b-c81921b5edb9',
  'ddfa6897-42f6-49cb-b222-a1e3bd8ec08a',
  // Retry runs of the failed topics from the two jobs above.
  '800a8525-190a-4414-83b0-99963caae12d',
  'da4ab236-594d-4a45-8410-33165b943ce2',
]);
export function isLiveRecipeJob(jobId: unknown, provider: unknown, template: unknown): boolean {
  return provider === 'deepinfra' && template === 'recipe' && typeof jobId === 'string' && LIVE_RECIPE_JOBS.has(jobId);
}
export function liveRecipeCardModel(jobId: unknown, provider: unknown, template: unknown): string | undefined {
  return isLiveRecipeJob(jobId, provider, template) ? 'mistralai/Mistral-Small-24B-Instruct-2501' : undefined;
}
export function firstLiveTopicIndex(topics: { name: string }[], completed: { topic?: string }[], failed: { topic?: string }[], reserved: Set<string>): number {
  const handled = new Set([...completed, ...failed].map(r => r.topic));
  const i = topics.findIndex(t => !handled.has(t.name) && !reserved.has(t.name));
  return i < 0 ? topics.length : i;
}
export function paidWindowReady(main: {status?: string}[], repair: {status?: string}[]): boolean {
  const terminal = new Set(['completed', 'failed', 'cancelled', 'expired']);
  return main.length > 0 && [...main, ...repair].every(x => terminal.has(String(x.status)));
}

// A catch-up contains paid transient failures only, never the unpaid live backlog.
export function shouldStartPaidCarry(openWindows: number, retryRows: number): boolean {
  return openWindows === 0 && retryRows > 0;
}

export function livePublicationIndex(topics: {name: string}[], name: string, fallback: number): number {
  const i = topics.findIndex(t => t.name === name);
  return i < 0 ? fallback : i;
}
