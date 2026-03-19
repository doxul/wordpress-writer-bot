

## Problem: Amazon Links Are Broken (All Point to `#`)

The post at `fashiontrial.com/best-moisturizer-for-dry-skin` has **all 10 products as placeholders**. Every link is `#`, every image is `via.placeholder.com`. This means the Amazon Product Advertising API returned **zero results** for this topic.

### Root Cause

When the Amazon API returns fewer products than needed, the fallback (line 1574) creates placeholder objects with `detailPageUrl: '#'` and fake images. If the API returns nothing at all (credentials issue, throttling, or the query matched no products), **all** products become placeholders.

### Two Issues to Fix

**1. Placeholder products should never be published with dead `#` links**

When the API returns no results, the fallback should construct a real Amazon search URL instead of `#`, using the site's affiliate tag:

```
https://www.amazon.com/s?k=best+moisturizer+for+dry+skin&tag=fashiontrial-20
```

This way even if the API fails, the links still send users to a relevant Amazon search page with the correct affiliate tag.

**2. Placeholder images should use a better fallback**

Instead of `via.placeholder.com`, either omit the image entirely or use a generic "View on Amazon" placeholder.

### Changes

**`supabase/functions/generate-post/index.ts`** (lines ~1572-1583)

Update the placeholder fallback to:
- Build a real Amazon search URL: `https://www.amazon.com/s?k=${encodeURIComponent(topic)}&tag=${affiliateTag}`
- Use this URL for `detailPageUrl` instead of `#`
- Set `imageUrl` to empty string (so the image column is omitted via the existing conditional)
- Set a more descriptive title like `Top ${topic} Pick #${i+1}` instead of `Product ${i+1} for ${topic}`

This is a single-file change to the edge function, ~10 lines modified. Redeploy required.

**Note:** The already-published post on WordPress will need to be manually re-generated or the content updated, since the fix only affects future posts.

