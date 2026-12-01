// Decides whether a cached duplicate match is stale: the WordPress post was
// trashed or deleted after the last slug sync. Anything else (including access
// blocks and network errors) keeps the match, so a refused check never
// unlocks a real duplicate.
export function isGoneFromWp(httpStatus: number, body: unknown): boolean {
  if (httpStatus === 404 || httpStatus === 410) return true;
  if (httpStatus >= 200 && httpStatus < 300) {
    return (body as { status?: string } | null)?.status === 'trash';
  }
  return false;
}
