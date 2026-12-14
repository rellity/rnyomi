/**
 * Plugin HTTP (spec 04 §4.1). Uses the platform fetch: on Android that is
 * React Native's OkHttp stack, whose cookie jar is shared with the WebView
 * (PLG-18), so challenge cookies solved in the WebView apply here too.
 */
import type { ChallengeSolver } from '../../../domain/sources/challenge';
import { SourceError } from '../../../domain/sources/errors';
import { DEFAULT_USER_AGENT } from '../../../domain/sources/userAgent';
import type { HttpRequestSpec } from '../../../domain/sources/types';
import { bytesToBase64, utf8Decode } from './encoding';
import { isPrivateHost } from './netGuard';
import { RateLimiter } from './RateLimiter';

export const MAX_RESPONSE_BYTES = 20 * 1024 * 1024;
export const DEFAULT_TIMEOUT_MS = 30_000;
export const MAX_TIMEOUT_MS = 60_000;

export interface HttpResponseData {
  url: string;
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

export interface HttpClientOptions {
  fetch: typeof fetch;
  /** PLG-17: false in release builds. */
  allowPrivateNetwork: boolean;
  /** Returns the User-Agent to send when the plugin does not set one. Empty = platform default. */
  userAgent: () => string;
  /** PLG-21: clears challenges in a hidden WebView, then the request is sent again. */
  challenges?: ChallengeSolver;
}

/** How much of a page the challenge check reads. */
const CHALLENGE_SNIFF_BYTES = 20_000;

export interface RequestContext {
  limiter: RateLimiter;
  defaultHeaders: Record<string, string>;
  signal?: AbortSignal;
}

/** Recognises common anti-bot interstitials (PLG-21) without depending on one vendor. */
export function isChallenge(status: number, headers: Record<string, string>, body: string): boolean {
  if (status !== 403 && status !== 503 && status !== 429) return false;
  if ((headers['cf-mitigated'] ?? '').toLowerCase() === 'challenge') return true;
  const head = body.slice(0, 20_000).toLowerCase();
  return (
    head.includes('challenge-platform') ||
    head.includes('cf-browser-verification') ||
    head.includes('<title>just a moment') ||
    head.includes('ddos-guard') ||
    head.includes('id="challenge-form"')
  );
}

function userAgentOf(headers: Record<string, string>): string {
  const key = Object.keys(headers).find((k) => k.toLowerCase() === 'user-agent');
  return key ? (headers[key] ?? '') : '';
}

function headersToRecord(h: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  h.forEach((v, k) => {
    out[k.toLowerCase()] = v;
  });
  return out;
}

function encodeBody(body: HttpRequestSpec['body'], headers: Record<string, string>): string | undefined {
  if (body === undefined) return undefined;
  const lower = Object.keys(headers).map((k) => k.toLowerCase());
  if (typeof body === 'string') return body;
  if ('form' in body) {
    if (!lower.includes('content-type')) headers['Content-Type'] = 'application/x-www-form-urlencoded';
    return Object.entries(body.form)
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join('&');
  }
  if (!lower.includes('content-type')) headers['Content-Type'] = 'application/json';
  return JSON.stringify(body.json);
}

export class HttpClient {
  constructor(private readonly opts: HttpClientOptions) {}

  checkUrl(url: string): URL {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      throw new SourceError('PLUGIN_ERROR', `invalid url "${url}"`);
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      throw new SourceError('PLUGIN_ERROR', `scheme not allowed: ${u.protocol}`);
    }
    if (!this.opts.allowPrivateNetwork && isPrivateHost(u.hostname)) {
      throw new SourceError('NETWORK', `blocked private address ${u.hostname}`);
    }
    return u;
  }

  /**
   * Sends a plugin request. A challenge page (PLG-21) is handed to the challenge
   * solver when one is available; once it is cleared the request is sent again,
   * once. Otherwise, or when it can't be cleared, it fails with CHALLENGE.
   */
  async request(ctx: RequestContext, req: HttpRequestSpec): Promise<HttpResponseData> {
    try {
      return await this.send(ctx, req);
    } catch (e) {
      const solver = this.opts.challenges;
      if (!(e instanceof SourceError) || e.code !== 'CHALLENGE' || !e.url || !solver?.available()) throw e;
      const url = e.url;
      const userAgent = userAgentOf(this.headersFor(ctx, req)) || DEFAULT_USER_AGENT;
      const cleared = await solver.solve({ url, userAgent, solved: () => this.cleared(url, userAgent, ctx.signal), signal: ctx.signal });
      if (ctx.signal?.aborted) throw new SourceError('CANCELLED');
      if (!cleared) throw e;
      return this.send(ctx, req);
    }
  }

