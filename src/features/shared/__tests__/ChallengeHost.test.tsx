import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { ChallengeBroker } from '../../../domain/sources/challenge';
import { ChallengeHost } from '../ChallengeHost';
import { ServicesProvider } from '../services';
import { partialServices } from '../testing/partialServices';

describe('@req PLG-21 hidden challenge WebView', () => {
  it('opens the job invisibly with its User-Agent, and a page load triggers the check', async () => {
    const broker = new ChallengeBroker({ pollMs: 60_000, timeoutMs: 120_000 });
    await render(
      <ServicesProvider services={partialServices({ challenges: broker })}>
        <ChallengeHost />
      </ServicesProvider>,
    );
    expect(broker.available()).toBe(true);
    expect(screen.queryByTestId('challenge-webview', { includeHiddenElements: true })).toBeNull();

    let checks = 0;
    let result!: Promise<boolean>;
    await act(async () => {
      result = broker.solve({ url: 'https://s.test/p', userAgent: 'Browser/1', solved: async () => ++checks > 0 });
    });
    const web = screen.getByTestId('challenge-webview', { includeHiddenElements: true });
    expect(web.props.source).toEqual({ uri: 'https://s.test/p' });
    expect(web.props.userAgent).toBe('Browser/1');
    // No JS bridge (NFR-19).
    expect(web.props.onMessage).toBeUndefined();
    expect(web.props.injectedJavaScript).toBeUndefined();

    await act(async () => {
      fireEvent(web, 'loadEnd');
      await result;
    });
    expect(await result).toBe(true);
    expect(checks).toBe(1);
    expect(screen.queryByTestId('challenge-webview', { includeHiddenElements: true })).toBeNull();
  });

  it('detaches when unmounted, so background requests skip the hidden WebView', async () => {
    const broker = new ChallengeBroker();
    const view = await render(
      <ServicesProvider services={partialServices({ challenges: broker })}>
        <ChallengeHost />
      </ServicesProvider>,
    );
    expect(broker.available()).toBe(true);
    await view.unmount();
    expect(broker.available()).toBe(false);
  });
});
