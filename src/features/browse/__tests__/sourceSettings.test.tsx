import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { FakePluginService } from '../../../domain/plugins/testing/FakePluginService';
import { initI18n } from '../../../i18n';
import en from '../../../i18n/en.json';
import { ServicesProvider } from '../../shared/services';
import { partialServices } from '../../shared/testing/partialServices';
import { SourceSettingsScreen } from '../screens/SourceSettingsScreen';

initI18n('en');

async function show(pluginId: string) {
  const plugins = new FakePluginService();
  plugins.prefs = [
    { type: 'switch', key: 'hd', title: 'HD images', default: false },
    { type: 'multi', key: 'langs', title: 'Languages', options: [{ value: 'en', label: 'English' }, { value: 'fr', label: 'French' }], default: ['en'] },
  ];
  const sources = { info: () => ({ pluginId }) };
  const nav = { setOptions: jest.fn(), navigate: jest.fn(), goBack: jest.fn() };
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 300, height: 600 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <ServicesProvider services={partialServices({ plugins, sources: sources as never })}>
        <SourceSettingsScreen route={{ key: 's', name: 'SourceSettings', params: { sourceId: 'x/1', title: 'X' } } as never} navigation={nav as never} />
      </ServicesProvider>
    </SafeAreaProvider>,
  );
  await act(async () => undefined);
  return plugins;
}

describe('@req MHN-07 source settings screen', () => {
  it('edits a multi-select list in a sheet', async () => {
    const plugins = await show('mihon:eu.kanade.x');
    expect(screen.getByText('English')).toBeTruthy(); // the row lists what is chosen
    await fireEvent.press(screen.getByTestId('pref-langs'));
    await act(async () => {
      fireEvent(screen.getByTestId('pref-langs-fr'), 'valueChange', true);
    });
    expect(plugins.calls).toContainEqual(['setPreference', 'x/1', 'langs', ['en', 'fr']]);
    expect(screen.getByText(en['sourceSettings.restartHint'])).toBeTruthy();
  });

  it('has no restart hint for JS plugins', async () => {
    await show('dev.rnyomi.x');
    expect(screen.queryByText(en['sourceSettings.restartHint'])).toBeNull();
  });
});
