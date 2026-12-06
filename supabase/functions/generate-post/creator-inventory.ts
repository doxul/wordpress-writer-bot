import { creatorsGetItems, type CreatorsProduct } from '../_shared/amazon-creators.ts';
import { creatorActive, matchCreatorProducts, type CreatorCandidate } from './creator-picks.ts';
import { parseCreatorLine } from '../_shared/creator-links.ts';

export type CampaignAmazonProduct = CreatorsProduct & { creatorProductId?: string; creatorCommission?: number };
type SavedCandidate = CreatorCandidate & { affiliate_url: string };
/** Stable pagination; errors stop selection rather than silently losing campaign inventory. */
async function inventory(sb: any, userId: string, siteId: string): Promise<SavedCandidate[]> {
  const campaigns: any[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await sb.from('creator_campaigns').select('*').eq('user_id', userId).eq('archived', false).gt('ends_at', new Date().toISOString()).order('id').range(offset, offset + 999);
    if (error) throw error; campaigns.push(...(data || [])); if ((data || []).length < 1000) break;
  }
  const scoped = campaigns.filter((c) => !c.site_ids.length || c.site_ids.includes(siteId));
  const byId = new Map(scoped.map((c) => [c.id, c]));
  const products: SavedCandidate[] = [];
  for (let i = 0; i < scoped.length; i += 100) {
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await sb.from('creator_campaign_products').select('*').in('campaign_id', scoped.slice(i, i + 100).map((c) => c.id)).eq('active', true).order('id').range(offset, offset + 999);
      if (error) throw error;
      products.push(...(data || []).map((p: any) => ({ ...p, campaign: byId.get(p.campaign_id) })));
      if ((data || []).length < 1000) break;
    }
  }
  return products;
}
export async function creatorInventoryForJob(sb: any, jobId: string, callerUserId: string | null) {
  const { data: job, error } = await sb.from('bulk_generation_jobs').select('user_id,site_id,prioritize_creator').eq('id', jobId).single();
  if (error) throw error;
  if (callerUserId && job.user_id !== callerUserId) throw new Error('Campaign access denied');
  if (!job.site_id || job.prioritize_creator === false) return { candidates: [], siteId: job.site_id || '' };
  return { candidates: await inventory(sb, job.user_id, job.site_id), siteId: job.site_id };
}
export async function fetchCampaignPicks(candidates: SavedCandidate[], topic: string, siteId: string, maxCount: number, tag: string): Promise<CampaignAmazonProduct[]> {
  const ranked = matchCreatorProducts(topic, candidates, Date.now(), siteId);
  const products: CampaignAmazonProduct[] = [];
  // Recheck exact products in rank order, bounded to 60 candidates per topic.
  for (let i = 0; i < Math.min(ranked.length, 60) && products.length < maxCount; i += 10) {
    const group = ranked.slice(i, i + 10);
    const fresh = await creatorsGetItems(group.map((p) => p.asin), tag);
    for (const p of group) {
      const hit = fresh.find((f) => f.asin === p.asin);
      if (!hit?.available || !hit.imageUrl || !hit.title || !/\d/.test(hit.price)) continue;
      const saved = candidates.find((c) => c.id === p.id);
      const affiliate = saved ? parseCreatorLine(saved.affiliate_url) : {};
      products.push({ ...hit, detailPageUrl: affiliate.asin === p.asin && affiliate.url ? affiliate.url : hit.detailPageUrl,
        creatorProductId: p.id, creatorCommission: p.commission_pct ?? p.campaign.commission_pct });
    }
  }
  return products.slice(0, maxCount);
}
export function stillActiveCreatorIds(candidates: SavedCandidate[], siteId: string): Set<string> {
  return new Set(candidates.filter((p) => creatorActive(p, Date.now(), siteId)).map((p) => p.id));
}