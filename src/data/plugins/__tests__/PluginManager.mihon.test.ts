/**
 * @jest-environment node
 */
import { gzipSync } from 'fflate';

import { extension, KEY, source, store } from '../../../domain/plugins/testing/mihonStore';
import { InstallError } from '../../../domain/plugins/types';
import { initDatabase } from '../../db/openDatabase';
import { openNodeDriver } from '../../db/testing/nodeDriver';
import type { NativeExtension } from '../../mihon/MihonNative';
import { FakeMihonNative } from '../../mihon/testing/FakeMihonNative';
import { SourceGatewayImpl } from '../../sources/SourceGatewayImpl';
import { MemoryBundleStore } from '../BundleStore';
import { HttpClient } from '../host/http';
import { PluginHost } from '../PluginHost';
import { PluginManager } from '../PluginManager';
import { MemorySecretStore } from '../secrets';

const PKG = 'eu.kanade.tachiyomi.extension.en.alpha';
const ID = `mihon:${PKG}`;
const REPO_JSON = 'https://repo.test/repo.json';

const indexPb = gzipSync(
  store([
    extension({ name: 'Alpha', pkg: PKG, sources: [source(9124545289113350724n, 'Alpha', 'en', 'https://alpha.test')] }),
    extension({ name: 'Old', pkg: 'p.old', lib: '1.4', sources: [source(3n, 'Old', 'en', '')] }),
  ]),
);

const loaded = (over: Partial<NativeExtension> = {}): NativeExtension => ({
  pkg: PKG,
  name: 'Alpha',
  versionName: '1.6.1',
  versionCode: 106001,
  lib: '1.6',
  contentWarning: 0,
  signatures: [KEY],
  sources: [{ id: '9124545289113350724', name: 'Alpha', lang: 'en', baseUrl: 'https://alpha.test', supportsLatest: true }],
  shared: false,
  ...over,
});

function setup(withNative = true) {
  const db = initDatabase(openNodeDriver());
  const docs = new Map<string, Uint8Array | string>([
    [REPO_JSON, JSON.stringify({ index_v2: 'https://repo.test/index.pb', meta: { name: 'Test repo', signingKeyFingerprint: KEY } })],
    ['https://repo.test/index.pb', indexPb],
  ]);
  const fetched: string[] = [];
  const fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    fetched.push(url);
    const body = docs.get(url);
    if (body === undefined) return new Response('nope', { status: 404 });
    return new Response(body as BodyInit, { status: 200 });
  }) as typeof globalThis.fetch;
  const bundles = new MemoryBundleStore();
  const http = new HttpClient({ fetch, allowPrivateNetwork: false, userAgent: () => 't' });
  const host = new PluginHost({ db, http, bundles, hostVersion: '0.1.0', locale: () => 'en', secrets: new MemorySecretStore() });
  const native = new FakeMihonNative();
  const manager = new PluginManager({
    db, host, bundles, fetch, hostVersion: '0.1.0', allowLocalHttp: false, refreshHours: () => 24, mihon: withNative ? native : null,
  });
  const sources = new SourceGatewayImpl(db, host, (cb) => manager.subscribe(cb), Date.now, () => (withNative ? native : null));
  return { db, docs, fetched, native, manager, sources };
}

describe('@req MHN-01 Mihon repos', () => {
  it('adds a repo.json and follows index_v2', async () => {
    const { manager, fetched } = setup();
    const repo = await manager.addRepo(REPO_JSON);
    expect(repo.name).toBe('Test repo');
    expect(fetched).toEqual([REPO_JSON, 'https://repo.test/index.pb']);
    const rows = manager.getCatalog().rows;
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'available', listing: expect.objectContaining({ id: ID, name: 'Alpha' }) }),
        expect.objectContaining({ kind: 'incompatible', reason: 'api_version', listing: expect.objectContaining({ id: 'mihon:p.old' }) }),
      ]),
    );
  });

  it('accepts the index.pb URL directly', async () => {
    const { manager } = setup();
    expect((await manager.addRepo('https://repo.test/index.pb')).name).toBe('Test Store');
  });
});

