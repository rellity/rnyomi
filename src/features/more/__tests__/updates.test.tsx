import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Alert, Linking } from 'react-native';

import { InMemorySettings } from '../../../domain/settings/testing/InMemorySettings';
import { UpdateCheckError, type UpdateCheck, type Updates } from '../../../domain/updates/updates';
import { initI18n } from '../../../i18n';
import { ServicesProvider } from '../../shared/services';
import { partialServices } from '../../shared/testing/partialServices';
import { UpdateOnStartup } from '../components/UpdateOnStartup';
import { AboutScreen } from '../screens/AboutScreen';

initI18n('en');

const newer: UpdateCheck = {
  kind: 'update',
  current: '0.1.0',
  release: { version: '0.2.0', name: 'v0.2.0', notes: '## Changes\n- icons', url: 'https://github.com/r', apkUrl: 'https://github.com/r/rnyomi-0.2.0.apk' },
};

function fakeUpdates(result: UpdateCheck | Error): Updates & { checks: number } {
  return {
    current: '0.1.0',
    checks: 0,
    async check() {
      this.checks++;
      if (result instanceof Error) throw result;
      return result;
    },
  };
}

async function show(ui: React.ReactElement, updates: Updates, settings = new InMemorySettings()) {
  await render(<ServicesProvider services={partialServices({ settings, updates })}>{ui}</ServicesProvider>);
  return settings;
}

let alert: jest.SpyInstance;
let open: jest.SpyInstance;
beforeEach(() => {
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('@req SET-05 check for updates', () => {
  it('About offers a newer release and Download opens its APK', async () => {
    await show(<AboutScreen />, fakeUpdates(newer));
    expect(screen.getByText('0.1.0')).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByTestId('about-check-updates'));
    });
    expect(screen.getAllByText('Version 0.2.0 is available').length).toBeGreaterThan(0);
    const [title, message, buttons] = alert.mock.calls[0]!;
    expect(title).toBe('Version 0.2.0 is available');
    expect(message).toBe('You have 0.1.0.\n\nChanges\n- icons');
    buttons.find((b: { text: string }) => b.text === 'Download').onPress();
    expect(open).toHaveBeenCalledWith('https://github.com/r/rnyomi-0.2.0.apk');
  });

  it('says when the app is up to date', async () => {
    await show(<AboutScreen />, fakeUpdates({ kind: 'current', current: '0.1.0', latest: '0.1.0' }));
    await act(async () => {
      fireEvent.press(screen.getByTestId('about-check-updates'));
    });
    expect(screen.getByText("You're on the latest version")).toBeTruthy();
    expect(alert).not.toHaveBeenCalled();
  });

  it('shows a failed check', async () => {
    await show(<AboutScreen />, fakeUpdates(new UpdateCheckError('http', 'HTTP 503')));
    await act(async () => {
      fireEvent.press(screen.getByTestId('about-check-updates'));
    });
    expect(screen.getByText("GitHub didn't answer the update check. Try again later")).toBeTruthy();
  });

  it('About toggles the launch check', async () => {
    const settings = await show(<AboutScreen />, fakeUpdates(newer));
    await act(async () => {
      fireEvent(screen.getByTestId('about-auto-updates'), 'valueChange', true);
    });
    expect(settings.get('app.checkUpdates')).toBe(true);
  });

  it('@req NFR-20 the launch check makes no request while app.checkUpdates is off', async () => {
    const updates = fakeUpdates(newer);
    await show(<UpdateOnStartup />, updates);
    expect(updates.checks).toBe(0);
    expect(alert).not.toHaveBeenCalled();
  });

  it('the launch check offers a newer release once', async () => {
    const settings = new InMemorySettings();
    settings.set('app.checkUpdates', true);
    const updates = fakeUpdates(newer);
    await show(<UpdateOnStartup />, updates, settings);
    await act(async () => undefined);
    expect(updates.checks).toBe(1);
    expect(alert).toHaveBeenCalledTimes(1);
  });

  it('the launch check stays quiet when it fails', async () => {
    const settings = new InMemorySettings();
    settings.set('app.checkUpdates', true);
    await show(<UpdateOnStartup />, fakeUpdates(new UpdateCheckError('network', 'offline')), settings);
    await act(async () => undefined);
    expect(alert).not.toHaveBeenCalled();
  });
});
