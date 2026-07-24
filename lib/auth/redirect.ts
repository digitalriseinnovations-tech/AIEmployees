/**
 * Validates that a candidate redirect target is a safe, same-site relative
 * path — never an absolute URL or protocol-relative URL that could send a
 * signed-in user to an external host after authentication.
 *
 * Pure function, no I/O — safe to unit test directly.
 */
export function isSafeRedirectPath(path: unknown): path is string {
  if (typeof path !== "string" || path.length === 0) {
    return false;
  }
  if (!path.startsWith("/")) {
    return false;
  }
  // "//evil.com" and "/\evil.com" are both browser-interpretable as
  // protocol-relative URLs to an external host.
  if (path.startsWith("//") || path.startsWith("/\\")) {
    return false;
  }
  // Blocks "/x://evil.com"-style values that smuggle a scheme in later.
  if (path.includes("://")) {
    return false;
  }
  return true;
}