  /** Whether `url` now answers without a challenge, with the solving WebView's User-Agent. */
  private async cleared(url: string, userAgent: string, signal?: AbortSignal): Promise<boolean> {
    const res = await this.opts.fetch(url, { headers: { 'User-Agent': userAgent }, signal });
    const bytes = new Uint8Array(await res.arrayBuffer());
    return !isChallenge(res.status, headersToRecord(res.headers), utf8Decode(bytes.subarray(0, CHALLENGE_SNIFF_BYTES)));
  }

  private headersFor(ctx: RequestContext, req: HttpRequestSpec): Record<string, string> {
    const headers: Record<string, string> = { ...ctx.defaultHeaders, ...(req.headers ?? {}) };
    const ua = this.opts.userAgent();
    if (ua && !userAgentOf(headers)) headers['User-Agent'] = ua;
    return headers;
  }

  private async send(ctx: RequestContext, req: HttpRequestSpec): Promise<HttpResponseData> {
    this.checkUrl(req.url);
    const method = req.method ?? 'GET';
    const headers = this.headersFor(ctx, req);
    const body = encodeBody(req.body, headers);
    const timeout = Math.min(Math.max(req.timeoutMs ?? DEFAULT_TIMEOUT_MS, 1), MAX_TIMEOUT_MS);

    return ctx.limiter.run(async () => {
      // The signal may have fired while this request waited for a slot.
      if (ctx.signal?.aborted) throw new SourceError('CANCELLED');
      const controller = new AbortController();
      const onAbort = () => controller.abort(ctx.signal?.reason);
      ctx.signal?.addEventListener('abort', onAbort, { once: true });
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeout);
      try {
        let res: Response;
        try {
          res = await this.opts.fetch(req.url, {
            method,
            headers,
            body,
            signal: controller.signal,
            redirect: req.followRedirects === false ? 'manual' : 'follow',
          });
        } catch (e) {
          if (ctx.signal?.aborted) throw new SourceError('CANCELLED');
          throw new SourceError('NETWORK', timedOut ? `timed out after ${timeout} ms` : e instanceof Error ? e.message : String(e));
        }
        const resHeaders = headersToRecord(res.headers);
        const declared = Number(resHeaders['content-length'] ?? '0');
        if (declared > MAX_RESPONSE_BYTES) throw new SourceError('TOO_LARGE', `${declared} bytes`);
        let buf: Uint8Array;
        try {
          buf = new Uint8Array(await res.arrayBuffer());
        } catch (e) {
          if (ctx.signal?.aborted) throw new SourceError('CANCELLED');
          throw new SourceError('NETWORK', e instanceof Error ? e.message : String(e));
        }
        if (buf.length > MAX_RESPONSE_BYTES) throw new SourceError('TOO_LARGE', `${buf.length} bytes`);

        const kind = req.responseType ?? 'text';
        const text = kind === 'base64' ? '' : utf8Decode(buf);
        if (isChallenge(res.status, resHeaders, kind === 'base64' ? utf8Decode(buf.subarray(0, CHALLENGE_SNIFF_BYTES)) : text)) {
          throw new SourceError('CHALLENGE', `HTTP ${res.status}`, res.url || req.url);
        }
        let parsed: unknown = text;
        if (kind === 'base64') parsed = bytesToBase64(buf);
        else if (kind === 'json') {
          try {
            parsed = text === '' ? null : JSON.parse(text);
          } catch {
            throw new SourceError('PARSE', `response from ${req.url} (HTTP ${res.status}) is not JSON: ${text.slice(0, 120)}`);
          }
        }
        return { url: res.url || req.url, status: res.status, headers: resHeaders, body: parsed };
      } finally {
        clearTimeout(timer);
        ctx.signal?.removeEventListener('abort', onAbort);
      }
    }, ctx.signal);
  }
}
