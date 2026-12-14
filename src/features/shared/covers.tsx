import { useEffect, useSyncExternalStore, type ComponentProps } from 'react';
import { Image, type ImageStyle, type ImageURISource, type StyleProp, View } from 'react-native';

import type { SourceGateway } from '../../domain/sources/SourceGateway';
import { CoverCard } from '../../ui/components/media';
import { useServices } from './services';

/** Already on the device: shown as is, without asking the source. */
const DIRECT = /^(file|data|content|asset):/i;
const MAX_ENTRIES = 600;
const MAX_IN_FLIGHT = 6;

/**
 * Covers are loaded the way the source asks for them (`getImageRequest`), not as bare URLs:
 * plugins add headers such as Referer, and Mihon extensions fetch through their own client
 * (MangaDex's cover host answers a bare request with a 302 to a challenge page). Results are
 * cached per source and URL; a failure falls back to the bare URL.
 */
export class CoverResolver {
  private readonly cache = new Map<string, ImageURISource>();
  private readonly queued = new Set<string>();
  private readonly queue: { key: string; sourceId: string; url: string }[] = [];
  private readonly listeners = new Set<() => void>();
  private inFlight = 0;

  constructor(private readonly sources: SourceGateway) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** The image to show, or undefined while it is being resolved. Stable per source and URL. */
  peek(sourceId: string | null | undefined, url: string | null | undefined): ImageURISource | undefined {
    if (!url) return undefined;
    const key = keyOf(sourceId, url);
    const hit = this.cache.get(key);
    const direct = DIRECT.test(url) || !sourceId || sourceId === 'local';
    if (hit || !direct) return hit;
    const image = { uri: url };
    this.cache.set(key, image);
    return image;
  }

  /** Starts resolving a cover unless it is cached or already on its way. */
  ensure(sourceId: string | null | undefined, url: string | null | undefined): void {
    if (!url || !sourceId || this.peek(sourceId, url)) return;
    const key = keyOf(sourceId, url);
    if (this.queued.has(key)) return;
    this.queued.add(key);
    this.queue.push({ key, sourceId, url });
    this.pump();
  }

  private pump(): void {
    while (this.inFlight < MAX_IN_FLIGHT && this.queue.length) {
      const job = this.queue.pop()!; // newest first: what was just scrolled into view
      this.inFlight++;
      void this.resolve(job.sourceId, job.url)
        .then((image) => this.store(job.key, image))
        .finally(() => {
          this.queued.delete(job.key);
          this.inFlight--;
          this.pump();
        });
    }
  }

  private async resolve(sourceId: string, url: string): Promise<ImageURISource> {
    try {
      const req = await this.sources.get(sourceId).getImageRequest({ imageUrl: url });
      return req.headers && Object.keys(req.headers).length ? { uri: req.url, headers: req.headers } : { uri: req.url };
    } catch {
      return { uri: url };
    }
  }

  private store(key: string, image: ImageURISource): void {
    this.cache.set(key, image);
    if (this.cache.size > MAX_ENTRIES) this.cache.delete(this.cache.keys().next().value!);
    this.listeners.forEach((l) => l());
  }
}

function keyOf(sourceId: string | null | undefined, url: string): string {
  return `${sourceId ?? ''}\n${url}`;
}

const resolvers = new WeakMap<SourceGateway, CoverResolver>();

export function coverResolverFor(sources: SourceGateway): CoverResolver {
  let r = resolvers.get(sources);
  if (!r) resolvers.set(sources, (r = new CoverResolver(sources)));
  return r;
}

/** The cover image for a series of a source, resolved through the source; null while loading. */
export function useCover(sourceId: string | null | undefined, url: string | null | undefined): ImageURISource | null {
  const { sources } = useServices();
  const r = coverResolverFor(sources);
  const image = useSyncExternalStore(r.subscribe, () => r.peek(sourceId, url));
  useEffect(() => r.ensure(sourceId, url), [r, sourceId, url]);
  return image ?? null;
}

/** A cover image loaded through its source; an empty box of the same style while it resolves. */
export function SourceCoverImage({ sourceId, url, style }: { sourceId: string; url: string; style: StyleProp<ImageStyle> }) {
  const image = useCover(sourceId, url);
  return image ? <Image source={image} style={style} /> : <View style={style as never} />;
}

/** CoverCard whose cover is loaded through its source. */
export function SourceCoverCard({ sourceId, coverUrl, ...rest }: Omit<ComponentProps<typeof CoverCard>, 'image'> & { sourceId: string }) {
  const image = useCover(sourceId, coverUrl);
  return <CoverCard {...rest} coverUrl={coverUrl} image={image} />;
}
