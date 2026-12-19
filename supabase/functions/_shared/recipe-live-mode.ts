// Explicitly approved live transitions only; other recipe/listicle jobs stay batched.
const LIVE_RECIPE_JOBS = new Set([
  '9536d0ea-3bc0-4e40-af3b-c81921b5edb9',
  'ddfa6897-42f6-49cb-b222-a1e3bd8ec08a',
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
