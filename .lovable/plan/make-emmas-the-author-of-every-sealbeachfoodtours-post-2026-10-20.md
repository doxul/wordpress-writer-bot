# Make EmmaS the author of every Sealbeachfoodtours post

## What will happen
1. Find the user **EmmaS** on sealbeachfoodtours.com and confirm she has the Editor role. If she can't be found, or isn't an editor, stop and tell you.
2. List every post on the site whose author is an administrator. This includes published, scheduled, draft and private posts.
3. Change the author of each of those posts to EmmaS, 100 posts at a time. Only the author changes. Titles, text, dates, links, photos and status all stay the same.
4. Save each post's original author first, so the change can be undone.
5. Give you a spreadsheet of every changed post (post ID, title, old author, new author, result), and report any post that failed.

## Questions settled by default (tell me if you want something different)
- Posts by other editors stay as they are. Only posts by administrators move to EmmaS.
- New posts from Bulk Generate on this site keep the current behaviour (a random editor). I can make EmmaS the fixed author for future posts too if you want.

## Technical details
- Use the site's saved login with the WordPress REST API: `GET /users?search=EmmaS&context=edit` to get her ID and roles; `GET /users?roles=administrator` to get the admin IDs; `GET /posts?author=<adminIds>&status=any&per_page=100` page by page; `POST /posts/{id} {author: emmaId}`.
- Run as a one-off script from the sandbox with small parallel batches, so the site isn't overloaded. The undo log is a CSV containing the original author IDs.
- No app code changes.
