import { findDuplicateSlug, slugifyTopic, slugVariants } from './slugify';
import { pluralTopicVariants, preferredPluralSlug } from '../../supabase/functions/_shared/plural-topics';

// Person-name variants belong to biography sites, not recipient/product keywords.
export function topicDuplicateVariants(name: string, niche: string): string[] {
  return /net\s*worth|biograph|celebrity|celebrities/i.test(niche)
    ? slugVariants(name)
    : pluralTopicVariants(name);
}

export function findTopicDuplicate(name: string, slugs: Set<string>, niche: string): string | null {
  if (/net\s*worth|biograph|celebrity|celebrities/i.test(niche)) return findDuplicateSlug(name, slugs);
  const preferred = preferredPluralSlug(name);
  for (const slug of [preferred, ...pluralTopicVariants(name)]) if (slugs.has(slug)) return slug;
  return null;
}