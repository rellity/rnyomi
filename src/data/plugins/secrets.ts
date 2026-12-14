/**
 * NFR-18: storage for plugin `secret` preferences (PLG-13) outside the
 * database. The app uses expo-secure-store (Android Keystore-backed);
 * tests use the in-memory store.
 */
import { sha256 } from '@noble/hashes/sha2.js';

import { bytesToHex, utf8Encode } from './host/encoding';

export interface SecretStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  delete(key: string): void;
}

/** Secure-store keys allow only [A-Za-z0-9._-]; derive one from (sourceId, key). */
export const secretKey = (sourceId: string, key: string) => `pref_${bytesToHex(sha256(utf8Encode(`${sourceId}\u0000${key}`))).slice(0, 40)}`;

export class MemorySecretStore implements SecretStore {
  readonly data = new Map<string, string>();
  get(k: string) {
    return this.data.get(k) ?? null;
  }
  set(k: string, v: string) {
    this.data.set(k, v);
  }
  delete(k: string) {
    this.data.delete(k);
  }
}

/** Marker stored in `source_pref.value` instead of a secret value. */
export const SECRET_MARKER = '{"$secret":1}';
