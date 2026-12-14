import { openSafTree, pickSafFolder } from '../expoSaf';
import { safRoot } from '../safFileSystem';

// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock('expo-file-system', () => require('../testing/fakeExpoFileSystem'));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { Directory } = require('expo-file-system') as { Directory: { picked: unknown } };

describe('expo SAF adapter', () => {
  it('wraps directories and files; reads byte ranges and closes the handle', async () => {
    const root = openSafTree('content://tree/x');
    expect(root.isDirectory).toBe(true);
    const dir = root.createDirectory('Series');
    const file = dir.createFile('001.cbz');
    expect(file.isDirectory).toBe(false);
    expect(file.size).toBe(5);
    expect(file.modifiedAt).toBe(7);
    expect(root.list().map((n) => n.name)).toEqual(['Series']);
    expect(dir.list()[0]!.name).toBe('001.cbz');
    expect(Array.from(await file.readRange(1, 2))).toEqual([2, 3]);
    expect(await file.text()).toBe('txt');
    expect((await file.bytes()).length).toBe(5);
    await file.write(new Uint8Array([9]));
    await file.rename('002.cbz');
    await file.delete();
    expect(file.list()).toEqual([]);
    expect(() => file.createFile('x')).toThrow();
    expect(() => file.createDirectory('x')).toThrow();
    await expect(dir.bytes()).rejects.toThrow('directory');
    await expect(dir.text()).rejects.toThrow('directory');
    await expect(dir.write(new Uint8Array())).rejects.toThrow('directory');
    await expect(dir.readRange(0, 1)).rejects.toThrow('directory');
  });

  it('picker returns a saf: root, or null when cancelled or failed', async () => {
    Directory.picked = { uri: 'content://tree/picked' };
    expect(await pickSafFolder()).toBe(safRoot('content://tree/picked'));
    Directory.picked = null;
    expect(await pickSafFolder()).toBeNull();
    Directory.picked = new Error('cancelled');
    expect(await pickSafFolder()).toBeNull();
  });
});
