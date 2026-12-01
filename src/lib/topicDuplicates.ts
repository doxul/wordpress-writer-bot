import { findDuplicateSlug, slugifyTopic, slugVariants } from './slugify';

// Person-name variants belong to biography sites, not recipient/product keywords.
export function topicDuplicateVariants(name: string, niche: string): string[] {
  return /net\s*worth|biograph|celebrity|celebrities/i.test(niche)
    ? slugVariants(name)
    : [slugifyTopic(name)];
}

export function findTopicDuplicate(name: string, slugs: Set<string>, niche: string): string | null {
  if (/net\s*worth|biograph|celebrity|celebrities/i.test(niche)) return findDuplicateSlug(name, slugs);
  const exact = slugifyTopic(name);
  return slugs.has(exact) ? exact : null;
}