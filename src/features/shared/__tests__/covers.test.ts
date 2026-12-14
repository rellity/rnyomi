import { FakeSource, FakeSourceGateway } from '../../../domain/sources/testing/FakeSource';
import { CoverResolver } from '../covers';

const flush = () => new Promise((r) => setTimeout(r, 0));

function setup() {
  const gateway = new FakeSourceGateway();
  const source = gateway.add(new FakeSource({ id: 'mihon:1' }));
  const resolver = new CoverResolver(gateway);
  const notified = jest.fn();
  resolver.subscribe(notified);
  return { gateway, source, resolver, notified };
}

// Covers are loaded the way the source asks: MangaDex's cover host answers a bare
// request with a 302 to a challenge page, so the extension's own client must fetch it.
describe('cover resolver', () => {
  it('resolves remote covers through the source and keeps the result stable', async () => {
    const { source, resolver, notified } = setup();
    const spy = jest.spyOn(source, 'getImageRequest').mockResolvedValue({ url: 'file:///cache/mihon-covers/abc' });
    expect(resolver.peek('mihon:1', 'https://c.test/1.jpg')).toBeUndefined();
    resolver.ensure('mihon:1', 'https://c.test/1.jpg');
    resolver.ensure('mihon:1', 'https://c.test/1.jpg');
    await flush();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith({ imageUrl: 'https://c.test/1.jpg' });
    expect(notified).toHaveBeenCalled();
    const first = resolver.peek('mihon:1', 'https://c.test/1.jpg');
    expect(first).toEqual({ uri: 'file:///cache/mihon-covers/abc' });
    expect(resolver.peek('mihon:1', 'https://c.test/1.jpg')).toBe(first);
  });

  it('passes the source headers to the image', async () => {
    const { source, resolver } = setup();
    jest.spyOn(source, 'getImageRequest').mockResolvedValue({ url: 'https://c.test/1.jpg', headers: { Referer: 'https://fake.test/' } });
    resolver.ensure('mihon:1', 'https://c.test/1.jpg');
    await flush();
    expect(resolver.peek('mihon:1', 'https://c.test/1.jpg')).toEqual({ uri: 'https://c.test/1.jpg', headers: { Referer: 'https://fake.test/' } });
  });

  it('falls back to the bare URL when the source fails or is missing', async () => {
    const { source, resolver } = setup();
    jest.spyOn(source, 'getImageRequest').mockRejectedValue(new Error('HTTP_403'));
    resolver.ensure('mihon:1', 'https://c.test/1.jpg');
    resolver.ensure('gone', 'https://c.test/2.jpg');
    await flush();
    expect(resolver.peek('mihon:1', 'https://c.test/1.jpg')).toEqual({ uri: 'https://c.test/1.jpg' });
    expect(resolver.peek('gone', 'https://c.test/2.jpg')).toEqual({ uri: 'https://c.test/2.jpg' });
  });

  it('shows covers already on the device without asking the source', () => {
    const { source, resolver } = setup();
    const spy = jest.spyOn(source, 'getImageRequest');
    expect(resolver.peek('mihon:1', 'file:///covers/a.jpg')).toEqual({ uri: 'file:///covers/a.jpg' });
    expect(resolver.peek('local', '/storage/x/cover.jpg')).toEqual({ uri: '/storage/x/cover.jpg' });
    resolver.ensure('mihon:1', 'file:///covers/a.jpg');
    expect(spy).not.toHaveBeenCalled();
    expect(resolver.peek('mihon:1', null)).toBeUndefined();
  });

  it('limits how many covers are fetched at once', async () => {
    const { source, resolver } = setup();
    let running = 0;
    let peak = 0;
    jest.spyOn(source, 'getImageRequest').mockImplementation(async (p) => {
      peak = Math.max(peak, ++running);
      await flush();
      running--;
      return { url: p.imageUrl };
    });
    for (let i = 0; i < 20; i++) resolver.ensure('mihon:1', `https://c.test/${i}.jpg`);
    for (let i = 0; i < 10; i++) await flush();
    expect(peak).toBeLessThanOrEqual(6);
    expect(resolver.peek('mihon:1', 'https://c.test/0.jpg')).toEqual({ uri: 'https://c.test/0.jpg' });
    expect(resolver.peek('mihon:1', 'https://c.test/19.jpg')).toEqual({ uri: 'https://c.test/19.jpg' });
  });
});
