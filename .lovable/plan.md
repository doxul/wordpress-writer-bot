# Fix the GitHub connect error

## What's happening

- The project is already linked to GitHub repo `usmanshani19850/ai-content-publisher`, and the latest changes in Lovable match what is on GitHub's main branch — no work is lost and sync data is intact.
- The error appears on the Connect/Setup screen, which means the GitHub account connection (the sign-in/permission between Lovable and GitHub) has a problem — typically an expired authorization, a revoked Lovable GitHub App permission, or an attempt to connect a second GitHub account while one is already linked (only one GitHub account can be connected per Lovable account).

## Steps

1. Ask the user for the exact error text shown on the Connect/Setup screen (or a screenshot description) to confirm which of the three causes it is.
2. Depending on the error:
   - **Expired/revoked authorization**: user opens the Plus (+) menu → GitHub → Disconnect, then Connect project again and re-authorizes the Lovable GitHub App on GitHub, selecting the same account (`usmanshani19850`) so the existing repository is reused rather than creating a new one.
   - **Trying to connect a different GitHub account**: disconnect the current GitHub account from Lovable account settings first, then connect the new one (only one GitHub account at a time is supported).
   - **Repository permission issue**: on GitHub, go to Settings → Applications → Lovable GitHub App → confirm the `ai-content-publisher` repository is granted access, then retry Connect in Lovable.
3. After reconnecting, verify: the repository's main branch on GitHub shows the latest Lovable changes (currently commit `5406eb1`), and a small test edit in Lovable appears on GitHub within a minute.

## Technical details

- Verified read-only from the project checkout: remote `origin` points to `github.com/usmanshani19850/ai-content-publisher.git`, `git ls-remote` succeeds, and remote `main` HEAD equals the local latest commit (`5406eb1`), so the repo link and token work today.
- No code changes are needed; this is a connection/permissions fix done through the Lovable and GitHub UIs.
- If reconnecting creates a NEW empty repository instead of reusing the existing one, stop and re-check the selected account/repository before proceeding.
