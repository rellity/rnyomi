import type { SafNode } from '../safFileSystem';

/** In-memory SAF tree for tests. Mimics display-name lookup and content URIs. */
export class MemSafNode implements SafNode {
  children: MemSafNode[] = [];
  data: Uint8Array = new Uint8Array();
  modifiedAt = 0;
  constructor(
    public name: string,
    readonly isDirectory: boolean,
    private parent: MemSafNode | null = null,
    readonly uri = `content://test/doc/${Math.random().toString(36).slice(2)}`,
  ) {}
  get size() {
    return this.data.length;
  }
  list() {
    if (!this.isDirectory) throw new Error('not a directory');
    return [...this.children];
  }
  createDirectory(name: string) {
    const n = new MemSafNode(name, true, this);
    this.children.push(n);
    return n;
  }
  createFile(name: string) {
    const n = new MemSafNode(name, false, this);
    this.children.push(n);
    return n;
  }
  async write(d: Uint8Array | string) {
    this.data = typeof d === 'string' ? new TextEncoder().encode(d) : d.slice();
  }
  async bytes() {
    return this.data.slice();
  }
  async text() {
    return new TextDecoder().decode(this.data);
  }
  async readRange(o: number, l: number) {
    return this.data.slice(o, o + l);
  }
  rename(name: string) {
    if (this.parent?.children.some((c) => c !== this && c.name === name)) throw new Error('exists');
    this.name = name;
  }
  delete() {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
  }
}
