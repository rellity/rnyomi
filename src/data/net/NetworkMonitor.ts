import { addNetworkStateListener, getNetworkStateAsync, NetworkStateType, type NetworkState } from 'expo-network';

export interface NetStatus {
  connected: boolean;
  /** Treated as metered: anything but Wi-Fi and Ethernet (expo-network has no metered flag). */
  metered: boolean;
}

export function toNetStatus(s: NetworkState): NetStatus {
  const connected = s.isConnected !== false && s.type !== NetworkStateType.NONE;
  const metered = !(s.type === NetworkStateType.WIFI || s.type === NetworkStateType.ETHERNET);
  return { connected, metered };
}

/**
 * DL-07 connectivity source. Starts optimistic (connected, unmetered) until the
 * first reading arrives, so a slow platform answer does not hold up the queue.
 */
export class NetworkMonitor {
  private status: NetStatus = { connected: true, metered: false };
  private listeners = new Set<(s: NetStatus) => void>();

  constructor() {
    void getNetworkStateAsync()
      .then((s) => this.update(toNetStatus(s)))
      .catch(() => undefined);
    addNetworkStateListener((s) => this.update(toNetStatus(s)));
  }

  current = (): NetStatus => this.status;

  subscribe(fn: (s: NetStatus) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private update(next: NetStatus): void {
    if (next.connected === this.status.connected && next.metered === this.status.metered) return;
    this.status = next;
    for (const fn of this.listeners) fn(next);
  }
}
