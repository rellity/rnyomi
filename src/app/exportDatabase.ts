import { Directory, File } from 'expo-file-system';

const toUri = (path: string) => (path.startsWith('/') ? `file://${path}` : path);

/**
 * Copies the database file into a folder the user picks through the system
 * folder picker (for example Downloads). Returns the file name written, or
 * null if the user cancelled. The database must be closed or checkpointed first.
 */
export async function exportDatabase(dbPath: string, now = new Date()): Promise<string | null> {
  let target: Directory;
  try {
    target = await Directory.pickDirectoryAsync();
  } catch {
    return null; // picker dismissed
  }
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const name = `rnyomi-${stamp}.db`;
  const out = target.createFile(name, 'application/octet-stream');
  await out.write(new File(toUri(dbPath)).bytesSync());
  return name;
}
