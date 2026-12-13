/** URL helpers for plugins (spec 04 §4.3). Requires a WHATWG URL implementation (polyfilled on device). */
import { SourceError } from '../../../domain/sources/errors';

export interface ParsedUrl {
  protocol: string;
  host: string;
  path: string;
  query: Record<string, string[]>;
  hash: string;
}

export function resolveUrl(base: string, rel: string): string {
  try {
    return new URL(rel, base).toString();
  } catch {
    throw new SourceError('PLUGIN_ERROR', `cannot resolve "${rel}" against "${base}"`);
  }
}

export function parseUrl(url: string): ParsedUrl {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new SourceError('PLUGIN_ERROR', `invalid url "${url}"`);
  }
  const query: Record<string, string[]> = {};
  u.searchParams.forEach((value, key) => {
    (query[key] ??= []).push(value);
  });
  return {
    protocol: u.protocol.replace(/:$/, ''),
    host: u.host,
    path: u.pathname,
    query,
    hash: u.hash.replace(/^#/, ''),
  };
}

export interface BuildUrlInput {
  base: string;
  path?: string;
  query?: Record<string, string | string[] | undefined>;
  hash?: string;
}

/** Query values are percent-encoded; arrays repeat the key; empty values are omitted. */
export function buildUrl({ base, path, query, hash }: BuildUrlInput): string {
  const u = new URL(path ?? '', base);
  const parts: string[] = [];
  for (const [k, v] of Object.entries(query ?? {})) {
    const values = Array.isArray(v) ? v : v === undefined ? [] : [v];
    for (const val of values) {
      if (val === '' || val === undefined) continue;
      parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(val)}`);
    }
  }
  const existing = u.search.replace(/^\?/, '');
  const search = [existing, ...parts].filter(Boolean).join('&');
  const origin = `${u.protocol}//${u.host}`;
  return `${origin}${u.pathname}${search ? `?${search}` : ''}${hash ? `#${encodeURIComponent(hash)}` : ''}`;
}
