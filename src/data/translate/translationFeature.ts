import { fromBase64 } from '../../domain/files/base64';
import type { PageImage } from '../../domain/reader/pages';
import type { HttpRequestSpec } from '../../domain/sources/types';
import type { SettingsService } from '../../domain/settings/SettingsService';
import type { TranslationFeature } from '../../domain/translate/feature';
import { keyName, providers, type ProviderId } from '../../domain/translate/providers';
import { TranslationService } from '../../domain/translate/TranslationService';
import { TranslateError, type Translator } from '../../domain/translate/types';
import type { FileSystem } from '../../domain/files/FileSystem';
import type { SecretStore } from '../plugins/secrets';
import type { FetchBytes } from '../reader/PageImagePipeline';
import { anthropicTranslator, checkAnthropicKey } from './anthropicTranslator';
import { checkOpenAiKey, openaiTranslator } from './openaiTranslator';
import type { TranslationDbStore } from './TranslationDbStore';

/** The base URL in use: the user's override, else the provider's own. */
export const baseUrlOf = (settings: SettingsService, p: ProviderId) => settings.get('translate.baseUrl').trim() || providers[p].baseUrl;

export function makeTranslator(settings: SettingsService, secrets: SecretStore, f?: typeof fetch): Translator | null {
  const p = settings.get('translate.provider');
  const apiKey = secrets.get(keyName(p));
  if (!apiKey) return null;
  if (providers[p].kind === 'anthropic') return anthropicTranslator({ apiKey, model: settings.get('translate.claudeModel'), ...(f ? { fetch: f } : {}) });
  return openaiTranslator({ baseUrl: baseUrlOf(settings, p), apiKey, model: settings.get('translate.model').trim(), jsonObject: providers[p].jsonObject, ...(f ? { fetch: f } : {}) });
}

/** A page image's bytes: a cached file, a data: URI, or the remote image with its headers. Scrambled tiles can't be read. */
export async function pageImageBytes(img: PageImage, fs: Pick<FileSystem, 'readBytes'>, fetchBytes: FetchBytes, signal?: AbortSignal): Promise<Uint8Array | null> {
  if (img.tiles) return null;
  if (img.uri.startsWith('data:')) {
    const comma = img.uri.indexOf(',');
    return comma < 0 ? null : fromBase64(img.uri.slice(comma + 1));
  }
  if (/^https?:/i.test(img.uri)) {
    return fetchBytes({ url: img.uri, ...(img.method ? { method: img.method as HttpRequestSpec['method'] } : {}), ...(img.headers ? { headers: img.headers } : {}), ...(img.body ? { body: img.body } : {}) }, signal);
  }
  return fs.readBytes(img.uri);
}

export function translationFeature(o: {
  settings: SettingsService;
  secrets: SecretStore;
  store: TranslationDbStore;
  fetch?: typeof fetch;
}): TranslationFeature {
  const { settings, secrets, store } = o;
  const service = new TranslationService(store, {
    target: () => settings.get('translate.target'),
    sfx: () => settings.get('translate.sfx'),
    modelLabel: () => {
      const p = settings.get('translate.provider');
      return `${p}:${providers[p].kind === 'anthropic' ? settings.get('translate.claudeModel') : settings.get('translate.model')}`;
    },
    translator: () => makeTranslator(settings, secrets, o.fetch),
    addSpend: (usd) => settings.set('translate.spentUsd', Math.round((settings.get('translate.spentUsd') + usd) * 1e6) / 1e6),
  });
  // A different provider, model or language starts fresh (the stored pages stay, per language).
  for (const k of ['translate.provider', 'translate.claudeModel', 'translate.model', 'translate.baseUrl', 'translate.target', 'translate.sfx'] as const) {
    settings.subscribe(k, () => service.reset());
  }
  return {
    service,
    enabled: (id) => store.enabled(id),
    setEnabled: (id, on) => store.setEnabled(id, on),
    clearSeries: (id) => {
      store.clearSeries(id);
      service.reset();
    },
    hasKey: (p) => !!secrets.get(keyName(p)),
    setKey: (p, key) => {
      if (key?.trim()) secrets.set(keyName(p), key.trim());
      else secrets.delete(keyName(p));
      service.reset();
    },
    checkKey: async (p) => {
      const key = secrets.get(keyName(p));
      if (!key) throw new TranslateError('no_key', 'No API key saved');
      if (providers[p].kind === 'anthropic') await checkAnthropicKey(key, o.fetch);
      else {
        const base = baseUrlOf(settings, p);
        if (!base) throw new TranslateError('bad_request', 'Set the provider’s base URL first');
        await checkOpenAiKey(base, key, o.fetch);
      }
    },
  };
}
