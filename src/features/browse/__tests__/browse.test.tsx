import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { Alert } from 'react-native';

import { FakePluginService, installed, listing } from '../../../domain/plugins/testing/FakePluginService';
import { InstallError, RepoValidationError, type PluginCatalog } from '../../../domain/plugins/types';
import { SourceError, pluginErrorCodes } from '../../../domain/sources/errors';
import { InMemorySettings } from '../../../domain/settings/testing/InMemorySettings';
import { i18n, initI18n } from '../../../i18n';
import en from '../../../i18n/en.json';
import { describeError } from '../../shared/errors';
import { partialServices } from '../../shared/testing/partialServices';
import { ServicesProvider } from '../../shared/services';
import { PluginsTab } from '../components/PluginsTab';
import { buildPluginSections, updateCount } from '../pluginSections';
import { AddRepoScreen } from '../screens/AddRepoScreen';

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ navigate: mockNavigate, setOptions: jest.fn(), goBack: jest.fn() }),
}));

initI18n('en');
const t = i18n.t.bind(i18n);

function services() {
  return { plugins: new FakePluginService(), settings: new InMemorySettings() };
}
function wrap(s: ReturnType<typeof services>) {
  return partialServices(s);
}

async function show(ui: ReactElement, s = services()) {
  await render(<ServicesProvider services={wrap(s)}>{ui}</ServicesProvider>);
  return s;
}

const repo = { id: 1, url: 'https://repo.test/index.json', name: 'Test repo', lastFetchedAt: 1, lastError: null };

function catalog(): Partial<PluginCatalog> {
  return {
    repos: [repo],
    rows: [
      { kind: 'installed', plugin: installed('test.alpha'), update: listing('test.alpha', { version: '1.1.0' }), repoName: 'Test repo' },
      { kind: 'installed', plugin: installed('test.beta'), update: null, repoName: 'Test repo' },
      { kind: 'installed', plugin: installed('test.off', { enabled: false }), update: null, repoName: null },
      { kind: 'installed', plugin: installed('test.old', { status: 'incompatible' }), update: null, repoName: 'Test repo' },
      { kind: 'available', listing: listing('test.gamma'), repoId: 1, repoName: 'Test repo' },
      { kind: 'available', listing: listing('test.adult', { nsfw: true }), repoId: 1, repoName: 'Test repo' },
      { kind: 'available', listing: listing('test.french', { lang: 'fr' }), repoId: 1, repoName: 'Test repo' },
      { kind: 'incompatible', listing: listing('test.future', { apiVersion: '2.0.0' }), repoName: 'Test repo', reason: 'api_version' },
    ],
  };
}

describe('plugin sections', () => {
  const f = { languages: ['system', 'multi'], showNsfw: false, deviceLanguage: 'en-US' };

  it('@req PLG-08 NSFW plugins are hidden until browse.showNsfw is on', () => {
    const c = { busy: {}, refreshing: false, repoErrors: {}, ...catalog() } as PluginCatalog;
    const names = (s: ReturnType<typeof buildPluginSections>) => s.available.flatMap((g) => g.rows.map((r) => r.listing.id));
    expect(names(buildPluginSections(c, f))).toEqual(['test.gamma']);
    expect(names(buildPluginSections(c, { ...f, showNsfw: true }))).toEqual(['test.adult', 'test.gamma']);
    expect(names(buildPluginSections(c, { ...f, languages: ['fr'] }))).toEqual(['test.french']);
  });

  it('splits updates, installed and problems', () => {
    const c = { busy: {}, refreshing: false, repoErrors: {}, ...catalog() } as PluginCatalog;
    const s = buildPluginSections(c, f);
    expect(s.updates.map((r) => r.plugin.id)).toEqual(['test.alpha']);
    expect(s.installed.map((r) => r.plugin.id)).toEqual(['test.beta', 'test.off']);
    expect(s.problems).toHaveLength(2);
  });

  it('@req BRW-02 badge count equals plugins with updates', () => {
    expect(updateCount({ busy: {}, refreshing: false, repoErrors: {}, ...catalog() } as PluginCatalog)).toBe(1);
  });
});

