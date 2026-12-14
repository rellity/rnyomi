import { sha1 } from '@noble/hashes/legacy.js';

import { sniffImageMime } from '../../domain/files/base64';
import { joinPath, type FileSystem } from '../../domain/files/FileSystem';
import { EXT_BY_MIME } from '../../domain/downloads/paths';
import { bytesToHex, utf8Encode } from '../plugins/host/encoding';
import type { PageFiles } from './PageImagePipeline';

/**
 * RDR-08: pages the reader downloaded ahead, kept as files in the cache folder.
 * The oldest files go once there are more than `maxFiles`; the folder is
 * emptied when the app starts.
 */
export class PageFileCache implements PageFiles {
  private order: string[] = [];
  private clearing: Promise<void> | null = null;

  constructor(
    private readonly fs: FileSystem,
    private readonly dir: () => string,
    private readonly maxFiles = 60,
  ) {}

  async put(key: string, bytes: Uint8Array): Promise<string> {
    await this.clearing;
    const ext = EXT_BY_MIME[sniffImageMime(bytes) ?? ''] ?? 'img';
    const path = joinPath(this.dir(), `${bytesToHex(sha1(utf8Encode(key)))}.${ext}`);
    await this.fs.writeBytes(path, bytes);
    this.order = this.order.filter((p) => p !== path);
    this.order.push(path);
    while (this.order.length > this.maxFiles) {
      const old = this.order.shift()!;
      void this.fs.remove(old).catch(() => undefined);
    }
    return this.fs.uri(path);
  }

  clear(): Promise<void> {
    this.order = [];
    const run = (async () => {
      if (await this.fs.exists(this.dir())) await this.fs.remove(this.dir());
    })().catch(() => undefined);
    this.clearing = run;
    return run;
  }
}
