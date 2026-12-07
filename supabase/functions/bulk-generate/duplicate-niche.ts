// Recipient/occasion words carry meaning outside biography niches.
import { pluralTopicVariants } from '../_shared/plural-topics.ts';
export function usesPersonDuplicateVariants(niche: string | null | undefined): boolean {
  return /net\s*worth|biograph|celebrity|celebrities/i.test(niche || '');
}

export function nicheDuplicateVariants(
  name: string,
  niche: string | null | undefined,
  exactSlug: (name: string) => string,
  personVariants: (name: string) => string[],
): string[] {
  return usesPersonDuplicateVariants(niche) ? personVariants(name) : pluralTopicVariants(exactSlug(name));
}