import { useCallback, useSyncExternalStore } from 'react';

import type { PluginCatalog } from '../../domain/plugins/types';
import { useServices } from '../shared/services';

/** Live plugin catalogue snapshot. */
export function usePluginCatalog(): PluginCatalog {
  const { plugins } = useServices();
  const subscribe = useCallback((cb: () => void) => plugins.subscribe(cb), [plugins]);
  return useSyncExternalStore(subscribe, () => plugins.getCatalog());
}
