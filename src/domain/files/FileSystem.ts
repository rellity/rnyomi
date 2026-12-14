/**
 * Minimal file-system port used by downloads and the local source. Paths are
 * absolute strings using `/`. The data layer provides an expo-file-system
 * implementation and a node:fs one for tests.
 */
export interface FileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  modifiedAt: number;
}

export interface FileSystem {
  exists(path: string): Promise<boolean>;
  stat(path: string): Promise<FileEntry | null>;
  list(dir: string): Promise<FileEntry[]>;
  mkdirp(dir: string): Promise<void>;
  writeBytes(path: string, data: Uint8Array): Promise<void>;
  writeText(path: string, text: string): Promise<void>;
  readBytes(path: string): Promise<Uint8Array>;
  /** Reads `length` bytes at `offset` (random access for ZIP central directories, LOC-05). */
  readRange(path: string, offset: number, length: number): Promise<Uint8Array>;
  readText(path: string): Promise<string>;
  /** Renames/moves a file or directory; the target must not exist. */
  move(from: string, to: string): Promise<void>;
  /** Deletes a file or a directory tree; missing paths are ignored. */
  remove(path: string): Promise<void>;
  /** Free bytes on the volume holding `path` (DL-06); null when unknown. */
  freeBytes(path: string): Promise<number | null>;
  /** A URI an image view can display for a file. */
  uri(path: string): string;
}

export const joinPath = (...parts: string[]) => parts.join('/').replace(/\/{2,}/g, '/');
export const baseName = (p: string) => p.slice(p.lastIndexOf('/') + 1);
export const dirName = (p: string) => p.slice(0, p.lastIndexOf('/'));
