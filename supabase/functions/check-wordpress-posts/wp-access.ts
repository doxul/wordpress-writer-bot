// Classifies WordPress lookups that were refused (Cloudflare/WAF/auth) rather than "not found".
// A refused duplicate check must never be read as "no duplicate exists".
export function isWpAccessBlocked(status: number, body = ''): boolean {
  if (status === 401 || status === 403) return true;
  return /you have been blocked|attention required|cf-error|cloudflare ray id/i.test(body);
}

export function wpBlockedMessage(status: number): string {
  return `Paused: WordPress refused the duplicate check (HTTP ${status}). This is usually Cloudflare or a security plugin blocking the app. Allow the app's WordPress API requests, then resume.`;
}
