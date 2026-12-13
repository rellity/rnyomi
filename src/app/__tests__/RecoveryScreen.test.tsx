import { fireEvent, render, screen } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';

import { MigrationError } from '../../data/db/migrate';
import { initI18n } from '../../i18n';
import { RecoveryScreen, describeError } from '../RecoveryScreen';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(() => Promise.resolve(true)) }));
jest.mock('../exportDatabase', () => ({ exportDatabase: jest.fn(() => Promise.resolve('rnyomi-x.db')) }));

initI18n('en');

describe('@req DAT-08 recovery screen', () => {
  const error = new MigrationError('Migration 2 (add_x) failed: no such table', 1, 2, new Error('no such table'));

  it('shows the migration error with export, report and retry actions', async () => {
    const onRetry = jest.fn();
    await render(<RecoveryScreen error={error} dbPath="/data/rnyomi.db" onRetry={onRetry} />);

    expect(screen.getByText("rnyomi can't open its database")).toBeOnTheScreen();
    expect(screen.getByTestId('recovery-details')).toHaveTextContent(/Migration 2 \(add_x\) failed/);
    expect(screen.getByTestId('recovery-details')).toHaveTextContent(/From schema v1/);

    await fireEvent.press(screen.getByText('Export database'));
    expect(await screen.findByText('Saved rnyomi-x.db')).toBeOnTheScreen();

    await fireEvent.press(screen.getByText('Copy error details'));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith(expect.stringContaining('Migration 2'));
    expect(await screen.findByText('Error details copied to the clipboard')).toBeOnTheScreen();

    await fireEvent.press(screen.getByText('Try again'));
    expect(onRetry).toHaveBeenCalled();
  });

  it('describes non-migration errors too', () => {
    expect(describeError(new TypeError('bad'))).toBe('TypeError: bad');
    expect(describeError('weird')).toBe('weird');
  });
});
