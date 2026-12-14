/** SafNode over expo-file-system's Directory/File (which accept SAF content URIs on Android). */
import { Directory, File } from 'expo-file-system';

import { safRoot, type SafNode } from './safFileSystem';

const OCTET = 'application/octet-stream';

function wrap(e: Directory | File): SafNode {
  if (e instanceof Directory) {
    return {
      name: e.name,
      uri: e.uri,
      isDirectory: true,
      size: 0,
      modifiedAt: 0,
      list: () => e.list().map(wrap),
      createDirectory: (name) => wrap(e.createDirectory(name)),
      createFile: (name) => wrap(e.createFile(name, OCTET)),
      write: () => Promise.reject(new Error('directory')),
      bytes: () => Promise.reject(new Error('directory')),
      text: () => Promise.reject(new Error('directory')),
      readRange: () => Promise.reject(new Error('directory')),
      rename: (name) => e.rename(name),
      delete: () => e.delete(),
    };
  }
  return {
    name: e.name,
    uri: e.uri,
    isDirectory: false,
    size: e.size ?? 0,
    modifiedAt: e.modificationTime ?? 0,
    list: () => [],
    createDirectory: () => {
      throw new Error('file');
    },
    createFile: () => {
      throw new Error('file');
    },
    write: (data) => e.write(data),
    bytes: () => e.bytes(),
    text: () => e.text(),
    readRange: async (offset, length) => {
      const h = e.open();
      try {
        h.offset = offset;
        return await h.readBytes(length);
      } finally {
        h.close();
      }
    },
    rename: (name) => e.rename(name),
    delete: () => e.delete(),
  };
}

export const openSafTree = (treeUri: string): SafNode => wrap(new Directory(treeUri));

/** Shows the system folder picker; returns a `saf:` root path, or null if cancelled. */
export async function pickSafFolder(): Promise<string | null> {
  try {
    const d = await Directory.pickDirectoryAsync();
    return d?.uri ? safRoot(d.uri) : null;
  } catch {
    return null; // cancelled
  }
}
