import { authenticateAsync, getEnrolledLevelAsync, SecurityLevel } from 'expo-local-authentication';

import type { Authenticator } from '../../domain/security/appLock';

/** SET-07 over expo-local-authentication: biometrics, with the device PIN, pattern or password as fallback. */
export const localAuthenticator: Authenticator = {
  async available() {
    try {
      return (await getEnrolledLevelAsync()) !== SecurityLevel.NONE;
    } catch {
      return false;
    }
  },
  async authenticate(reason) {
    try {
      const r = await authenticateAsync({ promptMessage: reason, disableDeviceFallback: false, cancelLabel: undefined });
      return r.success;
    } catch {
      return false;
    }
  },
};
