import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { initI18n } from '../../../i18n';
import { ScreenErrorBoundary } from '../ScreenErrorBoundary';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

initI18n('en');

let broken = true;
function Flaky() {
  if (broken) throw new TypeError("Cannot read property 'title' of undefined");
  return <Text>works now</Text>;
}

describe('@req SET-04 a screen error does not close the app', () => {
  it('shows the error with back and retry, and logs it', async () => {
    const logged = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const onBack = jest.fn();
    await render(
      <ScreenErrorBoundary name="Catalogue" onBack={onBack}>
        <Flaky />
      </ScreenErrorBoundary>,
    );
    expect(screen.getByTestId('screen-error').props.children).toBe("TypeError: Cannot read property 'title' of undefined");
    expect(logged.mock.calls.some((c) => String(c[0]).startsWith('Screen crashed: Screen: Catalogue'))).toBe(true);
    await fireEvent.press(screen.getByText('Go back'));
    expect(onBack).toHaveBeenCalled();
    broken = false;
    await act(async () => fireEvent.press(screen.getByText('Try again')));
    expect(screen.getByText('works now')).toBeTruthy();
    logged.mockRestore();
  });
});