describe('@req MHN-02 install, uninstall, startup check', () => {
  it('installs through the native host with the repo key and saves its sources', async () => {
    const { manager, native, db, sources } = setup();
    await manager.addRepo(REPO_JSON);
    native.nextInstall = loaded();
    await manager.install(ID);
    expect(native.calls.find((c) => c.fn === 'install')).toEqual({
      fn: 'install',
      args: [expect.stringContaining(`${PKG}.apk`), [KEY], PKG],
    });
    expect(db.get('SELECT version, apiVersion, sha256, status FROM plugin WHERE id = ?', [ID])).toEqual({ version: '1.6.1', apiVersion: '1.6', sha256: KEY, status: 'ok' });
    const sid = `${ID}/9124545289113350724`;
    expect(sources.info(sid)).toMatchObject({ name: 'Alpha', lang: 'en', supportsLatest: true, available: true });
    // The source carries its extension's icon from the repo listing.
    expect(sources.info(sid)?.iconUrl).toBe(`https://example.test/icon/${PKG}.png`);
    // MHN-03: the gateway hands out a Mihon source for it.
    expect((await sources.get(sid).getPopular(1)).items[0]!.title).toBe('One');
  });

  it('maps native failures to install errors and saves nothing', async () => {
    const { manager, native, db } = setup();
    await manager.addRepo(REPO_JSON);
    native.nextInstall = { code: 'signature', message: 'wrong key' };
    await expect(manager.install(ID)).rejects.toEqual(new InstallError('signature', 'wrong key'));
    native.nextInstall = { code: 'something', message: 'odd' };
    await expect(manager.install(ID)).rejects.toMatchObject({ reason: 'load' });
    expect(db.get('SELECT id FROM plugin')).toBeUndefined();
  });

  it('uninstalls the APK and keeps the source rows as missing', async () => {
    const { manager, native, db } = setup();
    await manager.addRepo(REPO_JSON);
    native.nextInstall = loaded();
    await manager.install(ID);
    await manager.uninstall(ID);
    expect(native.calls.at(-1)).toEqual({ fn: 'uninstall', args: [PKG] });
    expect(db.get('SELECT pluginId FROM source WHERE id = ?', [`${ID}/9124545289113350724`])).toEqual({ pluginId: null });
  });

  it('marks extensions the host cannot load as failed at startup', async () => {
    const first = setup();
    await first.manager.addRepo(REPO_JSON);
    first.native.nextInstall = loaded();
    await first.manager.install(ID);
    first.native.extensions.clear();
    const again = new PluginManager({
      db: first.db,
      host: (first.manager as unknown as { o: { host: PluginHost } }).o.host,
      bundles: new MemoryBundleStore(),
      fetch: globalThis.fetch,
      hostVersion: '0.1.0',
      allowLocalHttp: false,
      refreshHours: () => 24,
      mihon: first.native,
    });
    await again.ready;
    expect(first.db.get('SELECT status FROM plugin WHERE id = ?', [ID])).toEqual({ status: 'load_failed' });
    first.native.extensions.set(PKG, loaded());
    const third = new PluginManager({ ...(again as unknown as { o: ConstructorParameters<typeof PluginManager>[0] }).o });
    await third.ready;
    expect(first.db.get('SELECT status FROM plugin WHERE id = ?', [ID])).toEqual({ status: 'ok' });
  });

  it("shows an extension's settings with their values, and saves changes through it (MHN-07)", async () => {
    const { manager, native } = setup();
    await manager.addRepo(REPO_JSON);
    native.nextInstall = loaded();
    await manager.install(ID);
    const sid = `${ID}/9124545289113350724`;
    native.prefs['9124545289113350724'] = [
      { type: 'switch', key: 'hd', title: 'HD images', summary: 'Bigger downloads', value: true },
      { type: 'list', key: 'mirror', title: 'Mirror', value: 'b', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] },
      { type: 'multi', key: 'langs', title: 'Languages', value: ['en'], options: [{ value: 'en', label: 'English' }, { value: 'fr', label: 'French' }] },
      { type: 'text', key: 'token', title: 'Token', value: '' },
      { type: 'preference', key: 'about', title: 'About', value: null },
    ];
    const defs = await manager.getPreferences(sid);
    expect(defs.map((d) => [d.type, d.key])).toEqual([
      ['switch', 'hd'],
      ['list', 'mirror'],
      ['multi', 'langs'],
      ['text', 'token'],
    ]);
    expect(defs[0]).toMatchObject({ summary: 'Bigger downloads' });
    expect(manager.getPreferenceValues(sid)).toEqual({ hd: true, mirror: 'b', langs: ['en'], token: '' });

    await expect(manager.setPreference(sid, 'langs', ['en', 'fr'])).resolves.toBe(true);
    expect(native.calls.find((c) => c.fn === 'setPreference')).toEqual({ fn: 'setPreference', args: ['9124545289113350724', 'langs', ['en', 'fr']] });
    expect(manager.getPreferenceValues(sid).langs).toEqual(['en', 'fr']);

    // The extension's change listener refused it: the old value stays.
    native.refuse.add('mirror');
    await expect(manager.setPreference(sid, 'mirror', 'a')).resolves.toBe(false);
    expect(manager.getPreferenceValues(sid).mirror).toBe('b');
    // A setting that went away fails with its code, and the value is restored.
    await expect(manager.setPreference(sid, 'gone', 1)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('@req MHN-09 extensions installed on the device', () => {
  it('loads every extension installed on the device, whatever its key, and links it to a repo listing it', async () => {
    const { manager, native, db, sources } = setup();
    native.device.set(PKG, loaded({ versionName: '1.6.9' }));
    native.device.set('p.other', loaded({ pkg: 'p.other', name: 'Other', signatures: ['ab'.repeat(32)], sources: [{ id: '5', name: 'Other', lang: 'all', baseUrl: null, supportsLatest: false }] }));
    await manager.ready;
    expect(db.get('SELECT repoId, version, bundlePath, status FROM plugin WHERE id = ?', [ID])).toEqual({ repoId: null, version: '1.6.9', bundlePath: 'shared', status: 'ok' });
    expect(db.get('SELECT repoId, lang, status FROM plugin WHERE id = ?', ['mihon:p.other'])).toEqual({ repoId: null, lang: 'multi', status: 'ok' });
    expect(manager.getCatalog().rows.every((r) => r.kind === 'installed')).toBe(true);
    expect(sources.info(`${ID}/9124545289113350724`)).toMatchObject({ available: true });
    // Adding the repo that lists it links it, so updates show.
    await manager.addRepo(REPO_JSON);
    expect(db.get('SELECT repoId FROM plugin WHERE id = ?', [ID])).toEqual({ repoId: 1 });
  });

  it('asks Android to uninstall a shared extension and drops it once it is gone', async () => {
    const { manager, native, db } = setup();
    native.device.set(PKG, loaded());
    await manager.ready;
    await manager.uninstall(ID);
    expect(native.calls.at(-1)).toEqual({ fn: 'uninstall', args: [PKG] });
    // The user may cancel the system dialog: the row stays until the app is really gone.
    expect(db.get('SELECT status FROM plugin WHERE id = ?', [ID])).toEqual({ status: 'ok' });
    native.device.delete(PKG);
    await manager.refreshRepos(true);
    expect(native.calls.at(-1)).toEqual({ fn: 'rescan', args: [] });
    expect(db.get('SELECT id FROM plugin WHERE id = ?', [ID])).toBeUndefined();
    expect(db.get('SELECT pluginId FROM source WHERE id = ?', [`${ID}/9124545289113350724`])).toEqual({ pluginId: null });
  });
});

describe('@req MHN-08 without the native module', () => {
  it('lists Mihon extensions as unsupported and refuses to install', async () => {
    const { manager, sources, db } = setup(false);
    await manager.addRepo(REPO_JSON);
    expect(manager.getCatalog().rows).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'incompatible', reason: 'mihon_unavailable' })]));
    await expect(manager.install(ID)).rejects.toMatchObject({ reason: 'unavailable' });
    db.run("INSERT INTO plugin (id, name, version, apiVersion, lang, sha256, bundlePath, installedAt) VALUES (?, 'A', '1', '1.6', 'en', 'x', 'x', 0)", [ID]);
    db.run("INSERT INTO source (id, pluginId, name, lang) VALUES (?, ?, 'A', 'en')", [`${ID}/1`, ID]);
    const again = new PluginManager({ ...(manager as unknown as { o: ConstructorParameters<typeof PluginManager>[0] }).o });
    await again.ready;
    expect(db.get('SELECT status FROM plugin WHERE id = ?', [ID])).toEqual({ status: 'incompatible' });
    db.run("UPDATE plugin SET status = 'ok'");
    expect(() => new SourceGatewayImpl(db, (manager as unknown as { o: { host: PluginHost } }).o.host, () => () => undefined).get(`${ID}/1`)).toThrow(
      expect.objectContaining({ code: 'SOURCE_MISSING' }),
    );
    void sources;
  });
});
