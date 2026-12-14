import { AppState } from 'react-native';

import type { AppVisibility } from '../../domain/work/BackgroundWork';

/** AppVisibility over React Native's AppState ('active' means on screen). */
export const appVisibility: AppVisibility = {
  visible: () => AppState.currentState === 'active',
  subscribe(fn) {
    const sub = AppState.addEventListener('change', (s) => fn(s === 'active'));
    return () => sub.remove();
  },
};
