/** Storage for plugin bundles under app-private `files/plugins/` (spec 03 file layout). */
export interface BundleStore {
  /** Writes text to a path relative to the plugins root, creating folders. */
  write(path: string, text: string): Promise<void>;
  /** Returns the text at `path`, or null if missing. */
  read(path: string): Promise<string | null>;
  /** Deletes a file or folder recursively; missing paths are ignored. */
  remove(path: string): Promise<void>;
}

/** In-memory store for tests. */
export class MemoryBundleStore implements BundleStore {
  readonly files = new Map<string, string>();

  async write(path: string, text: string): Promise<void> {
    this.files.set(path, text);
  }

  async read(path: string): Promise<string | null> {
    return this.files.get(path) ?? null;
  }

  async remove(path: string): Promise<void> {
    for (const k of [...this.files.keys()]) if (k === path || k.startsWith(`${path}/`)) this.files.delete(k);
  }
}

export const bundlePath = (pluginId: string, version: string) => `${pluginId}/${version}/bundle.js`;
export const pluginDir = (pluginId: string) => pluginId;
export const versionDir = (pluginId: string, version: string) => `${pluginId}/${version}`;
