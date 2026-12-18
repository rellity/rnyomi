/**
 * TRN-05: model providers. Claude goes through Anthropic's own Messages API; the others
 * through the OpenAI-compatible chat completions API that most providers offer.
 */

export const claudeModels = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'] as const;
export type ClaudeModel = (typeof claudeModels)[number];

export const providerIds = ['anthropic', 'openrouter', 'nanogpt', 'arli', 'openai', 'custom'] as const;
export type ProviderId = (typeof providerIds)[number];

export interface ProviderPreset {
  id: ProviderId;
  name: string;
  kind: 'anthropic' | 'openai';
  /** Base URL for OpenAI-compatible providers ('' = the user enters it). */
  baseUrl: string;
  /** Where to get an API key. */
  keyUrl: string;
  /** Example model id for the model field (OpenAI-compatible providers pick their own). */
  modelHint: string;
  /** Sends `response_format: { type: "json_object" }` (not every provider accepts it). */
  jsonObject: boolean;
}

export const providers: Record<ProviderId, ProviderPreset> = {
  anthropic: { id: 'anthropic', name: 'Anthropic (Claude)', kind: 'anthropic', baseUrl: 'https://api.anthropic.com', keyUrl: 'https://platform.claude.com', modelHint: '', jsonObject: false },
  openrouter: { id: 'openrouter', name: 'OpenRouter', kind: 'openai', baseUrl: 'https://openrouter.ai/api/v1', keyUrl: 'https://openrouter.ai/keys', modelHint: 'provider/model-name', jsonObject: true },
  nanogpt: { id: 'nanogpt', name: 'NanoGPT', kind: 'openai', baseUrl: 'https://nano-gpt.com/api/v1', keyUrl: 'https://nano-gpt.com/api', modelHint: 'model-name', jsonObject: false },
  arli: { id: 'arli', name: 'Arli AI', kind: 'openai', baseUrl: 'https://api.arliai.com/v1', keyUrl: 'https://www.arliai.com', modelHint: 'a vision model name', jsonObject: false },
  openai: { id: 'openai', name: 'OpenAI', kind: 'openai', baseUrl: 'https://api.openai.com/v1', keyUrl: 'https://platform.openai.com/api-keys', modelHint: 'model-name', jsonObject: true },
  custom: { id: 'custom', name: 'Custom (OpenAI-compatible)', kind: 'openai', baseUrl: '', keyUrl: '', modelHint: 'model-name', jsonObject: false },
};

/** Approximate USD per million tokens, for the spend estimate (Anthropic list prices). */
export const claudePrices: Record<ClaudeModel, { input: number; output: number; cacheRead: number }> = {
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01 },
};

/** Secure-store key for a provider's API key. */
export const keyName = (p: ProviderId) => `translate_key_${p}`;
