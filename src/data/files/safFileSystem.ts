/**
 * FileSystem over Storage Access Framework trees (user-picked folders).
 * Paths look like `saf:<encoded tree URI>/rel/path`, so joinPath/dirName keep
 * working; each operation walks the tree by display name. Writes always use
 * `application/octet-stream`, so providers do not append extensions.
 */
import type { FileEntry, FileSystem } from '../../domain/files/FileSystem';

/** The subset of SAF document operations this adapter needs. */
export interface SafNode {
  readonly name: string;
  readonly uri: string;
  readonly isDirectory: boolean;
  readonly size: number;
  readonly modifiedAt: number;
  list(): SafNode[];
  createDirectory(name: string): SafNode;
  createFile(name: string): SafNode;
  write(data: Uint8Array | string): Promise<void>;
  bytes(): Promise<Uint8Array>;
  text(): Promise<string>;
  readRange(offset: number, length: number): Promise<Uint8Array>;
  rename(name: string): void;
  delete(): void;
}

export const SAF_PREFIX = 'saf:';

export const safRoot = (treeUri: string) => `${SAF_PREFIX}${encodeURIComponent(treeUri)}`;
export const isSafPath = (p: string) => p.startsWith(SAF_PREFIX);

/** "primary:Manga/rnyomi" → "Manga/rnyomi" for display. */
export function safLabel(p: string): string {
  const [root, ...rest] = p.slice(SAF_PREFIX.length).split('/');
  const tree = decodeURIComponent(root ?? '');
  const doc = decodeURIComponent(tree.split('/tree/')[1] ?? tree);
  const base = doc.includes(':') ? doc.slice(doc.indexOf(':') + 1) || doc.slice(0, doc.indexOf(':')) : doc;
  return [base, ...rest].filter(Boolean).join('/');
}

export class SafFileSystem implements FileSystem {
  constructor(private readonly openTree: (treeUri: string) => SafNode) {}

  private split(p: string): { tree: string; parts: string[] } {
    if (!isSafPath(p)) throw new Error(`not a SAF path: ${p}`);
    const [root, ...parts] = p.slice(SAF_PREFIX.length).split('/');
    return { tree: decodeURIComponent(root!), parts: parts.filter((x) => x.length > 0) };
  }

  private resolve(p: string): SafNode | null {
    const { tree, parts } = this.split(p);
    let node: SafNode | null = this.openTree(tree);
    for (const name of parts) {
      if (!node?.isDirectory) return null;
      node = node.list().find((c) => c.name === name) ?? null;
    }
    return node;
  }

  private parentOf(p: string): { dir: string; name: string } {
    const i = p.lastIndexOf('/');
    return { dir: p.slice(0, i), name: p.slice(i + 1) };
  }

  private entry(n: SafNode, path: string): FileEntry {
    return { name: n.name, path, isDirectory: n.isDirectory, size: n.isDirectory ? 0 : n.size, modifiedAt: n.modifiedAt };
  }

  async exists(p: string) {
    return this.resolve(p) !== null;
  }

  async stat(p: string) {
    const n = this.resolve(p);
    return n ? this.entry(n, p) : null;
  }

  async list(dir: string) {
    const n = this.resolve(dir);
    if (!n?.isDirectory) return [];
    return n.list().map((c) => this.entry(c, `${dir}/${c.name}`));
  }

  async mkdirp(dir: string) {
    const { tree, parts } = this.split(dir);
    let node = this.openTree(tree);
    for (const name of parts) {
      const next = node.list().find((c) => c.name === name);
      if (next && !next.isDirectory) throw new Error(`${name} is a file`);
      node = next ?? node.createDirectory(name);
    }
  }

  private async fresh(p: string): Promise<SafNode> {
    const { dir, name } = this.parentOf(p);
    await this.mkdirp(dir);
    const parent = this.resolve(dir)!;
    parent.list().find((c) => c.name === name)?.delete();
    return parent.createFile(name);
  }

  async writeBytes(p: string, data: Uint8Array) {
    await (await this.fresh(p)).write(data);
  }

  async writeText(p: string, text: string) {
    await (await this.fresh(p)).write(text);
  }

  private file(p: string): SafNode {
    const n = this.resolve(p);
    if (!n || n.isDirectory) throw new Error(`missing ${p}`);
    return n;
  }

  async readBytes(p: string) {
    return this.file(p).bytes();
  }

  async readRange(p: string, offset: number, length: number) {
    return this.file(p).readRange(offset, length);
  }

  async readText(p: string) {
    return this.file(p).text();
  }

  /** Renames within one folder (all the downloader needs); otherwise copies a file. */
  async move(from: string, to: string) {
    const src = this.resolve(from);
    if (!src) throw new Error(`missing ${from}`);
    const a = this.parentOf(from);
    const b = this.parentOf(to);
    if (a.dir === b.dir) {
      src.rename(b.name);
      return;
    }
    if (src.isDirectory) throw new Error('moving folders across SAF parents is not supported');
    await this.writeBytes(to, await src.bytes());
    src.delete();
  }

  async remove(p: string) {
    this.resolve(p)?.delete();
  }

  async freeBytes(_path: string) {
    return null; // not exposed for SAF trees; the downloader then skips the check
  }

  uri(p: string) {
    return this.resolve(p)?.uri ?? p;
  }
}

/** Routes `saf:` paths to the SAF adapter and everything else to the app-storage one. */
export class RoutingFileSystem implements FileSystem {
  constructor(
    private readonly plain: FileSystem,
    private readonly saf: FileSystem,
  ) {}

  private fs(p: string) {
    return isSafPath(p) ? this.saf : this.plain;
  }

  exists(p: string) {
    return this.fs(p).exists(p);
  }
  stat(p: string) {
    return this.fs(p).stat(p);
  }
  list(d: string) {
    return this.fs(d).list(d);
  }
  mkdirp(d: string) {
    return this.fs(d).mkdirp(d);
  }
  writeBytes(p: string, b: Uint8Array) {
    return this.fs(p).writeBytes(p, b);
  }
  writeText(p: string, t: string) {
    return this.fs(p).writeText(p, t);
  }
  readBytes(p: string) {
    return this.fs(p).readBytes(p);
  }
  readRange(p: string, o: number, l: number) {
    return this.fs(p).readRange(p, o, l);
  }
  readText(p: string) {
    return this.fs(p).readText(p);
  }
  move(a: string, b: string) {
    if (isSafPath(a) !== isSafPath(b)) return Promise.reject(new Error('cannot move between storage locations'));
    return this.fs(a).move(a, b);
  }
  remove(p: string) {
    return this.fs(p).remove(p);
  }
  freeBytes(p: string) {
    return this.fs(p).freeBytes(p);
  }
  uri(p: string) {
    return this.fs(p).uri(p);
  }
}
