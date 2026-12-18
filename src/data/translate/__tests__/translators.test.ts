/**
 * @jest-environment node
 */
import { initDatabase } from '../../db/openDatabase';
import { openNodeDriver } from '../../db/testing/nodeDriver';
import { InMemorySettings } from '../../../domain/settings/testing/InMemorySettings';
import { keyName } from '../../../domain/translate/providers';
import { replySchema } from '../../../domain/translate/prompt';
import { anthropicTranslator, httpError } from '../anthropicTranslator';
import { openaiTranslator } from '../openaiTranslator';
import { TranslationDbStore } from '../TranslationDbStore';
import { makeTranslator, pageImageBytes, translationFeature } from '../translationFeature';

type Call = { url: string; init: { method?: string; headers: Record<string, string>; body?: string } };

function fakeFetch(reply: unknown, status = 200) {
  const calls: Call[] = [];
  const f = (async (url: string, init: Call['init']) => {
    calls.push({ url, init });
    const text = typeof reply === 'string' ? reply : JSON.stringify(reply);
    return { ok: status >= 200 && status < 300, status, text: async () => text } as unknown as Response;
  }) as unknown as typeof fetch;
  return { f, calls };
}

const input = { system: 'SYS', context: 'CTX', pages: [{ label: 'Page 1: 10×20 px', base64: 'AAAA', mime: 'image/png' }], schema: replySchema };
const reply = { pages: [{ page: 1, regions: [] }], glossary: [], summary: 's' };

