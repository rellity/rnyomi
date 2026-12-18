import type { ProviderId } from './providers';
import type { TranslationService } from './TranslationService';

/** What the reader and settings screens use (TRN). */
export interface TranslationFeature {
  service: TranslationService;
  /** TRN-01: per series. */
  enabled(mangaId: number): boolean;
  setEnabled(mangaId: number, on: boolean): void;
  /** Forgets a series' translations and memory. */
  clearSeries(mangaId: number): void;
  hasKey(provider: ProviderId): boolean;
  /** Stores the key in the device's secure store; null removes it. */
  setKey(provider: ProviderId, key: string | null): void;
  /** Asks the provider whether the stored key works (a free request). Throws TranslateError. */
  checkKey(provider: ProviderId): Promise<void>;
}
