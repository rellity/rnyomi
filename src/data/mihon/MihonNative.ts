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
  }>;
  install(apkUrl: string, trustedKeys: string[], expectedPkg: string | null): Promise<NativeExtension>;
  /** True for a shared extension: the system uninstall dialog was opened instead. */
  uninstall(pkg: string): Promise<boolean>;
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
  image(id: string, pageUrl: string, imageUrl: string | null, index: number, progressKey?: string | null): Promise<string>;
  /** `onImageProgress` fires while `image` downloads, for calls given a progress key. */
  addListener?(event: 'onImageProgress', listener: (e: { key: string; progress: number }) => void): { remove(): void };
  /** Fetches a cover with a plain GET on the source's client and headers; returns a file:// URI. */
  cover(id: string, url: string): Promise<string>;
  webUrl(id: string, mangaUrl: string): Promise<string | null>;
  /** MHN-07: the extension's settings with their current values. */
  preferences?(id: string): Promise<NativePreference[]>;
  /** False when the extension's change listener refused the value. */
  setPreference?(id: string, key: string, value: unknown): Promise<boolean>;
}

export interface NativePreference {
  type: string;
  key: string;
  title: string;
  summary?: string | null;
  enabled?: boolean;
  value: unknown;
  options?: { value: string; label: string }[];
}

/** Null where the module isn't built in (tests, iOS, Expo Go). */
export const rnyomiMihon = (): RnyomiMihonModule | null => requireOptionalNativeModule<RnyomiMihonModule>('RnyomiMihon');