describe('Plugins tab', () => {
  it('installs and updates through the service', async () => {
    const s = services();
    s.plugins.set(catalog());
    await show(<PluginsTab />, s);
    expect(screen.getByText('Update available (1)')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('install-test.gamma'));
    await fireEvent.press(screen.getByTestId('update-test.alpha'));
    // Opening the list refreshes stale repos (not forced), then the two actions.
    expect(s.plugins.calls).toEqual([['refreshRepos', undefined], ['install', 'test.gamma'], ['update', 'test.alpha']]);
  });

  it('@req PLG-25 an install failure shows the mapped message, plugin text only as detail', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const s = services();
    s.plugins.set(catalog());
    s.plugins.failWith = new InstallError('hash', 'test.gamma: sha256 mismatch');
    await show(<PluginsTab />, s);
    await act(async () => {
      fireEvent.press(screen.getByTestId('install-test.gamma'));
    });
    expect(alert).toHaveBeenCalledWith("Couldn't finish Gamma", `${en['error.install.hash']}\n\ntest.gamma: sha256 mismatch`);
    alert.mockRestore();
  });

  it('shows each plugin icon from its repo, and the letter avatar when it fails to load', async () => {
    const s = services();
    s.plugins.set({
      repos: [repo],
      rows: [
        { kind: 'available', listing: listing('test.gamma', { iconUrl: 'https://repo.test/plugins/gamma/icon.png' }), repoId: 1, repoName: 'Test repo' },
        { kind: 'available', listing: listing('test.delta'), repoId: 1, repoName: 'Test repo' },
      ],
    });
    await show(<PluginsTab />, s);
    const icons = screen.getAllByTestId('source-icon');
    expect(icons).toHaveLength(1);
    expect(icons[0]!.props.source).toEqual({ uri: 'https://repo.test/plugins/gamma/icon.png' });
    await act(async () => {
      fireEvent(icons[0]!, 'error');
    });
    expect(screen.queryAllByTestId('source-icon')).toHaveLength(0);
  });

  it('shows a per-repo error row while still listing plugins', async () => {
    const s = services();
    s.plugins.set({ ...catalog(), repoErrors: { 1: 'HTTP 500' } });
    await show(<PluginsTab />, s);
    expect(screen.getByText("Couldn't load Test repo")).toBeTruthy();
    expect(screen.getByText('Gamma')).toBeTruthy();
  });
});

describe('@req PLG-25 error mapping', () => {
  it('every error code has a localised message and plugin text stays in detail', () => {
    for (const code of pluginErrorCodes) {
      const e = describeError(t, new SourceError(code, 'plugin says hi'), 'Example');
      expect(e.message).not.toMatch(/^error\./);
      expect(e.message).not.toContain('plugin says hi');
      expect(e.detail).toBe('plugin says hi');
    }
    expect(describeError(t, new SourceError('NETWORK'), 'Example').message).toBe("Couldn't reach Example");
    expect(describeError(t, new SourceError('CHALLENGE')).action).toBe('webview');
    expect(describeError(t, new Error('raw')).message).toBe(en['error.PLUGIN_ERROR']);
  });

  it('every install failure reason has a message', () => {
    for (const r of ['download', 'hash', 'api_version', 'load', 'meta', 'storage', 'not_found', 'host_version'] as const) {
      expect(describeError(t, new InstallError(r, 'x')).message).not.toMatch(/^error\./);
    }
  });
});

describe('@req PLG-02 add repo', () => {
  const props = (url?: string) =>
    ({
      route: { key: 'k', name: 'AddRepo', params: { url } },
      navigation: { goBack: jest.fn(), setOptions: jest.fn(), navigate: jest.fn() },
    }) as unknown as Parameters<typeof AddRepoScreen>[0];

  it('shows the third-party warning once, then the form', async () => {
    const s = services();
    await show(<AddRepoScreen {...props('https://repo.test/index.json')} />, s);
    expect(screen.getByText(en['addRepo.warning.title'])).toBeTruthy();
    await fireEvent(screen.getByTestId('warning-ack'), 'valueChange', true);
    await fireEvent.press(screen.getByText(en['addRepo.warning.continue']));
    expect(s.settings.get('browse.repoWarningAccepted')).toBe(true);
    expect(screen.getByTestId('repo-url').props.value).toBe('https://repo.test/index.json');
  });

  it('validation errors are shown as text and nothing is saved', async () => {
    const s = services();
    s.settings.set('browse.repoWarningAccepted', true);
    s.plugins.failWith = new RepoValidationError(['plugins[0].sha256 must be 64 hex characters']);
    const p = props('https://repo.test/bad.json');
    await show(<AddRepoScreen {...p} />, s);
    await act(async () => {
      fireEvent.press(screen.getByText(en['addRepo.add']));
    });
    expect(screen.getByText(en['error.repo.invalid'])).toBeTruthy();
    expect(screen.getByText('plugins[0].sha256 must be 64 hex characters')).toBeTruthy();
    expect(s.plugins.getCatalog().repos).toEqual([]);
    expect(p.navigation.goBack).not.toHaveBeenCalled();
  });

  it('a valid repo is added and the screen closes', async () => {
    const s = services();
    s.settings.set('browse.repoWarningAccepted', true);
    const p = props('https://repo.test/index.json');
    await show(<AddRepoScreen {...p} />, s);
    await act(async () => {
      fireEvent.press(screen.getByText(en['addRepo.add']));
    });
    expect(s.plugins.calls).toEqual([['addRepo', 'https://repo.test/index.json']]);
    expect(p.navigation.goBack).toHaveBeenCalled();
  });
});
