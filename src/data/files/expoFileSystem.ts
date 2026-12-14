/** FileSystem over expo-file-system's object API (app-specific storage). */
import { Directory, File, Paths } from 'expo-file-system';

import type { FileEntry, FileSystem } from '../../domain/files/FileSystem';

const toUri = (p: string) => (p.startsWith('file://') ? p : `file://${p}`);
const fromUri = (u: string) => decodeURIComponent(u.replace(/^file:\/\//, '')).replace(/\/$/, '');

export class ExpoFileSystem implements FileSystem {
  private entry(p: string): File | Directory | null {
    const d = new Directory(toUri(p));
    if (d.exists) return d;
    const f = new File(toUri(p));
    return f.exists ? f : null;
  }

  async exists(p: string) {
    return this.entry(p) !== null;
  }

  async stat(p: string): Promise<FileEntry | null> {
    const e = this.entry(p);
    if (!e) return null;
    const name = p.slice(p.lastIndexOf('/') + 1);
    if (e instanceof Directory) return { name, path: p, isDirectory: true, size: 0, modifiedAt: 0 };
    return { name, path: p, isDirectory: false, size: e.size ?? 0, modifiedAt: e.modificationTime ?? 0 };
  }

  async list(dir: string): Promise<FileEntry[]> {
    const d = new Directory(toUri(dir));
    if (!d.exists) return [];
    return d.list().map((e) => {
      const path = fromUri(e.uri);
      const name = path.slice(path.lastIndexOf('/') + 1);
      return e instanceof Directory
        ? { name, path, isDirectory: true, size: 0, modifiedAt: 0 }
        : { name, path, isDirectory: false, size: e.size ?? 0, modifiedAt: e.modificationTime ?? 0 };
    });
  }

  async mkdirp(dir: string) {
    const d = new Directory(toUri(dir));
    if (!d.exists) d.create({ intermediates: true, idempotent: true });
  }

  private async fresh(p: string): Promise<File> {
    await this.mkdirp(p.slice(0, p.lastIndexOf('/')));
    const f = new File(toUri(p));
    if (f.exists) f.delete();
    f.create();
    return f;
  }

  async writeBytes(p: string, data: Uint8Array) {
    await (await this.fresh(p)).write(data);
  }

  async writeText(p: string, text: string) {
    await (await this.fresh(p)).write(text);
  }

  async readBytes(p: string) {
    return new File(toUri(p)).bytes();
  }

  async readRange(p: string, offset: number, length: number) {
    const h = new File(toUri(p)).open();
    try {
      h.offset = offset;
      return await h.readBytes(length);
    } finally {
      h.close();
    }
  }

  async readText(p: string) {
    return new File(toUri(p)).text();
  }

  async move(from: string, to: string) {
    await this.mkdirp(to.slice(0, to.lastIndexOf('/')));
    const e = this.entry(from);
    if (!e) throw new Error(`missing ${from}`);
    if (e instanceof Directory) await e.move(new Directory(toUri(to)));
    else await e.move(new File(toUri(to)));
  }

  async remove(p: string) {
    this.entry(p)?.delete();
  }

  async freeBytes() {
    try {
      return Paths.availableDiskSpace;
    } catch {
      return null;
    }
  }

  uri(p: string) {
    return toUri(p);
  }
}

/** Default download root: app-specific storage (no permission needed). */
export const defaultRoot = () => fromUri(new Directory(Paths.document, 'rnyomi').uri);

/** DAT-10 persistent covers (`files/covers`). */
export const coversDir = () => fromUri(new Directory(Paths.document, 'covers').uri);

/** Reader page files for native image work (crop analysis, slices, share). Cleared by the OS. */
export const pagesCacheDir = () => fromUri(new Directory(Paths.cache, 'pages').uri);
