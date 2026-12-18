/**
 * TRN-05: providers with an OpenAI-compatible chat completions API (OpenRouter, NanoGPT,
 * Arli AI, OpenAI, or any custom base URL). The model must accept images.
 */
import { extractJson, replyShapeText } from '../../domain/translate/prompt';
import { TranslateError, type TranslateInput, type Translator } from '../../domain/translate/types';
import { httpError, post } from './anthropicTranslator';

type Fetch = typeof fetch;

export function openaiTranslator(o: { baseUrl: string; apiKey: string; model: string; jsonObject: boolean; fetch?: Fetch }): Translator {
  const doFetch = o.fetch ?? fetch;
  const base = o.baseUrl.replace(/\/+$/, '');
  return {
    coords: 'original',
    async translate(input: TranslateInput, signal?: AbortSignal) {
      if (!base) throw new TranslateError('bad_request', 'Set the provider’s base URL in settings');
      if (!o.model) throw new TranslateError('bad_request', 'Set a model in settings');
      const content: unknown[] = [{ type: 'text', text: input.context }];
      for (const p of input.pages) {
        content.push({ type: 'text', text: p.label });
        content.push({ type: 'image_url', image_url: { url: `data:${p.mime};base64,${p.base64}` } });
      }
      const body = {
        model: o.model,
        max_tokens: 16000,
        messages: [
          { role: 'system', content: `${input.system}\n\n${replyShapeText}` },
          { role: 'user', content },
        ],
        ...(o.jsonObject ? { response_format: { type: 'json_object' } } : {}),
      };
      const res = (await post(doFetch, `${base}/chat/completions`, { 'content-type': 'application/json', authorization: `Bearer ${o.apiKey}` }, body, signal)) as {
        choices?: { message?: { content?: string | { type: string; text?: string }[]; refusal?: string | null }; finish_reason?: string }[];
      };
      const choice = res.choices?.[0];
      if (!choice?.message) throw new TranslateError('parse', 'The provider sent no reply');
      if (choice.message.refusal) throw new TranslateError('refused', choice.message.refusal);
      if (choice.finish_reason === 'length') throw new TranslateError('parse', 'The reply was cut off');
      const c = choice.message.content;
      const text = typeof c === 'string' ? c : (c ?? []).map((p) => p.text ?? '').join('');
      return { json: extractJson(text), costUsd: null };
    },
  };
}

/** Lists models: checks the base URL and key. */
export async function checkOpenAiKey(baseUrl: string, apiKey: string, f: Fetch = fetch): Promise<void> {
  const base = baseUrl.replace(/\/+$/, '');
  let res: Response;
  try {
    res = await f(`${base}/models`, { headers: { authorization: `Bearer ${apiKey}` } });
  } catch (e) {
    throw new TranslateError('network', e instanceof Error ? e.message : String(e));
  }
  if (!res.ok) throw httpError(res.status, await res.text().catch(() => ''));
}
