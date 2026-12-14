/** Minimal stand-ins for expo-file-system's Directory/File, for the SAF adapter test. */
export class File {
  offset = 0;
  closed = false;
  renamed: string | null = null;
  deleted = false;
  written: unknown = null;
  constructor(
    public uri: string,
    public name: string,
    public data: Uint8Array = new Uint8Array([1, 2, 3, 4, 5]),
  ) {}
  get size() {
    return this.data.length;
  }
  modificationTime = 7;
  write(d: unknown) {
    this.written = d;
  }
  async bytes() {
    return this.data;
  }
  async text() {
    return 'txt';
  }
  open() {
    const f = this as File;
    return {
      set offset(o: number) {
        f.offset = o;
      },
      readBytes: async (n: number) => f.data.slice(f.offset, f.offset + n),
      close: () => {
        f.closed = true;
      },
    };
  }
  rename(n: string) {
    this.renamed = n;
  }
  delete() {
    this.deleted = true;
  }
}
export class Directory {
  static picked: { uri: string } | null | Error = null;
  children: (Directory | File)[] = [];
  constructor(
    public uri: string,
    public name = 'root',
  ) {}
  list() {
    return this.children;
  }
  createDirectory(n: string) {
    const d = new Directory(`${this.uri}/${n}`, n);
    this.children.push(d);
    return d;
  }
  createFile(n: string, mime: string) {
    const f = new File(`${this.uri}/${n}`, n);
    (f as unknown as { mime: string }).mime = mime;
    this.children.push(f);
    return f;
  }
  rename() {}
  delete() {}
  static async pickDirectoryAsync() {
    if (Directory.picked instanceof Error) throw Directory.picked;
    return Directory.picked;
  }
}
