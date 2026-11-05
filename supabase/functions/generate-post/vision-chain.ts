// Photo-check model order: DeepInfra Gemma first, Lovable AI only as last resort.
export const DI_VISION_PRIMARY = 'google/gemma-3-12b-it';
export const DI_VISION_BACKUP = 'google/gemma-3-4b-it';
export const DI_VISION_CHAIN = [DI_VISION_PRIMARY, DI_VISION_BACKUP] as const;

export type VisionJson = { ok: boolean; person?: string; reason?: string };

// Gemma may wrap JSON in prose or ```json fences. Returns null when no usable
// {ok:boolean} object exists — callers must treat null as a failure, never a pass.
export function parseVisionJson(raw: unknown): VisionJson | null {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  const tryParse = (s: string): VisionJson | null => {
    try {
      const o = JSON.parse(s);
      return o && typeof o === 'object' && typeof o.ok === 'boolean' ? o : null;
    } catch { return null; }
  };
  const direct = tryParse(text);
  if (direct) return direct;
  const unfenced = text.replace(/```(?:json)?/gi, '').trim();
  const f = tryParse(unfenced);
  if (f) return f;
  // Scan balanced {...} objects and return the first valid one.
  for (let i = 0; i < unfenced.length; i++) {
    if (unfenced[i] !== '{') continue;
    let depth = 0, inStr = false, esc = false;
    for (let j = i; j < unfenced.length; j++) {
      const c = unfenced[j];
      if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true;
      else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) {
        const got = tryParse(unfenced.slice(i, j + 1));
        if (got) return got;
        break;
      }
    }
  }
  return null;
}

export function visionModelLabel(model: string): 'gemma-12b' | 'gemma-4b' | 'lovable' | 'zai' {
  if (model === DI_VISION_PRIMARY) return 'gemma-12b';
  if (model === DI_VISION_BACKUP) return 'gemma-4b';
  if (/^glm/i.test(model)) return 'zai';
  return 'lovable';
}
