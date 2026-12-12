// Decides how a DeepInfra bulk job writes. Only Recipe (and Listicle 2027 Economy,
// via l27Batch) have a batch request format; every other template writes live on
// DeepInfra so it can never drop into the recipe batch path and its DeepSeek fallback.
export type DeepinfraRoute = 'none' | 'batch' | 'live';

export function deepinfraRoute(provider: unknown, templateType: unknown, l27Batch: boolean): DeepinfraRoute {
  if (provider !== 'deepinfra') return 'none';
  if (l27Batch || String(templateType || '') === 'recipe') return 'batch';
  return 'live';
}