describe('@req TRN-05 Claude requests', () => {
  it('sends the Messages API shape with the schema, a cached system prompt and default fallbacks', async () => {
    const { f, calls } = fakeFetch({
      stop_reason: 'end_turn',
      content: [{ type: 'text', text: JSON.stringify(reply) }],
      usage: { input_tokens: 1_000_000, output_tokens: 100_000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    });
    const out = await anthropicTranslator({ apiKey: 'sk-test', model: 'claude-opus-5-5', fetch: f }).translate(input);
    expect(out.json).toEqual(reply);
    expect(out.costUsd).toBeCloseTo(4 + 2); // $4/M in, $20/M out
    const { url, init } = calls[0]!;
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(init.headers).toMatchObject({ 'x-api-key': 'sk-test', 'anthropic-version': '2026-10-21', 'anthropic-beta': 'server-side-fallback-2026-07-01' });
    const body = JSON.parse(init.body!);
    expect(body).toMatchObject({
      model: 'claude-opus-5-5',
      fallbacks: 'default',
      system: [{ type: 'text', text: 'SYS', cache_control: { type: 'ephemeral' } }],
      output_config: { effort: 'medium', format: { type: 'json_schema' } },
    });
    expect(body.output_config.format.schema).toEqual(replySchema);
    expect(body.messages[0].content).toEqual([
      { type: 'text', text: 'CTX' },
      { type: 'text', text: 'Page 1: 10×20 px' },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } },
    ]);
    expect(body.thinking).toBeUndefined();
  });

  it('Haiku goes without fallbacks; refusals and cut-off replies are errors', async () => {
    const ok = fakeFetch({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{}' }] });
    await anthropicTranslator({ apiKey: 'k', model: 'claude-haiku-5-5', fetch: ok.f }).translate(input);
    expect(JSON.parse(ok.calls[0]!.init.body!).fallbacks).toBeUndefined();
    expect(ok.calls[0]!.init.headers['anthropic-beta']).toBeUndefined();
    const refused = fakeFetch({ stop_reason: 'refusal', content: [] });
    await expect(anthropicTranslator({ apiKey: 'k', model: 'claude-opus-5-5', fetch: refused.f }).translate(input)).rejects.toMatchObject({ reason: 'refused' });
    const cut = fakeFetch({ stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"pa' }] });
    await expect(anthropicTranslator({ apiKey: 'k', model: 'claude-opus-5-5', fetch: cut.f }).translate(input)).rejects.toMatchObject({ reason: 'parse' });
  });

  it('maps HTTP errors to reasons', async () => {
    expect(httpError(401, '{"error":{"message":"invalid x-api-key"}}')).toMatchObject({ reason: 'auth', message: 'HTTP 401: invalid x-api-key' });
    expect(httpError(429, '')).toMatchObject({ reason: 'rate' });
    expect(httpError(400, '{"error":"bad model"}')).toMatchObject({ reason: 'bad_request', message: 'HTTP 400: bad model' });
    expect(httpError(529, 'overloaded')).toMatchObject({ reason: 'server' });
    const { f } = fakeFetch({ error: { message: 'nope' } }, 401);
    await expect(anthropicTranslator({ apiKey: 'k', model: 'claude-opus-5-5', fetch: f }).translate(input)).rejects.toMatchObject({ reason: 'auth' });
  });
});

describe('@req TRN-05 OpenAI-compatible requests', () => {
  it('sends chat completions with image_url data URIs and the reply shape in the system prompt', async () => {
    const { f, calls } = fakeFetch({ choices: [{ finish_reason: 'stop', message: { content: '```json\n' + JSON.stringify(reply) + '\n```' } }] });
    const out = await openaiTranslator({ baseUrl: 'https://nano-gpt.com/api/v1/', apiKey: 'nk', model: 'vision-model', jsonObject: false, fetch: f }).translate(input);
    expect(out).toEqual({ json: reply, costUsd: null });
    const { url, init } = calls[0]!;
    expect(url).toBe('https://nano-gpt.com/api/v1/chat/completions');
    expect(init.headers.authorization).toBe('Bearer nk');
    const body = JSON.parse(init.body!);
    expect(body.model).toBe('vision-model');
    expect(body.messages[0].role).toBe('system');
    expect(body.messages[0].content).toContain('SYS');
    expect(body.messages[0].content).toContain('Reply with only a JSON object');
    expect(body.messages[1].content[2]).toEqual({ type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } });
    expect(body.response_format).toBeUndefined();
  });

  it('asks for a JSON object where the provider takes it; needs a base URL and model', async () => {
    const { f, calls } = fakeFetch({ choices: [{ message: { content: JSON.stringify(reply) } }] });
    await openaiTranslator({ baseUrl: 'https://openrouter.ai/api/v1', apiKey: 'k', model: 'm', jsonObject: true, fetch: f }).translate(input);
    expect(JSON.parse(calls[0]!.init.body!).response_format).toEqual({ type: 'json_object' });
    await expect(openaiTranslator({ baseUrl: '', apiKey: 'k', model: 'm', jsonObject: false, fetch: f }).translate(input)).rejects.toMatchObject({ reason: 'bad_request' });
    await expect(openaiTranslator({ baseUrl: 'https://x.test', apiKey: 'k', model: '', jsonObject: false, fetch: f }).translate(input)).rejects.toMatchObject({ reason: 'bad_request' });
  });
});

describe('@req TRN-05 @req TRN-06 provider choice, keys and storage', () => {
  class MemSecrets {
    m = new Map<string, string>();
    get = (k: string) => this.m.get(k) ?? null;
    set = (k: string, v: string) => void this.m.set(k, v);
    delete = (k: string) => void this.m.delete(k);
  }

  it('builds the chosen provider’s translator from the secure store', () => {
    const settings = new InMemorySettings();
    const secrets = new MemSecrets();
    expect(makeTranslator(settings, secrets)).toBeNull();
    secrets.set(keyName('anthropic'), 'sk');
    expect(makeTranslator(settings, secrets)?.coords).toBe('claude');
    settings.set('translate.provider', 'nanogpt');
    expect(makeTranslator(settings, secrets)).toBeNull(); // each provider has its own key
    secrets.set(keyName('nanogpt'), 'nk');
    expect(makeTranslator(settings, secrets)?.coords).toBe('original');
  });

  it('saves keys to the secure store and checks them with a free request', async () => {
    const settings = new InMemorySettings();
    const secrets = new MemSecrets();
    const { f, calls } = fakeFetch({ data: [] });
    const db = initDatabase(openNodeDriver());
    const feature = translationFeature({ settings, secrets, store: new TranslationDbStore(db), fetch: f });
    await expect(feature.checkKey('anthropic')).rejects.toMatchObject({ reason: 'no_key' });
    feature.setKey('anthropic', '  sk-1  ');
    expect(secrets.get(keyName('anthropic'))).toBe('sk-1');
    expect(feature.hasKey('anthropic')).toBe(true);
    await feature.checkKey('anthropic');
    expect(calls[0]!.url).toBe('https://api.anthropic.com/v1/models?limit=1');
    feature.setKey('custom', 'ck');
    await expect(feature.checkKey('custom')).rejects.toMatchObject({ reason: 'bad_request' }); // no base URL yet
    settings.set('translate.baseUrl', 'https://llm.test/v1');
    await feature.checkKey('custom');
    expect(calls[1]!.url).toBe('https://llm.test/v1/models');
    feature.setKey('anthropic', null);
    expect(feature.hasKey('anthropic')).toBe(false);
  });

  it('stores pages per language and memory per series; clearing a series forgets both', () => {
    const db = initDatabase(openNodeDriver());
    db.run("INSERT INTO source (id, name, lang) VALUES ('s', 'S', 'en')");
    db.run("INSERT INTO manga (id, sourceId, url, title) VALUES (1, 's', '/m', 'M')");
    db.run("INSERT INTO chapter (id, mangaId, url, name, sourceOrder, dateFetched) VALUES (5, 1, '/c', 'C', 0, 0)");
    const store = new TranslationDbStore(db, () => 42);
    const page = { width: 100, height: 200, regions: [{ box: { x: 1, y: 2, width: 3, height: 4 }, kind: 'speech' as const, original: 'a', translation: 'b' }] };
    store.savePage(5, 0, 'en', 'm', page);
    store.savePage(5, 0, 'en', 'm', page); // replaces
    expect(store.page(5, 0, 'en')).toEqual(page);
    expect(store.page(5, 0, 'fil')).toBeNull();
    expect([...store.chapter(5, 'en').keys()]).toEqual([0]);
    store.saveMemory(1, 'en', { glossary: [{ source: 'x', target: 'X', note: '' }], summary: 'sum' });
    expect(store.memory(1, 'en').summary).toBe('sum');
    expect(store.enabled(1)).toBe(false);
    store.setEnabled(1, true);
    expect(store.enabled(1)).toBe(true);
    store.clearSeries(1);
    expect(store.page(5, 0, 'en')).toBeNull();
    expect(store.memory(1, 'en')).toEqual({ glossary: [], summary: '' });
  });

  it('reads a page’s bytes from a data URI, a file, or the network; tiles can’t be read', async () => {
    const fs = { readBytes: jest.fn(async () => new Uint8Array([9])) };
    const net = jest.fn(async () => new Uint8Array([7]));
    expect(await pageImageBytes({ uri: 'data:image/png;base64,AQID' }, fs, net)).toEqual(new Uint8Array([1, 2, 3]));
    expect(await pageImageBytes({ uri: 'file:///cache/p.png' }, fs, net)).toEqual(new Uint8Array([9]));
    expect(await pageImageBytes({ uri: 'https://x.test/p.png', headers: { Referer: 'r' } }, fs, net)).toEqual(new Uint8Array([7]));
    expect(net).toHaveBeenCalledWith({ url: 'https://x.test/p.png', headers: { Referer: 'r' } }, undefined);
    expect(await pageImageBytes({ uri: 'file:///x', tiles: { cols: 1, rows: 1, order: [0] } }, fs, net)).toBeNull();
  });
});
