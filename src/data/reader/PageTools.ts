import { sha1 } from '@noble/hashes/legacy.js';

import { fromBase64, sniffImageMime } from '../../domain/files/base64';
import { joinPath, type FileSystem } from '../../domain/files/FileSystem';
import { EXT_BY_MIME } from '../../domain/downloads/paths';
import { MAX_DECODE_SIDE } from '../../domain/reader/display';
import type { PageImage, PageTools } from '../../domain/reader/pages';
import type { RnyomiNativeModule } from '../native/RnyomiNative';
import { bytesToHex, utf8Encode } from '../plugins/host/encoding';
import type { FetchBytes } from './PageImagePipeline';

type Analysis = NonNullable<Awaited<ReturnType<PageTools['analyze']>>>;

/**
 * PageTools over the native module. Remote and data-URI pages are first
 * written to `<cache>/pages/<sha1>.<ext>`; tiled pages are descrambled there.
 * Every operation returns null (or false) when the module is unavailable or
 * fails, and the reader falls back to its plain display.
 */
export class NativePageTools implements PageTools {
  private analyses = new Map<string, Promise<Analysis | null>>();
  private files = new Map<string, Promise<string>>();

  constructor(
    private readonly o: {
      fs: FileSystem;
      cacheDir: () => string;
      fetchBytes: FetchBytes;
      native: () => RnyomiNativeModule | null;
      share: (fileUri: string, mime: string | null, title: string) => Promise<void>;
      maxEntries?: number;
    },
  ) {}

  analyze(img: PageImage): Promise<Analysis | null> {
    const n = this.o.native();
    if (!n) return Promise.resolve(null);
    return this.memo(this.analyses, img.uri, () =>
      this.file(img)
        .then((f) => n.analyzeImage(f))
        .catch(() => null),
    );
  }

  async slices(img: PageImage) {
    const n = this.o.native();
    if (!n) return null;
    try {
      const f = await this.file(img);
      const dir = `${f.replace(/\.[a-z]+$/, '')}-slices`;
      return await n.sliceImage(f, dir, MAX_DECODE_SIDE / 2);
    } catch {
      return null;
    }
  }

  async share(img: PageImage, name: string): Promise<boolean> {
    try {
      const f = await this.file(img);
      const head = await this.o.fs.readRange(f.replace(/^file:\/\//, ''), 0, 16);
      await this.o.share(f, sniffImageMime(head), name);
      return true;
    } catch {
      return false;
    }
  }

  /** A `file://` URI holding the (descrambled) page bytes. */
  file(img: PageImage): Promise<string> {
    return this.memo(this.files, `${img.uri}#${JSON.stringify(img.tiles ?? null)}`, async () => {
      let uri: string;
      if (img.uri.startsWith('file://') || img.uri.startsWith('/')) uri = img.uri.startsWith('/') ? `file://${img.uri}` : img.uri;
      else {
        const bytes = img.uri.startsWith('data:')
          ? fromBase64(img.uri.slice(img.uri.indexOf(',') + 1))
          : await this.o.fetchBytes({ url: img.uri, ...(img.method ? { method: img.method as 'GET' | 'POST' } : {}), ...(img.headers ? { headers: img.headers } : {}), ...(img.body ? { body: img.body } : {}) });
        const ext = EXT_BY_MIME[sniffImageMime(bytes) ?? ''] ?? 'img';
        const path = joinPath(this.o.cacheDir(), `${this.key(img.uri)}.${ext}`);
        await this.o.fs.writeBytes(path, bytes);
        uri = this.o.fs.uri(path);
      }
      const n = this.o.native();
      if (img.tiles && n) {
        const out = uri.replace(/(\.[a-z]+)?$/, (m) => `-d${m || '.img'}`);
        uri = await n.descrambleImage(uri, out, img.tiles.cols, img.tiles.rows, img.tiles.order);
      }
      return uri;
    });
  }

  private key(s: string) {
    return bytesToHex(sha1(utf8Encode(s)));
  }

  private memo<T>(m: Map<string, Promise<T>>, key: string, make: () => Promise<T>): Promise<T> {
    const hit = m.get(key);
    if (hit) return hit;
    const p = make();
    m.set(key, p);
    p.catch(() => m.delete(key)); // failures are retried next time
    const max = this.o.maxEntries ?? 200;
    if (m.size > max) m.delete(m.keys().next().value!);
    return p;
  }
}
