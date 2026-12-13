/**
 * Runtime polyfills, imported first by index.ts. Hermes lacks a complete
 * WHATWG URL (plugin url helpers, repo URL checks) and crypto.getRandomValues
 * (host.crypto.randomBytes, @noble).
 */
import 'react-native-url-polyfill/auto';
import { getRandomValues } from 'expo-crypto';

const g = globalThis as unknown as { crypto?: { getRandomValues?: unknown } };
g.crypto ??= {};
if (typeof g.crypto.getRandomValues !== 'function') {
  g.crypto.getRandomValues = getRandomValues;
}
