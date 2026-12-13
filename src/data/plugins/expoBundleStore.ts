import { Directory, File, Paths } from 'expo-file-system';

import type { BundleStore } from './BundleStore';

/** BundleStore backed by `<documents>/plugins/`. */
export class ExpoBundleStore implements BundleStore {
  private readonly root = new Directory(Paths.document, 'plugins');

  private file(path: string): File {
    return new File(this.root, ...path.split('/'));
  }

  async write(path: string, text: string): Promise<void> {
    const parts = path.split('/');
    const dir = new Directory(this.root, ...parts.slice(0, -1));
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    const f = new File(dir, parts[parts.length - 1]!);
    if (f.exists) f.delete();
    f.create();
    f.write(text);
  }

  async read(path: string): Promise<string | null> {
    const f = this.file(path);
    return f.exists ? f.text() : null;
  }

  async remove(path: string): Promise<void> {
    const parts = path.split('/');
    const asDir = new Directory(this.root, ...parts);
    if (asDir.exists) {
      asDir.delete();
      return;
    }
    const f = this.file(path);
    if (f.exists) f.delete();
  }
}
