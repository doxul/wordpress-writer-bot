

## Fix: Auto-save WordPress posts to trigger FIFU featured image

Since setting FIFU meta via the REST API isn't working reliably, we'll take a simpler approach: **after creating the post, immediately send a second PUT/update request** to the same WordPress post. This simulates the "edit and save" action that triggers FIFU's `save_post` hook.

### Approach

Instead of a PHP snippet (which would need WordPress server access), we can do this entirely from the edge functions — just add a second API call that updates the post right after creation. This is the equivalent of opening the post and clicking "Update."

### Changes

**`supabase/functions/publish-post/index.ts`**
After the initial `POST` to create the post (around line 185), add a second `PUT` request:
```typescript
// Re-save the post to trigger FIFU save_post hooks
await fetch(`${wpApiUrl}/${wpResult.id}`, {
  method: 'PUT',
  headers: {
    'Authorization': `Basic ${credentials}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({ 
    meta: { fifu_image_url: post.featured_image_url, _thumbnail_id: '-1' }
  }),
});
```

**`supabase/functions/bulk-generate/index.ts`**
Same pattern — after each post is created via the WordPress API, add a second `PUT` call to re-save with the FIFU meta.

This mimics exactly what you do manually (open post → save) but automated. No WordPress plugin changes needed.

