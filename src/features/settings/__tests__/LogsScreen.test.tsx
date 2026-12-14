import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';

import { FakePluginService } from '../../../domain/plugins/testing/FakePluginService';
import type { LogService } from '../../../domain/logs/types';
import { InMemorySettings } from '../../../domain/settings/testing/InMemorySettings';
import { initI18n } from '../../../i18n';
import { ServicesProvider } from '../../shared/services';
import { partialServices } from '../../shared/testing/partialServices';
import { lastLines, LogsScreen } from '../screens/LogsScreen';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

initI18n('en');

function show(logs?: LogService) {
  return render(
    <ServicesProvider services={partialServices({ plugins: new FakePluginService(), settings: new InMemorySettings(), logs })}>
      <LogsScreen />
    </ServicesProvider>,
  );
}

function fakeLogs(logs = { crash: 'java.lang.IllegalStateException: boom\n\tat x.y(Z.kt:1)', app: '12:00 WARN slow', system: 'I/rnyomi: hi' }) {
  const calls: string[] = [];
  const m: LogService = {
    read: async () => {
      calls.push('read');
      return logs;
    },
    clear: async () => {
      calls.push('clear');
      logs = { crash: '', app: '', system: '' };
    },
  };
  return { m, calls };
}

describe('@req SET-04 logs screen', () => {
  it('shows the last crash first, switches tabs and copies everything', async () => {
    const { m } = fakeLogs();
    await show(m);
    expect(await screen.findByText(/IllegalStateException: boom/)).toBeTruthy();
    await fireEvent.press(screen.getByText('Android log'));
    expect(screen.getByTestId('logs-text').props.children).toBe('I/rnyomi: hi');
    await act(async () => fireEvent.press(screen.getByTestId('logs-copy')));
    const copied = (Clipboard.setStringAsync as jest.Mock).mock.calls[0][0] as string;
    expect(copied).toContain('IllegalStateException');
    expect(copied).toContain('WARN slow');
    expect(copied).toContain('I/rnyomi: hi');
  });

  it('opens on the rnyomi log when there was no crash, and clears', async () => {
    const { m, calls } = fakeLogs({ crash: '', app: 'ERROR oops', system: '' });
    await show(m);
    expect(await screen.findByText('ERROR oops')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByTestId('logs-clear')));
    expect(calls).toEqual(['read', 'clear', 'read']);
    expect(await screen.findByText('Nothing logged')).toBeTruthy();
  });

  it('says so when the native module is missing', async () => {
    await show(undefined);
    expect(screen.getByText("Logs aren't available in this build")).toBeTruthy();
  });

  it('keeps only the last lines on screen', () => {
    const text = Array.from({ length: 10 }, (_, i) => `l${i}`).join('\n');
    expect(lastLines(text, 3)).toEqual({ text: 'l7\nl8\nl9', truncated: true });
    expect(lastLines('a\nb', 3)).toEqual({ text: 'a\nb', truncated: false });
  });
});
