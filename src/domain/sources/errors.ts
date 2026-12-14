/** Error codes from docs/spec/04-plugin-system.md §5, plus host-side codes. */
export const pluginErrorCodes = [
  'NETWORK',
  'HTTP',
  'CHALLENGE',
  'RATE_LIMITED',
  'PARSE',
  'NOT_FOUND',
  'LOGIN_REQUIRED',
  'UNSUPPORTED',
  'TIMEOUT',
  'OUT_OF_MEMORY',
  'PLUGIN_ERROR',
  'TOO_LARGE',
  'CANCELLED',
  'SOURCE_MISSING',
  /** DL-06: less than 100 MB free. */
  'STORAGE_FULL',
] as const;

export type PluginErrorCode = (typeof pluginErrorCodes)[number];

export const isPluginErrorCode = (v: unknown): v is PluginErrorCode =>
  typeof v === 'string' && (pluginErrorCodes as readonly string[]).includes(v);

/**
 * Typed failure from a source call. `detail` holds plugin-provided text, which
 * the UI only shows under "Details" or in logs (PLG-25). `url` is set for
 * CHALLENGE / LOGIN_REQUIRED so the UI can open it in a WebView (PLG-21).
 */
export class SourceError extends Error {
  constructor(
    readonly code: PluginErrorCode,
    readonly detail?: string,
    readonly url?: string,
  ) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'SourceError';
  }
}

export function toSourceError(e: unknown): SourceError {
  if (e instanceof SourceError) return e;
  if (e instanceof Error && e.name === 'AbortError') return new SourceError('CANCELLED');
  return new SourceError('PLUGIN_ERROR', e instanceof Error ? e.message : String(e));
}

/** Errors worth retrying automatically for downloads (§5 table). */
export function isRetryable(e: SourceError): boolean {
  return ['NETWORK', 'RATE_LIMITED', 'TIMEOUT'].includes(e.code) || (e.code === 'HTTP' && /\b5\d\d\b/.test(e.detail ?? ''));
}
