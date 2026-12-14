import * as SecureStore from 'expo-secure-store';

import type { SecretStore } from './secrets';

/** SecretStore over expo-secure-store (Android Keystore-encrypted). */
export class ExpoSecretStore implements SecretStore {
  get(key: string) {
    return SecureStore.getItem(key);
  }
  set(key: string, value: string) {
    SecureStore.setItem(key, value);
  }
  delete(key: string) {
    void SecureStore.deleteItemAsync(key);
  }
}
