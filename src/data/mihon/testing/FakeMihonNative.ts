import type { NativeExtension, NativeFilter, NativeUntrusted, RnyomiMihonModule } from '../MihonNative';

/** In-memory stand-in for the Kotlin module, for tests. */
export class FakeMihonNative implements RnyomiMihonModule {
  supportedLibVersions = ['1.6'];
  calls: { fn: string; args: unknown[] }[] = [];
  extensions = new Map<string, NativeExtension>();
  failed: { pkg: string; name: string; versionName: string; error: string; shared: boolean }[] = [];
  /** Extensions installed on the device as apps (shared); they load when their key is trusted. */
  device = new Map<string, NativeExtension>();
  repoKeys: string[] = [];
  userKeys: string[] = [];
  /** Next install result (or error, with `code`). */
  nextInstall: NativeExtension | { code: string; message: string } | null = null;
  filterList: NativeFilter[] = [];
  error: { code: string; message: string } | null = null;

  private rec(fn: string, ...args: unknown[]) {
    this.calls.push({ fn, args });
    if (this.error) {
      const e = Object.assign(new Error(this.error.message), { code: this.error.code });
      throw e;
    }
  }

  async installed() {
    const trusted = new Set([...this.repoKeys, ...this.userKeys]);
    const loaded = [...this.extensions.values()];
    const untrusted: NativeUntrusted[] = [];
    for (const e of this.device.values()) {
      if (this.extensions.has(e.pkg)) continue;
      if (e.signatures.some((k) => trusted.has(k))) loaded.push({ ...e, shared: true });
      else untrusted.push({ pkg: e.pkg, name: e.name, versionName: e.versionName, versionCode: e.versionCode, lib: e.lib, signature: e.signatures[0] ?? '' });
    }
    return { loaded, failed: this.failed, untrusted };
  }

  async setRepoKeys(keys: string[]) {
    this.calls.push({ fn: 'setRepoKeys', args: [keys] });
    this.repoKeys = keys;
  }

  async trust(key: string) {
    this.calls.push({ fn: 'trust', args: [key] });
    this.userKeys.push(key);
  }

  async rescan() {
    this.calls.push({ fn: 'rescan', args: [] });
  }

  async install(apkUrl: string, trustedKeys: string[], expectedPkg: string | null) {
    this.calls.push({ fn: 'install', args: [apkUrl, trustedKeys, expectedPkg] });
    const r = this.nextInstall;
    if (!r) throw Object.assign(new Error('no fixture'), { code: 'download' });
    if ('code' in r) throw Object.assign(new Error(r.message), { code: r.code });
    this.extensions.set(r.pkg, r);
    return r;
  }

  async uninstall(pkg: string) {
    this.calls.push({ fn: 'uninstall', args: [pkg] });
    if (this.extensions.delete(pkg)) return false;
    return this.device.has(pkg);
  }

  async popular(id: string, page: number) {
    this.rec('popular', id, page);
    return { mangas: [{ url: '/m/1', title: 'One', thumbnailUrl: 'https://c.test/1.jpg' }, { url: '', title: 'skip' }], hasNextPage: page < 2 };
  }

  async latest(id: string, page: number) {
    this.rec('latest', id, page);
    return { mangas: [{ url: '/m/2', title: 'Two' }], hasNextPage: false };
  }

  async search(id: string, query: string, page: number, states: unknown[]) {
    this.rec('search', id, query, page, states);
    return { mangas: [], hasNextPage: false };
  }

  async filters(id: string) {
    this.rec('filters', id);
    return this.filterList;
  }

  async details(id: string, manga: { url: string; title: string }) {
    this.rec('details', id, manga);
    return { url: manga.url, title: 'One', author: 'A', artist: null, description: 'D', genres: ['x', 'y'], status: 6, thumbnailUrl: 'https://c.test/1.jpg' };
  }

  async chapters(id: string, manga: { url: string; title: string }) {
    this.rec('chapters', id, manga);
    return [
      { url: '/c/2', name: 'Ch 2', number: 2, scanlator: 'G', uploadDate: 1700000000000 },
      { url: '/c/1', name: 'Ch 1', number: -1, scanlator: null, uploadDate: 0 },
    ];
  }

  async pages(id: string, chapter: { url: string; name: string }) {
    this.rec('pages', id, chapter);
    return [
      { index: 0, url: '/p/1', imageUrl: 'https://i.test/1.jpg' },
      { index: 1, url: '/p/2', imageUrl: null },
    ];
  }

  async image(id: string, pageUrl: string, imageUrl: string | null) {
    this.rec('image', id, pageUrl, imageUrl);
    return `file:///cache/mihon-images/${encodeURIComponent(`${pageUrl}|${imageUrl ?? ''}`)}`;
  }

  async webUrl(id: string, mangaUrl: string) {
    this.rec('webUrl', id, mangaUrl);
    return `https://site.test${mangaUrl}`;
  }
}
