import { requireOptionalNativeModule } from 'expo';

/** A source as the native extension host describes it. Ids are 64-bit, so strings. */
export interface NativeSourceInfo {
  id: string;
  name: string;
  lang: string;
  baseUrl: string | null;
  supportsLatest: boolean;
}

export interface NativeExtension {
  pkg: string;
  name: string;
  versionName: string;
  versionCode: number;
  lib: string;
  /** 0 safe, 1 mixed, 2 NSFW. */
  contentWarning: number;
  signatures: string[];
  sources: NativeSourceInfo[];
  /** Installed on the device as its own app (e.g. by Mihon), not by rnyomi. */
  shared: boolean;
}

/** A shared extension whose signing key the user hasn't trusted yet. */
export interface NativeUntrusted {
  pkg: string;
  name: string;
  versionName: string;
  versionCode: number;
  lib: string | null;
  signature: string;
}

export interface NativeManga {
  url: string;
  title: string;
  author?: string | null;
  artist?: string | null;
  description?: string | null;
  genres?: string[];
  /** Mihon SManga status constants. */
  status?: number;
  thumbnailUrl?: string | null;
}

export interface NativeChapter {
  url: string;
  name: string;
  number: number;
  scanlator?: string | null;
  uploadDate: number;
}

export interface NativePage {
  index: number;
  url: string;
  imageUrl?: string | null;
}

/** Filters as Mihon declares them; `path` addresses the filter ("3" or "3.1" inside a group). */
export type NativeFilter =
  | { type: 'header'; name: string }
  | { type: 'separator' }
  | { type: 'text'; path: string; name: string; state: string }
  | { type: 'checkbox'; path: string; name: string; state: boolean }
  | { type: 'tristate'; path: string; name: string; state: number }
  | { type: 'select'; path: string; name: string; values: string[]; state: number }
  | { type: 'sort'; path: string; name: string; values: string[]; state: { index: number; ascending: boolean } | null }
  | { type: 'group'; path: string; name: string; children: NativeFilter[] };

export interface NativeFilterState {
  path: string;
  value: string | boolean | number | { index: number; ascending: boolean } | null;
}

/** The Kotlin module in modules/rnyomi-mihon. Rejections carry `code` (see MihonException). */
export interface RnyomiMihonModule {
  supportedLibVersions: string[];
  installed(): Promise<{
    loaded: NativeExtension[];
    failed: { pkg: string; name: string; versionName: string; error: string; shared: boolean }[];
    untrusted: NativeUntrusted[];
  }>;
  install(apkUrl: string, trustedKeys: string[], expectedPkg: string | null): Promise<NativeExtension>;
  /** True for a shared extension: the system uninstall dialog was opened instead. */
  uninstall(pkg: string): Promise<boolean>;
  /** Signing keys of the user's repos; shared extensions signed with one load. */
  setRepoKeys(keys: string[]): Promise<void>;
  /** Trusts a signing key seen on a shared extension. */
  trust(key: string): Promise<void>;
  /** Re-reads the extensions installed on the device. */
  rescan(): Promise<void>;
  popular(id: string, page: number): Promise<{ mangas: NativeManga[]; hasNextPage: boolean }>;
  latest(id: string, page: number): Promise<{ mangas: NativeManga[]; hasNextPage: boolean }>;
  search(id: string, query: string, page: number, states: NativeFilterState[]): Promise<{ mangas: NativeManga[]; hasNextPage: boolean }>;
  filters(id: string): Promise<NativeFilter[]>;
  details(id: string, manga: { url: string; title: string; thumbnailUrl?: string | null }): Promise<NativeManga>;
  chapters(id: string, manga: { url: string; title: string }): Promise<NativeChapter[]>;
  pages(id: string, chapter: { url: string; name: string }): Promise<NativePage[]>;
  /** Fetches an image through the source's client; returns a file:// URI. */
  image(id: string, pageUrl: string, imageUrl: string | null): Promise<string>;
  webUrl(id: string, mangaUrl: string): Promise<string | null>;
}

/** Null where the module isn't built in (tests, iOS, Expo Go). */
export const rnyomiMihon = (): RnyomiMihonModule | null => requireOptionalNativeModule<RnyomiMihonModule>('RnyomiMihon');
