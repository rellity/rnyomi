import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Alert, AppState } from 'react-native';

import { AppLock, type Authenticator } from '../../../domain/security/appLock';
import { InMemorySettings } from '../../../domain/settings/testing/InMemorySettings';
import { initI18n } from '../../../i18n';
import en from '../../../i18n/en.json';
import { AppLockGate } from '../AppLockGate';
import { ServicesProvider } from '../services';
import { partialServices } from '../testing/partialServices';

initI18n('en');

let appState: ((s: string) => void) | null = null;
beforeEach(() => {
  jest.restoreAllMocks();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_e, fn) => {
    appState = fn as (s: string) => void;
    return { remove: () => (appState = null) } as never;
  });
});

function auth(answers: boolean[], available = true): Authenticator & { prompts: string[] } {
  const prompts: string[] = [];
  return {
    prompts,
    available: async () => available,
    authenticate: async (reason) => {
      prompts.push(reason);
      return answers.shift() ?? false;
    },
  };
}

async function show(settings: InMemorySettings, a: Authenticator) {
  const appLock = new AppLock(() => settings.get('app.lock'), () => settings.get('app.lockAfter'));
  await render(
    <ServicesProvider services={partialServices({ settings, appLock, auth: a })}>
      <AppLockGate />
    </ServicesProvider>,
  );
  await act(async () => undefined);
  return appLock;
}

describe('@req SET-07 app lock screen', () => {
  it('starts locked, asks at once, and unlocks', async () => {
    const settings = new InMemorySettings();
    settings.set('app.lock', true);
    const a = auth([true]);
    await show(settings, a);
    expect(a.prompts).toEqual([en['lock.prompt']]);
    expect(screen.queryByTestId('app-lock')).toBeNull();
  });

  it('stays locked when the prompt fails, and Unlock asks again', async () => {
    const settings = new InMemorySettings();
    settings.set('app.lock', true);
    const a = auth([false, true]);
    await show(settings, a);
    expect(screen.getByTestId('app-lock')).toBeTruthy();
    expect(screen.getByText(en['lock.failed'])).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByTestId('app-unlock'));
    });
    expect(screen.queryByTestId('app-lock')).toBeNull();
  });

  it('locks again when it returns from the background', async () => {
    const settings = new InMemorySettings();
    settings.set('app.lock', true);
    const a = auth([true, false]);
    await show(settings, a);
    await act(async () => {
      appState!('background');
      appState!('active');
    });
    expect(screen.getByTestId('app-lock')).toBeTruthy();
    expect(a.prompts).toHaveLength(2);
  });

  it('turning it on asks for the screen lock, and reverts when refused', async () => {
    const settings = new InMemorySettings();
    const a = auth([false]);
    await show(settings, a);
    await act(async () => {
      settings.set('app.lock', true);
    });
    expect(a.prompts).toEqual([en['lock.confirm']]);
    expect(settings.get('app.lock')).toBe(false);
  });

  it('cannot be turned on without a screen lock', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const settings = new InMemorySettings();
    const a = auth([], false);
    await show(settings, a);
    await act(async () => {
      settings.set('app.lock', true);
    });
    expect(settings.get('app.lock')).toBe(false);
    expect(alert).toHaveBeenCalledWith(en['lock.unavailableTitle'], en['lock.unavailable']);
    expect(a.prompts).toEqual([]);
  });
});
