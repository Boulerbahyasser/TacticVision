/**
 * Client-side token storage for Bearer authentication.
 *
 * - Access token (JWT): sent as `Authorization: Bearer <token>` on every API request. Kept in
 *   localStorage so the session survives a page reload and is shared by the app's tabs.
 * - Media token (JWT, scope "media"): appended to <video>/<img> URLs (`?token=`), because those
 *   tags cannot send headers. It can only read the user's media files. Kept in memory and
 *   fetched again after each reload.
 *
 * Signing out = discarding both tokens (they are stateless on the server).
 */

const ACCESS_KEY = "tv:access_token";
let mediaToken: string | null = null;

export function getAccessToken(): string | null {
  try {
    return typeof window === "undefined" ? null : localStorage.getItem(ACCESS_KEY);
  } catch {
    return null;
  }
}

export function setAccessToken(token: string) {
  try {
    localStorage.setItem(ACCESS_KEY, token);
  } catch {
    /* storage unavailable: the session lasts until the page is closed */
  }
}

export function getMediaToken(): string | null {
  return mediaToken;
}

export function setMediaToken(token: string | null) {
  mediaToken = token;
}

export function clearTokens() {
  mediaToken = null;
  try {
    localStorage.removeItem(ACCESS_KEY);
  } catch {
    /* ignore */
  }
}
