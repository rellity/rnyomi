import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Alert, Text } from 'react-native';

import { settingKeys, settingSections } from '../../../domain/settings/registry';
import { FakePluginService } from '../../../domain/plugins/testing/FakePluginService';
import { InMemorySettings } from '../../../domain/settings/testing/InMemorySettings';
import { initI18n } from '../../../i18n';
import en from '../../../i18n/en.json';
import { partialServices } from '../../shared/testing/partialServices';
import { ServicesProvider, useSetting } from '../../shared/services';
import { SettingsSectionScreen } from '../screens/SettingsSectionScreen';

initI18n('en');

async function setup(
  section: 'reader' | 'general' | 'downloads' | 'local' = 'reader',
  folders?: { pick(): Promise<string | null>; label(p: string): string },
) {
  const store = new InMemorySettings();
  const navigation = { setOptions: jest.fn(), navigate: jest.fn() };
  const props = {
    route: { key: 'k', name: 'SettingsSection', params: { section } },
    navigation,
  } as unknown as Parameters<typeof SettingsSectionScreen>[0];
  await render(
    <ServicesProvider services={partialServices({ plugins: new FakePluginService(), settings: store, folders })}>
      <SettingsSectionScreen {...props} />
    </ServicesProvider>,
  );
  return { store, navigation };
}

function Probe() {
  const [mode] = useSetting('reader.defaultMode');
  return <Text testID="probe">{mode}</Text>;
}

describe('@req SET-02 live settings', () => {
  it('useSetting re-renders in the same act() as the write', async () => {
    const store = new InMemorySettings();
    await render(
      <ServicesProvider services={partialServices({ plugins: new FakePluginService(), settings: store })}>
        <Probe />
      </ServicesProvider>,
    );
    expect(screen.getByTestId('probe')).toHaveTextContent('paged_ltr');
    await act(async () => store.set('reader.defaultMode', 'webtoon'));
    expect(screen.getByTestId('probe')).toHaveTextContent('webtoon');
  });

  it('switch, choice and stepper controls write through to the store', async () => {
    const { store, navigation } = await setup('reader');
    expect(navigation.setOptions).toHaveBeenCalledWith({ title: 'Reader' });

    await fireEvent(screen.getByTestId('setting-reader.cropBorders'), 'valueChange', true);
    expect(store.get('reader.cropBorders')).toBe(true);

    await fireEvent.press(screen.getByTestId('setting-reader.background'));
    await fireEvent.press(screen.getByTestId('setting-reader.background-option-white'));
    expect(store.get('reader.background')).toBe('white');

    await fireEvent.press(screen.getByTestId('setting-reader.preloadCount-inc'));
    expect(store.get('reader.preloadCount')).toBe(6);
    expect(screen.getByTestId('setting-reader.preloadCount-value')).toHaveTextContent('6');
  });

  it('stepper stops at its bounds', async () => {
    const { store } = await setup('reader');
    await act(async () => store.set('reader.preloadCount', 2));
    await fireEvent.press(screen.getByTestId('setting-reader.preloadCount-dec'));
    expect(store.get('reader.preloadCount')).toBe(2);
  });
});

describe('@req SET-03 reset section', () => {
  it('resets only after confirmation', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const { store } = await setup('reader');
    await act(async () => store.set('reader.background', 'gray'));

    await fireEvent.press(screen.getByText('Reset section to defaults'));
    expect(alert).toHaveBeenCalledTimes(1);
    expect(store.get('reader.background')).toBe('gray');

    const buttons = alert.mock.calls[0]![2]!;
    await act(async () => buttons.find((b) => b.style === 'destructive')!.onPress!());
    expect(store.get('reader.background')).toBe('black');
    alert.mockRestore();
  });
});

describe('settings strings', () => {
  it('every setting key and section has an English title', () => {
    const strings = en as Record<string, string>;
    expect(settingKeys.filter((k) => !strings[`setting.${k}`])).toEqual([]);
    expect(settingSections.filter((s) => !strings[`settings.section.${s}`])).toEqual([]);
  });
});

describe('SAF folder settings (downloads location, local folders)', () => {
  const label = (p: string) => p.replace('saf:', 'Folder ');

  it('picks a downloads folder, says old downloads stay readable, and resets to app storage', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const pick = jest.fn(async () => 'saf:manga');
    const { store } = await setup('downloads', { pick, label });
    expect(screen.getByTestId('setting-downloads.location')).toHaveTextContent(/App storage/);
    await fireEvent.press(screen.getByTestId('setting-downloads.location'));
    expect(store.get('downloads.location')).toBe('saf:manga');
    expect(screen.getByTestId('setting-downloads.location')).toHaveTextContent(/Folder manga/);
    expect(alert.mock.calls[0]?.[1]).toMatch(/remain readable/);
    await fireEvent.press(screen.getByTestId('setting-downloads.location-reset'));
    expect(store.get('downloads.location')).toBe('appSpecific');
    alert.mockRestore();
  });

  it('a cancelled pick changes nothing', async () => {
    const { store } = await setup('downloads', { pick: async () => null, label });
    await fireEvent.press(screen.getByTestId('setting-downloads.location'));
    expect(store.get('downloads.location')).toBe('appSpecific');
  });

  it('adds local folders once and removes them after confirming', async () => {
    const alert = jest.spyOn(Alert, 'alert');
    const { store } = await setup('local', { pick: async () => 'saf:comics', label });
    await fireEvent.press(screen.getByTestId('setting-local.folders'));
    await fireEvent.press(screen.getByTestId('setting-local.folders'));
    expect(store.get('local.folders')).toEqual(['saf:comics']);
    expect(screen.getByTestId('setting-local.folders-0')).toHaveTextContent(/Folder comics/);
    await fireEvent.press(screen.getByTestId('setting-local.folders-0'));
    const buttons = alert.mock.calls[0]?.[2] ?? [];
    await act(async () => buttons.find((b) => b.style === 'destructive')?.onPress?.());
    expect(store.get('local.folders')).toEqual([]);
    alert.mockRestore();
  });
});
