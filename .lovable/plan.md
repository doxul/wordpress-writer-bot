# Move Amazon product lookups to the Creators API

## Why posts fail
Your saved Amazon keys are still there and still in use. The problem is that Amazon shut down the old Product Advertising API those keys work with. Every lookup now comes back "deprecated", so listicle posts find 0 products.

## What you need to do (in Amazon)
1. Sign in to Amazon Associates Central: affiliate-program.amazon.com.
2. Go to **Tools → Creators API** and create new credentials. You'll get a **Credential ID**, a **Credential Secret** and a version number.
3. Keep your existing partner/store tag. It stays the same.
4. Paste the new values into the secure form I'll open. Nothing gets pasted in chat.

## What I'll build
- Add three new saved keys: AMAZON_CREATORS_CREDENTIAL_ID, AMAZON_CREATORS_CREDENTIAL_SECRET, AMAZON_CREATORS_VERSION.
- Replace the old signed request with the Creators API flow: get a short-lived access token, then call its product search, in both the listicle generator and the Amazon search tool.
- Convert the response into the same product fields the templates use now (title, image, price, link, features). Template layout and prompts stay as they are.
- Keep the old keys as a fallback until the new ones are confirmed working.
- Featured image stays empty (null) for all listicle templates, as it is now.
- Add a small test for the response mapping.

## Check
Resume the Browens Gifts run with 3 private posts. Confirm each post has 10 products with images, then let the run continue.

## Technical details
- Files: `supabase/functions/generate-post/index.ts` (Amazon fetch near line 576) and `supabase/functions/amazon-search/index.ts`, plus a new shared `amazon-creators.ts` helper with a test.
- Token is cached for its lifetime inside each worker, so we don't fetch a new one for every lookup.
