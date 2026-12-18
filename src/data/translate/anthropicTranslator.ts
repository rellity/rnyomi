/**
 * TRN-05: Claude through Anthropic's Messages API. Raw HTTP: the official TypeScript SDK
 * doesn't support React Native. The key is the user's own Claude Console API key.
 */
import { claudePrices, type ClaudeModel } from '../../domain/translate/providers';
import { TranslateError, type TranslateInput, type Translator } from '../../domain/translate/types';

type Fetch = typeof fetch;

const TIMEOUT_MS = 180_000;

export function anthropicTranslator(o: { apiKey: string; model: ClaudeModel; fetch?: Fetch }): Translator {
  const doFetch = o.fetch ?? fetch;
  return {
    coords: 'claude',
    async translate(input: TranslateInput, signal?: AbortSignal) {
      const content: unknown[] = [{ type: 'text', text: input.context }];
      for (const p of input.pages) {
        content.push({ type: 'text', text: p.label });
        content.push({ type: 'image', source: { type: 'base64', media_type: p.mime, data: p.base64 } });
      }
      // Haiku has no server-side fallback; Opus and Sonnet re-run a declined request on Anthropic's pick.
      const fallback = o.model !== 'claude-haiku-5-5';
      const body = {
        model: o.model,
        max_tokens: 16000,
        system: [{ type: 'text', text: input.system, cache_control: { type: 'ephemeral' } }],
        output_config: { effort: 'medium', format: { type: 'json_schema', schema: input.schema } },
        ...(fallback ? { fallbacks: 'default' } : {}),
        messages: [{ role: 'user', content }],
      };
      const res = await post(doFetch, 'https://api.anthropic.com/v1/messages', {
        'content-type': 'application/json',
        'x-api-key': o.apiKey,
        'anthropic-version': '2026-10-21',
        ...(fallback ? { 'anthropic-beta': 'server-side-fallback-2026-07-01' } : {}),
      }, body, signal);
      const msg = res as {
        stop_reason?: string;
        content?: { type: string; text?: string }[];
        usage?: { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number };
      };
      if (msg.stop_reason === 'refusal') throw new TranslateError('refused', 'The model declined to translate these pages');
      if (msg.stop_reason === 'max_tokens') throw new TranslateError('parse', 'The reply was cut off');
      const text = (msg.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('');
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        throw new TranslateError('parse', 'The model did not reply with JSON');
      }
      const u = msg.usage ?? {};
      const price = claudePrices[o.model];
      const costUsd =
        ((u.input_tokens ?? 0) * price.input + (u.cache_creation_input_tokens ?? 0) * price.input * 1.25 + (u.cache_read_input_tokens ?? 0) * price.cacheRead + (u.output_tokens ?? 0) * price.output) /
        1_000_000;
      return { json, costUsd };
    },
  };
}

/** Lists models: a free request that checks the key. */
export async function checkAnthropicKey(apiKey: string, f: Fetch = fetch): Promise<void> {
  let res: Response;
  try {
    res = await f('https://api.anthropic.com/v1/models?limit=1', { headers: { 'x-api-key': apiKey, 'anthropic-version': '2026-10-21' } });
  } catch (e) {
    throw new TranslateError('network', e instanceof Error ? e.message : String(e));
  }
  if (!res.ok) throw httpError(res.status, await res.text().catch(() => ''));
}

export async function post(f: Fetch, url: string, headers: Record<string, string>, body: unknown, signal?: AbortSignal): Promise<unknown> {
  const ctl = new AbortController();
  const onAbort = () => ctl.abort();
  signal?.addEventListener('abort', onAbort);
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await f(url, { method: 'POST', headers, body: JSON.stringify(body), signal: ctl.signal });
  } catch (e) {
    throw new TranslateError('network', signal?.aborted ? 'cancelled' : e instanceof Error ? e.message : String(e));
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
  const text = await res.text().catch(() => '');
  if (!res.ok) throw httpError(res.status, text);
  try {
    return JSON.parse(text);
  } catch {
    throw new TranslateError('parse', 'The provider sent something that isn’t JSON');
  }
}

export function httpError(status: number, body: string): TranslateError {
  let message = `HTTP ${status}`;
  try {
    const j = JSON.parse(body) as { error?: { message?: string } | string; message?: string };
    const m = typeof j.error === 'string' ? j.error : (j.error?.message ?? j.message);
    if (m) message = `${message}: ${m}`;
  } catch {
    // keep the status alone
  }
  if (status === 401 || status === 403) return new TranslateError('auth', message);
  if (status === 429) return new TranslateError('rate', message);
  if (status === 400 || status === 404 || status === 413 || status === 422) return new TranslateError('bad_request', message);
  return new TranslateError('server', message);
}
