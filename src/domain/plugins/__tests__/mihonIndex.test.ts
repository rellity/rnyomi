/**
 * @jest-environment node
 */
import { gzipSync } from 'fflate';

import { legacyEntriesToIndex, legacyLang, mihonPluginId, parseMihonDocument } from '../mihonIndex';
import { RepoValidationError } from '../types';

import { extension, KEY, source, store } from '../testing/mihonStore';

const enc = new TextEncoder();

const BIG_ID = 9124545289113350724n; // beyond 2^53: must survive as a string
const fixture = store([
  extension({ name: 'Alpha', pkg: 'eu.kanade.tachiyomi.extension.en.alpha', sources: [source(BIG_ID, 'Alpha', 'en', 'https://alpha.test')] }),
  extension({
    name: 'Beta',
    pkg: 'eu.kanade.tachiyomi.extension.all.beta',
    cw: 3,
    sources: [source(1n, 'Beta', 'es', 'https://beta.test'), source(2n, 'Beta', 'mul', 'https://beta.test')],
  }),
  extension({ name: 'Old', pkg: 'eu.kanade.tachiyomi.extension.en.old', lib: '1.4', sources: [source(3n, 'Old', 'en', '')] }),
]);

describe('@req MHN-01 Mihon repo documents', () => {
  it('decodes a gzipped protobuf store with 64-bit source ids', () => {
    const d = parseMihonDocument(gzipSync(fixture));
    expect(d.type).toBe('store');
    if (d.type !== 'store') return;
    expect(d.signingKey).toBe(KEY);
    expect(d.index.name).toBe('Test Store');
    const [alpha, beta, old] = d.index.plugins;
    expect(alpha).toMatchObject({
      id: mihonPluginId('eu.kanade.tachiyomi.extension.en.alpha'),
      name: 'Alpha',
      version: '1.6.1',
      apiVersion: '1.6',
      lang: 'en',
      nsfw: false,
      bundleUrl: 'https://example.test/apk/eu.kanade.tachiyomi.extension.en.alpha.apk',
      sha256: KEY,
      sources: [{ key: BIG_ID.toString(), name: 'Alpha', lang: 'en' }],
      mihon: { pkg: 'eu.kanade.tachiyomi.extension.en.alpha', versionCode: 106001, signingKey: KEY, contentWarning: 'safe' },
    });
    expect(beta).toMatchObject({ lang: 'multi', nsfw: true, mihon: expect.objectContaining({ contentWarning: 'nsfw' }) });
    expect(beta!.sources.map((s) => s.lang)).toEqual(['es', 'multi']);
    expect(old!.apiVersion).toBe('1.4');
  });

  it('decodes an uncompressed protobuf store', () => {
    const d = parseMihonDocument(fixture);
    expect(d.type === 'store' && d.index.plugins).toHaveLength(3);
  });

  it('reads repo.json with and without index_v2', () => {
    const v2 = parseMihonDocument(enc.encode(JSON.stringify({ index_v2: 'https://x.test/index.pb', meta: { name: 'K', signingKeyFingerprint: KEY.toUpperCase() } })));
    expect(v2).toEqual({ type: 'repoJson', name: 'K', signingKey: KEY, indexV2: 'https://x.test/index.pb' });
    const legacy = parseMihonDocument(enc.encode(JSON.stringify({ meta: { name: 'L', signingKeyFingerprint: KEY } })));
    expect(legacy).toEqual({ type: 'repoJson', name: 'L', signingKey: KEY, indexV2: null });
  });

  it('reads the JSON form of a store', () => {
    const doc = {
      name: 'J',
      signingKey: KEY,
      extensionList: {
        extensions: [
          {
            name: 'Gamma',
            packageName: 'p.gamma',
            resources: { apkUrl: 'https://x.test/g.apk', iconUrl: '' },
            extensionLib: '1.6',
            versionCode: 2,
            versionName: '1.6.2',
            contentWarning: 'CONTENT_WARNING_MIXED',
            sources: [{ id: '42', name: 'Gamma', language: 'und', homeUrl: 'https://g.test' }],
          },
        ],
      },
    };
    const d = parseMihonDocument(enc.encode(JSON.stringify(doc)));
    expect(d.type === 'store' && d.index.plugins[0]).toMatchObject({ id: 'mihon:p.gamma', lang: 'other', iconUrl: null, mihon: { contentWarning: 'mixed' } });
  });

  it('turns a legacy index.min.json into listings', () => {
    const list = parseMihonDocument(enc.encode(JSON.stringify([{ name: 'Tachiyomi: Delta', pkg: 'p.delta', apk: 'd.apk', lang: 'en', code: 5, version: '1.4.5', nsfw: 1, sources: [{ id: 7, lang: 'en', name: 'Delta', baseUrl: 'https://d.test' }] }])));
    expect(list.type).toBe('legacyList');
    if (list.type !== 'legacyList') return;
    const index = legacyEntriesToIndex(list.entries, 'https://r.test', 'R', KEY);
    expect(index.plugins[0]).toMatchObject({ id: 'mihon:p.delta', name: 'Delta', apiVersion: '1.4', nsfw: true, bundleUrl: 'https://r.test/apk/d.apk', iconUrl: 'https://r.test/icon/p.delta.png', sources: [{ key: '7' }] });
  });

  it('leaves rnyomi plugin indexes alone', () => {
    expect(parseMihonDocument(enc.encode('{"formatVersion":1,"plugins":[]}'))).toEqual({ type: 'notMihon' });
    expect(parseMihonDocument(enc.encode('{"something":"else"}'))).toEqual({ type: 'notMihon' });
  });

  it('rejects garbage', () => {
    expect(() => parseMihonDocument(new Uint8Array([0x08, 0xff]))).toThrow(RepoValidationError);
    expect(() => parseMihonDocument(new Uint8Array([0x1f, 0x8b, 0, 1, 2]))).toThrow(RepoValidationError);
  });

  it('maps Mihon language codes', () => {
    expect(['mul', 'all', 'und', '', 'pt-BR'].map(legacyLang)).toEqual(['multi', 'multi', 'other', 'other', 'pt-BR']);
  });
});
