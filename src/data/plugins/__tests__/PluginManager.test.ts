/**
 * @jest-environment node
 */
import { InstallError } from '../../../domain/plugins/types';
import { migrate } from '../../db/migrate';
import { migrations } from '../../db/migrations';
import { initDatabase } from '../../db/openDatabase';
import { DEFAULT_REPO_URL } from '../../../domain/plugins/defaultRepo';
import { openNodeDriver } from '../../db/testing/nodeDriver';
import { MemoryBundleStore } from '../BundleStore';
import { HttpClient } from '../host/http';
import { PluginHost } from '../PluginHost';
import { PluginManager } from '../PluginManager';
import { MemorySecretStore, SECRET_MARKER } from '../secrets';
import { createMockSite, exampleBundle, PLUGIN_ID, REPO, REPO_INDEX_URL, sha256Hex, SOURCE_ID } from '../testing/mockSite';

jest.setTimeout(30_000);

function setup() {
  const db = initDatabase(openNodeDriver());
  const secrets = new MemorySecretStore();
  const site = createMockSite();
  const bundles = new MemoryBundleStore();
  const http = new HttpClient({ fetch: site.fetch, allowPrivateNetwork: false, userAgent: () => 'rnyomi-test' });
  const host = new PluginHost({ db, http, bundles, hostVersion: '0.1.0', locale: () => 'en', secrets });
  const manager = new PluginManager({
    db, host, bundles, fetch: site.fetch, hostVersion: '0.1.0', allowLocalHttp: false, refreshHours: () => 24,
  });
  return { db, site, bundles, host, manager, secrets };
}

afterEach(() => jest.useRealTimers());

describe('repos', () => {
  it('@req PLG-01 @req NFR-17 rejects http repos in release builds', async () => {
    const { manager } = setup();
    await expect(manager.addRepo('http://repo.example-comics.test/index.json')).rejects.toThrow();
  });

  it('@req PLG-01 rejects an index larger than 2 MB', async () => {
    const { manager, site } = setup();
    site.override = (u) => (u.pathname === '/index.json' ? { body: 'x'.repeat(2 * 1024 * 1024 + 1) } : undefined);
    await expect(manager.addRepo(REPO_INDEX_URL)).rejects.toThrow();
    expect(manager.getCatalog().repos).toHaveLength(0);
  });

  it('@req PLG-02 invalid JSON is not saved', async () => {
    const { manager, site } = setup();
    site.override = (u) => (u.pathname === '/index.json' ? { body: '{nope' } : undefined);
    await expect(manager.addRepo(REPO_INDEX_URL)).rejects.toThrow();
    expect(manager.getCatalog().repos).toHaveLength(0);
  });

  it('lists available plugins from an added repo and refuses duplicates', async () => {
    const { manager, site } = setup();
    site.publish('1.0.0');
    await manager.addRepo(REPO_INDEX_URL);
    const rows = manager.getCatalog().rows;
    expect(rows).toEqual([expect.objectContaining({ kind: 'available', listing: expect.objectContaining({ id: PLUGIN_ID }) })]);
    await expect(manager.addRepo(REPO_INDEX_URL)).rejects.toThrow();
  });

  it('@req PLG-03 same id in two repos is listed once; updates only from the install repo', async () => {
    const { manager, site } = setup();
    site.publish('1.0.0');
    await manager.addRepo(REPO_INDEX_URL);
    // Second repo offers a newer version of the same id.
    const second = `${REPO}/mirror.json`;
    const newer = exampleBundle('9.0.0');
    site.bundles.set('mirror-9.js', newer);
    site.override = (u) =>
      u.pathname === '/mirror.json'
        ? {
            body: JSON.stringify({
              formatVersion: 1,
              name: 'Mirror',
              plugins: [{ ...site.repoPlugins[0], version: '9.0.0', bundleUrl: 'mirror-9.js', sha256: sha256Hex(newer) }],
            }),
          }
        : undefined;
    await manager.addRepo(second);
    expect(manager.getCatalog().rows.filter((r) => r.kind !== 'installed')).toHaveLength(1);
    await manager.install(PLUGIN_ID);
    const row = manager.getCatalog().rows[0]!;
    expect(row.kind).toBe('installed');
    expect(row.kind === 'installed' && row.update).toBeNull();
  });
});

