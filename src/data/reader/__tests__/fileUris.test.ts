/**
 * @jest-environment node
 */
import { SourceError } from '../../../domain/sources/errors';
import { withFileUris } from '../PageImagePipeline';

describe('@req MHN-05 file:// image requests', () => {
  it('reads file URIs from disk and passes other requests through', async () => {
    const reads: string[] = [];
    const fs = { readBytes: async (p: string) => (reads.push(p), new Uint8Array([1, 2])) };
    const inner = jest.fn(async () => new Uint8Array([9]));
    const f = withFileUris(fs, inner);
    expect(await f({ url: 'file:///data/cache/mihon-images/a%20b' })).toEqual(new Uint8Array([1, 2]));
    expect(reads).toEqual(['/data/cache/mihon-images/a b']);
    expect(await f({ url: 'https://x.test/1.jpg' })).toEqual(new Uint8Array([9]));
    expect(inner).toHaveBeenCalledTimes(1);
  });

  it('reports a missing file as a network error', async () => {
    const f = withFileUris({ readBytes: () => Promise.reject(new Error('gone')) }, jest.fn());
    await expect(f({ url: 'file:///x' })).rejects.toEqual(new SourceError('NETWORK', 'gone'));
  });
});
