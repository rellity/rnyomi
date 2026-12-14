/**
 * The browser User-Agent sent by plugin requests and the challenge WebView when
 * `advanced.userAgent` is empty (PLG-18, PLG-21). A cleared challenge's cookie is
 * tied to the User-Agent that solved it, so requests and the WebView must agree.
 * It is the same string as Mihon's NetworkHelper.DEFAULT_USER_AGENT
 * (modules/rnyomi-mihon), so a challenge solved for one kind of source serves both.
 */
export const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36';

export function effectiveUserAgent(setting: string | null | undefined): string {
  return setting?.trim() || DEFAULT_USER_AGENT;
}
