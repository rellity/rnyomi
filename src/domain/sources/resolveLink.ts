/** ARC-06: offers a URL to every available source; the first non-null match wins. */
import type { SourceGateway } from './SourceGateway';
import type { UrlMatch } from './types';

export async function resolveLink(
  gateway: SourceGateway,
  url: string,
  signal?: AbortSignal,
): Promise<{ sourceId: string; match: UrlMatch } | null> {
  if (!/^https?:\/\//i.test(url.trim())) return null;
  for (const s of gateway.list()) {
    if (!s.available || signal?.aborted) continue;
    try {
      const match = await gateway.get(s.id).resolveUrl(url.trim(), { signal });
      if (match) return { sourceId: s.id, match };
    } catch {
      // A source that fails to resolve is skipped; others still get the link.
    }
  }
  return null;
}
