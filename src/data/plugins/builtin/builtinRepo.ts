/**
 * The rnyomi built-in plugin repo (plugins/ in the source tree). Its address is never fetched:
 * requests under it are answered from the app bundle, so its plugins install through the normal
 * repo flow (index, sha256 check, sandbox) without any hosting.
 */
import { BUILTIN_REPO_BASE } from '../../../domain/plugins/builtin';
import { utf8Encode } from '../host/encoding';
import { BUILTIN_FILES } from './catalog.generated';

export { BUILTIN_REPO_BASE, BUILTIN_REPO_URL } from '../../../domain/plugins/builtin';

const urlOf = (input: Parameters<typeof fetch>[0]): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : (input as { url: string }).url;

/** Wraps `fetch` so requests to the built-in repo come from the bundle. */
export function withBuiltinRepo(inner: typeof fetch): typeof fetch {
  return (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const url = urlOf(input);
    if (!url.startsWith(BUILTIN_REPO_BASE)) return inner(input, init);
    const name = decodeURIComponent(url.slice(BUILTIN_REPO_BASE.length).split(/[?#]/)[0] ?? '');
    const text = Object.prototype.hasOwnProperty.call(BUILTIN_FILES, name) ? BUILTIN_FILES[name] : undefined;
    const bytes = text === undefined ? new Uint8Array() : utf8Encode(text);
    const status = text === undefined ? 404 : 200;
    return {
      ok: status === 200,
      status,
      url,
      headers: { get: (h: string) => (h.toLowerCase() === 'content-length' ? String(bytes.length) : h.toLowerCase() === 'content-type' ? (name.endsWith('.json') ? 'application/json' : 'text/javascript') : null) },
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      text: async () => text ?? '',
    } as unknown as Response;
  }) as typeof fetch;
}
