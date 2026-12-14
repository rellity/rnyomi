import { NetworkStateType, type NetworkState } from 'expo-network';

import { NetworkMonitor } from '../NetworkMonitor';

let mockPush: ((s: NetworkState) => void) | null = null;
let mockInitial: Promise<NetworkState> = Promise.resolve({ type: NetworkStateType.WIFI, isConnected: true });

jest.mock('expo-network', () => ({
  ...jest.requireActual('expo-network'),
  getNetworkStateAsync: () => mockInitial,
  addNetworkStateListener: (fn: (s: NetworkState) => void) => {
    mockPush = fn;
    return { remove: () => undefined };
  },
}));

describe('@req DL-07 NetworkMonitor', () => {
  it('starts optimistic, takes the first reading, then notifies on changes only', async () => {
    mockInitial = Promise.resolve({ type: NetworkStateType.CELLULAR, isConnected: true });
    const m = new NetworkMonitor();
    expect(m.current()).toEqual({ connected: true, metered: false });
    const seen: unknown[] = [];
    const off = m.subscribe((s) => seen.push(s));
    await mockInitial;
    await Promise.resolve();
    expect(m.current()).toEqual({ connected: true, metered: true });
    mockPush!({ type: NetworkStateType.CELLULAR, isConnected: true }); // same status: no event
    mockPush!({ type: NetworkStateType.NONE, isConnected: false });
    expect(seen).toEqual([
      { connected: true, metered: true },
      { connected: false, metered: true },
    ]);
    off();
    mockPush!({ type: NetworkStateType.WIFI, isConnected: true });
    expect(seen).toHaveLength(2);
    expect(m.current()).toEqual({ connected: true, metered: false });
  });

  it('a failed first reading keeps the optimistic status', async () => {
    mockInitial = Promise.reject(new Error('no permission'));
    const m = new NetworkMonitor();
    await mockInitial.catch(() => undefined);
    await Promise.resolve();
    expect(m.current()).toEqual({ connected: true, metered: false });
  });
});
