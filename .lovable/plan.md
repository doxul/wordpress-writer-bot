## Why bulk generate still says "Invalid Mistral API key"

The `generate-post` edge function (called by `bulk-generate`) does **not** read the Mistral key from the Settings page. It reads it from a backend secret:

```ts
const apiKey = Deno.env.get("MISTRAL_API_KEY");
```

The key you entered in **Settings → AI** is only saved to the `ai_settings` table for UI/reference. It is never pushed to the edge function environment. So the function keeps using the old (now invalid) `MISTRAL_API_KEY` secret stored in Lovable Cloud — which is exactly what the logs show:

```
Error generating post: Error: Invalid Mistral API key.
```

## Fix

Update the backend secret `MISTRAL_API_KEY` with your new key. Once approved, I'll trigger the secrets update tool which opens a secure form for you to paste the new key. No code changes are needed — the edge function picks up the new secret on next invocation automatically.

Steps once approved:
1. Call `update_secret` for `MISTRAL_API_KEY` → you paste the new key in the secure form.
2. Resume the paused bulk job — it should generate successfully.

(Optional cleanup, not part of this fix: we could later make the Settings page also sync the key to the backend secret so the two stay in sync. Not doing it now unless you want it.)
