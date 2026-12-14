/** node:fs FileSystem for tests (real files under a temp dir). */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import type { FileEntry, FileSystem } from '../../../domain/files/FileSystem';

export class NodeFileSystem implements FileSystem {
  free: number | null = 10 * 1024 * 1024 * 1024;

  async exists(p: string) {
    return fs.access(p).then(
      () => true,
      () => false,
    );
  }
  async stat(p: string): Promise<FileEntry | null> {
    try {
      const s = await fs.stat(p);
      return { name: path.basename(p), path: p, isDirectory: s.isDirectory(), size: s.size, modifiedAt: s.mtimeMs };
    } catch {
      return null;
    }
  }
  async list(dir: string): Promise<FileEntry[]> {
    if (!(await this.exists(dir))) return [];
    const names = await fs.readdir(dir);
    const out = await Promise.all(names.map((n) => this.stat(path.join(dir, n))));
    return out.filter((e): e is FileEntry => !!e);
  }
  async mkdirp(dir: string) {
    await fs.mkdir(dir, { recursive: true });
  }
  async writeBytes(p: string, data: Uint8Array) {
    await fs.mkdir(path.dirname(p), { recursive: true });
    await fs.writeFile(p, data);
  }
  async writeText(p: string, text: string) {
    await fs.mkdir(path.dirname(p), { recursive: true });
    await fs.writeFile(p, text, 'utf8');
  }
  async readBytes(p: string) {
    return new Uint8Array(await fs.readFile(p));
  }
  async readRange(p: string, offset: number, length: number) {
    const h = await fs.open(p, 'r');
    try {
      const buf = new Uint8Array(length);
      const { bytesRead } = await h.read(buf, 0, length, offset);
      return buf.subarray(0, bytesRead);
    } finally {
      await h.close();
    }
  }
  async readText(p: string) {
    return fs.readFile(p, 'utf8');
  }
  async move(from: string, to: string) {
    await fs.mkdir(path.dirname(to), { recursive: true });
    await fs.rename(from, to);
  }
  async remove(p: string) {
    await fs.rm(p, { recursive: true, force: true });
  }
  async freeBytes() {
    return this.free;
  }
  uri(p: string) {
    return `file://${p}`;
  }
}