describe('install', () => {
  it('installs, persists the plugin and its sources, and the source works end to end', async () => {
    const { manager, site, db, bundles, host } = setup();
    site.publish('1.0.0');
    await manager.addRepo(REPO_INDEX_URL);
    await manager.install(PLUGIN_ID);
    expect(bundles.files.has(`${PLUGIN_ID}/1.0.0/bundle.js`)).toBe(true);
    expect(db.get('SELECT pluginId FROM source WHERE id = ?', [SOURCE_ID])).toEqual({ pluginId: PLUGIN_ID });

    const src = host.source({ id: SOURCE_ID, name: 'Example Comics', lang: 'en', baseUrl: null, supportsLatest: true, pluginId: PLUGIN_ID, nsfw: false });
    const popular = await src.getPopular(1);
    expect(popular.items).toHaveLength(12);
    expect(popular.hasNextPage).toBe(true);
    expect(popular.items[0]).toEqual({ url: '/series/series-1', title: 'Series 1', coverUrl: 'https://example-comics.test/covers/series-1.jpg' });
    const last = await src.getPopular(3);
    expect(last.hasNextPage).toBe(false);
    host.disposeAll();
  });

  it('@req PLG-04 hash mismatch persists nothing', async () => {
    const { manager, site, db, bundles } = setup();
    site.publish('1.0.0', { sha256: 'a'.repeat(64) });
    await manager.addRepo(REPO_INDEX_URL);
    await expect(manager.install(PLUGIN_ID)).rejects.toMatchObject({ reason: 'hash' });
    expect(db.all('SELECT id FROM plugin')).toEqual([]);
    expect(bundles.files.size).toBe(0);
  });

  it('@req PLG-04 meta() id mismatch persists nothing', async () => {
    const { manager, site, db } = setup();
    const bad = exampleBundle('1.0.0').replace('id: "test.example.comics"', 'id: "test.other"');
    site.publish('1.0.0');
    site.bundles.set('example-comics-1.0.0.js', bad);
    site.repoPlugins[0]!.sha256 = sha256Hex(bad);
    await manager.addRepo(REPO_INDEX_URL);
    await expect(manager.install(PLUGIN_ID)).rejects.toMatchObject({ reason: 'meta' });
    expect(db.all('SELECT id FROM plugin')).toEqual([]);
  });

  it('@req PLG-04 a bundle that throws on load persists nothing', async () => {
    const { manager, site, db } = setup();
    const bad = 'throw new Error("boom");';
    site.publish('1.0.0');
    site.bundles.set('example-comics-1.0.0.js', bad);
    site.repoPlugins[0]!.sha256 = sha256Hex(bad);
    await manager.addRepo(REPO_INDEX_URL);
    const err = await manager.install(PLUGIN_ID).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(InstallError);
    expect((err as InstallError).reason).toBe('load');
    expect(db.all('SELECT id FROM plugin')).toEqual([]);
  });

  it('@req PLG-05 a newer version is offered; a failed update keeps the old version working', async () => {
    const { manager, site, host, bundles } = setup();
    site.publish('1.0.0');
    await manager.addRepo(REPO_INDEX_URL);
    await manager.install(PLUGIN_ID);

    site.publish('1.1.0', { sha256: 'b'.repeat(64) });
    await manager.refreshRepos(true);
    const row = manager.getCatalog().rows[0]!;
    expect(row.kind === 'installed' && row.update?.version).toBe('1.1.0');
    await expect(manager.update(PLUGIN_ID)).rejects.toMatchObject({ reason: 'hash' });
    const src = host.source({ id: SOURCE_ID, name: 'x', lang: 'en', baseUrl: null, supportsLatest: true, pluginId: PLUGIN_ID, nsfw: false });
    expect((await src.getPopular(1)).items.length).toBeGreaterThan(0);

    site.publish('1.1.0');
    await manager.refreshRepos(true);
    await manager.update(PLUGIN_ID);
    expect([...bundles.files.keys()]).toEqual([`${PLUGIN_ID}/1.1.0/bundle.js`]);
    const after = manager.getCatalog().rows[0]!;
    expect(after.kind === 'installed' && after.plugin.version).toBe('1.1.0');
    host.disposeAll();
  });

  it('an installed plugin takes the icon its repo lists after a refresh', async () => {
    const { manager, site, db, host } = setup();
    site.publish('1.0.0');
    await manager.addRepo(REPO_INDEX_URL);
    await manager.install(PLUGIN_ID);
    expect(db.get<{ iconPath: string | null }>('SELECT iconPath FROM plugin WHERE id = ?', [PLUGIN_ID])?.iconPath).toBeNull();
    site.publish('1.0.0', { iconUrl: 'icons/example.png' });
    await manager.refreshRepos(true);
    const row = manager.getCatalog().rows[0]!;
    expect(row.kind === 'installed' && row.plugin.iconUrl).toBe(new URL('icons/example.png', REPO_INDEX_URL).href);
    host.disposeAll();
  });

  it('@req PLG-06 apiVersion 2.0.0 is listed as incompatible and cannot be installed', async () => {
    const { manager, site } = setup();
    site.publish('1.0.0', { apiVersion: '2.0.0' });
    await manager.addRepo(REPO_INDEX_URL);
    expect(manager.getCatalog().rows[0]).toMatchObject({ kind: 'incompatible' });
    await expect(manager.install(PLUGIN_ID)).rejects.toBeInstanceOf(InstallError);
  });

  it('@req PLG-06 an installed plugin whose API is unsupported is marked incompatible, data kept', async () => {
    const { db, site, bundles, host } = setup();
    site.publish('1.0.0');
    db.run(
      `INSERT INTO plugin (id, repoId, name, version, apiVersion, lang, nsfw, sha256, bundlePath, enabled, installedAt, status)
       VALUES (?, NULL, 'Old', '1.0.0', '2.0.0', 'en', 0, ?, 'x', 1, 0, 'ok')`,
      [PLUGIN_ID, 'c'.repeat(64)],
    );
    new PluginManager({ db, host, bundles, fetch: site.fetch, hostVersion: '0.1.0', allowLocalHttp: false, refreshHours: () => 24 });
    expect(db.get('SELECT status FROM plugin WHERE id = ?', [PLUGIN_ID])).toEqual({ status: 'incompatible' });
  });

  it('@req PLG-07 uninstall removes bundle, plugin row and prefs; source.pluginId is NULL', async () => {
    const { manager, site, db, bundles } = setup();
    site.publish('1.0.0');
    await manager.addRepo(REPO_INDEX_URL);
    await manager.install(PLUGIN_ID);
    manager.setPreference(SOURCE_ID, 'showGroupInName', true);
    await manager.uninstall(PLUGIN_ID);
    expect(db.all('SELECT id FROM plugin')).toEqual([]);
    expect(db.all('SELECT * FROM source_pref')).toEqual([]);
    expect(db.get('SELECT pluginId FROM source WHERE id = ?', [SOURCE_ID])).toEqual({ pluginId: null });
    expect(bundles.files.size).toBe(0);
  });

  it('@req PLG-13 a pref change persists and the plugin reads the new value', async () => {
    const { manager, site, host } = setup();
    site.publish('1.0.0');
    await manager.addRepo(REPO_INDEX_URL);
    await manager.install(PLUGIN_ID);
    const info = { id: SOURCE_ID, name: 'x', lang: 'en', baseUrl: null, supportsLatest: true, pluginId: PLUGIN_ID, nsfw: false };
    const before = await host.source(info).getChapters({ url: '/series/series-1' });
    expect(before[0]!.name).toBe('Chapter 3');
    expect(await manager.getPreferences(SOURCE_ID)).toEqual([expect.objectContaining({ key: 'showGroupInName' }), expect.objectContaining({ key: 'accessToken', secret: true })]);
    manager.setPreference(SOURCE_ID, 'showGroupInName', true);
    const after = await host.source(info).getChapters({ url: '/series/series-1' });
    expect(after[0]!.name).toBe('Chapter 3 [Team A]');
    expect(manager.getPreferenceValues(SOURCE_ID)).toEqual({ showGroupInName: true });
    host.disposeAll();
  });

  it('@req NFR-18 secret prefs are kept out of the database', async () => {
    const { db, manager, site, host, secrets } = setup();
    site.publish('1.0.0');
    await manager.addRepo(REPO_INDEX_URL);
    await manager.install(PLUGIN_ID);
    await manager.getPreferences(SOURCE_ID);
    manager.setPreference(SOURCE_ID, 'accessToken', 'tok-123');
    manager.setPreference(SOURCE_ID, 'showGroupInName', true);
    const rows = db.all<{ key: string; value: string }>('SELECT key, value FROM source_pref WHERE sourceId = ? ORDER BY key', [SOURCE_ID]);
    expect(rows).toEqual([
      { key: 'accessToken', value: SECRET_MARKER },
      { key: 'showGroupInName', value: 'true' },
    ]);
    expect(JSON.stringify(rows)).not.toContain('tok-123');
    expect([...secrets.data.values()]).toEqual(['"tok-123"']);
    host.clearPrefCache(SOURCE_ID); // as after a restart
    expect(manager.getPreferenceValues(SOURCE_ID)).toMatchObject({ accessToken: 'tok-123' });
    await manager.uninstall(PLUGIN_ID);
    expect(secrets.data.size).toBe(0);
    host.disposeAll();
  });
});

