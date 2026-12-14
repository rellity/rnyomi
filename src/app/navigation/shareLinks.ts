import type { LinkingOptions } from '@react-navigation/native';
import { Linking } from 'react-native';

import { rnyomiNative, type RnyomiNativeModule } from '../../data/native/RnyomiNative';

/** ARC-06: a shared or viewed web link becomes `rnyomi://open?url=…`, which the Open link screen resolves. */
export function shareToDeepLink(url: string): string {
  return `rnyomi://open?url=${encodeURIComponent(url)}`;
}

/**
 * App links pass through. A plain http(s) URL (a VIEW intent) becomes an
 * open-link deep link, unless the native module is present: it reports the same
 * intent itself, and handling both would open the link twice.
 */
function normalize(url: string | null | undefined, hasNative: boolean): string | null {
  if (!url) return null;
  if (!/^https?:\/\//i.test(url)) return url;
  return hasNative ? null : shareToDeepLink(url);
}

/**
 * Adds Android share (SEND text) and VIEW http(s) intents to React Navigation's
 * linking: the cold-start link comes from the native module first, and later
 * shares arrive as `onShare` events next to ordinary `url` events.
 */
export function withShareLinks<T extends object>(
  base: LinkingOptions<T>,
  native: () => RnyomiNativeModule | null = rnyomiNative,
): LinkingOptions<T> {
  return {
    ...base,
    async getInitialURL() {
      const mod = native();
      const shared = mod?.getInitialShare();
      if (shared) return shareToDeepLink(shared);
      return normalize(await Linking.getInitialURL(), !!mod);
    },
    subscribe(listener) {
      const mod = native();
      const url = Linking.addEventListener('url', ({ url: u }) => {
        const next = normalize(u, !!mod);
        if (next) listener(next);
      });
      const share = mod?.addListener('onShare', ({ url: u }) => listener(shareToDeepLink(u)));
      return () => {
        url.remove();
        share?.remove();
      };
    },
  };
}