describe('@req PLG-27 default repo', () => {
  it('is added without fetching, fetched on the next refresh, and not added twice', async () => {
    const { manager, site } = setup();
    site.publish('1.0.0');
    expect(manager.addDefaultRepo(REPO_INDEX_URL, 'rnyomi')).toBe(true);
    expect(site.requests).toHaveLength(0);
    expect(manager.addDefaultRepo(REPO_INDEX_URL, 'rnyomi')).toBe(false);
    await manager.refreshRepos();
    const catalog = manager.getCatalog();
    expect(catalog.repos).toEqual([expect.objectContaining({ url: REPO_INDEX_URL, name: 'Example Repo' })]);
    expect(catalog.rows).toEqual([expect.objectContaining({ kind: 'available', listing: expect.objectContaining({ id: PLUGIN_ID }) })]);
  });

  it('migration 0006 moves the in-app built-in repo to the hosted one, keeping its plugins linked', () => {
    const db = initDatabase(openNodeDriver(), migrations.slice(0, 5));
    db.run("INSERT INTO repo (url, name, indexJson) VALUES ('https://plugins.rnyomi.invalid/index.json', 'rnyomi built-in', '{}')");
    migrate(db, migrations);
    expect(db.all('SELECT url, name, indexJson FROM repo')).toEqual([
      { url: DEFAULT_REPO_URL, name: 'rnyomi', indexJson: null },
    ]);
  });
});
