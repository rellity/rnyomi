/**
 * JavaScript evaluated inside every plugin sandbox before the plugin bundle.
 * It turns the two raw bridge functions into the documented `host` API
 * (docs/spec/04-plugin-system.md §4), then hides the raw bridges.
 *
 * Values cross the bridge as JSON; Uint8Array travels as {"__b64": "..."}.
 */
export const PRELUDE = /* js */ `
(function () {
  'use strict';
  var N = globalThis.__native;
  var NA = globalThis.__nativeAsync;
  delete globalThis.__native;
  delete globalThis.__nativeAsync;

  var A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function b64enc(u8) {
    var s = '', i = 0;
    for (; i + 2 < u8.length; i += 3) {
      var n = (u8[i] << 16) | (u8[i + 1] << 8) | u8[i + 2];
      s += A[n >> 18] + A[(n >> 12) & 63] + A[(n >> 6) & 63] + A[n & 63];
    }
    var r = u8.length - i;
    if (r === 1) { var a = u8[i] << 16; s += A[a >> 18] + A[(a >> 12) & 63] + '=='; }
    else if (r === 2) { var b = (u8[i] << 16) | (u8[i + 1] << 8); s += A[b >> 18] + A[(b >> 12) & 63] + A[(b >> 6) & 63] + '='; }
    return s;
  }
  function b64dec(str) {
    var clean = String(str).replace(/[\\s=]/g, ''), out = new Uint8Array(Math.floor(clean.length * 3 / 4));
    var buf = 0, bits = 0, o = 0;
    for (var i = 0; i < clean.length; i++) {
      var ch = clean[i] === '-' ? '+' : clean[i] === '_' ? '/' : clean[i];
      var v = A.indexOf(ch);
      if (v < 0) throw new PluginError('PLUGIN_ERROR', 'invalid base64');
      buf = (buf << 6) | v; bits += 6;
      if (bits >= 8) { bits -= 8; out[o++] = (buf >> bits) & 255; }
    }
    return out.subarray(0, o);
  }
  function enc(v) {
    if (v instanceof Uint8Array) return { __b64: b64enc(v) };
    if (Array.isArray(v)) return v.map(enc);
    if (v && typeof v === 'object') { var o = {}; for (var k in v) if (Object.prototype.hasOwnProperty.call(v, k)) o[k] = enc(v[k]); return o; }
    return v;
  }
  function dec(v) {
    if (v && typeof v === 'object') {
      if (Array.isArray(v)) return v.map(dec);
      var keys = Object.keys(v);
      if (keys.length === 1 && keys[0] === '__b64' && typeof v.__b64 === 'string') return b64dec(v.__b64);
      var o = {}; for (var i = 0; i < keys.length; i++) o[keys[i]] = dec(v[keys[i]]); return o;
    }
    return v;
  }

  class PluginError extends Error {
    constructor(code, message) { super(message || code); this.name = 'PluginError'; this.code = String(code); }
  }
  function fromHost(e) {
    var p = null;
    try { p = JSON.parse(e && e.message); } catch (_) {}
    return p && typeof p.code === 'string' ? new PluginError(p.code, p.message) : e;
  }
  function call(name) {
    var args = Array.prototype.slice.call(arguments, 1);
    var r;
    try { r = N(name, JSON.stringify(enc(args))); } catch (e) { throw fromHost(e); }
    return dec(JSON.parse(r));
  }
  function callAsync(name) {
    var args = Array.prototype.slice.call(arguments, 1);
    return NA(name, JSON.stringify(enc(args))).then(function (r) { return dec(JSON.parse(r)); }, function (e) { throw fromHost(e); });
  }

  var currentKey = null;

  class Node {
    constructor(id) { Object.defineProperty(this, '_id', { value: id }); }
    select(css) { return call('html.select', this._id, String(css)).map(function (i) { return new Node(i); }); }
    selectFirst(css) { var i = call('html.selectFirst', this._id, String(css)); return i === null ? null : new Node(i); }
    is(css) { return call('html.is', this._id, String(css)); }
    text() { return call('html.text', this._id); }
    ownText() { return call('html.ownText', this._id); }
    html() { return call('html.html', this._id); }
    outerHtml() { return call('html.outerHtml', this._id); }
    attr(name) { return call('html.attr', this._id, String(name)); }
    absUrl(name) { return call('html.absUrl', this._id, String(name)); }
    parent() { var i = call('html.parent', this._id); return i === null ? null : new Node(i); }
    children() { return call('html.children', this._id).map(function (i) { return new Node(i); }); }
    next() { var i = call('html.next', this._id); return i === null ? null : new Node(i); }
    prev() { var i = call('html.prev', this._id); return i === null ? null : new Node(i); }
  }

  function fmt(args) {
    return Array.prototype.map.call(args, function (a) {
      if (typeof a === 'string') return a;
      if (a instanceof Error) return a.name + ': ' + a.message;
      try { return JSON.stringify(a); } catch (_) { return String(a); }
    }).join(' ');
  }

  var env = {};
  Object.defineProperties(env, {
    hostVersion: { get: function () { return call('env').hostVersion; }, enumerable: true },
    apiVersion: { get: function () { return call('env').apiVersion; }, enumerable: true },
    locale: { get: function () { return call('env').locale; }, enumerable: true },
    sourceKey: { get: function () { return currentKey; }, enumerable: true },
  });

  var host = Object.freeze({
    PluginError: PluginError,
    http: Object.freeze({ request: function (req) { return callAsync('http.request', currentKey, req); } }),
    html: Object.freeze({ parse: function (html, baseUrl) { return new Node(call('html.parse', String(html), baseUrl === undefined ? null : String(baseUrl))); } }),
    url: Object.freeze({
      resolve: function (base, rel) { return call('url.resolve', String(base), String(rel)); },
      parse: function (url) { return call('url.parse', String(url)); },
      build: function (parts) { return call('url.build', parts); },
    }),
    encoding: Object.freeze({
      base64Encode: function (v) { return typeof v === 'string' ? b64enc(call('enc.utf8Encode', v)) : b64enc(v); },
      base64Decode: function (s) { return b64dec(s); },
      utf8Encode: function (s) { return call('enc.utf8Encode', String(s)); },
      utf8Decode: function (b) { return call('enc.utf8Decode', b); },
      urlEncode: function (s) { return encodeURIComponent(String(s)); },
      urlDecode: function (s) { return decodeURIComponent(String(s)); },
    }),
    crypto: Object.freeze({
      md5: function (v) { return call('crypto.md5', v); },
      sha1: function (v) { return call('crypto.sha1', v); },
      sha256: function (v) { return call('crypto.sha256', v); },
      hmacSha256: function (k, d) { return call('crypto.hmacSha256', k, d); },
      aesDecrypt: function (p) { return call('crypto.aesDecrypt', p); },
      randomBytes: function (n) { return call('crypto.randomBytes', n); },
    }),
    prefs: Object.freeze({
      get: function (key) { return call('prefs.get', currentKey, String(key)); },
      set: function (key, value) { call('prefs.set', currentKey, String(key), value === undefined ? null : value); },
    }),
    log: function (level) { call('log', String(level), fmt(Array.prototype.slice.call(arguments, 1))); },
    sleep: function (ms) { return callAsync('sleep', Number(ms) || 0); },
    env: env,
  });
  Object.defineProperty(globalThis, 'host', { value: host, writable: false, configurable: false, enumerable: false });

  var con = {};
  ['log', 'info', 'warn', 'error', 'debug'].forEach(function (lvl) {
    con[lvl] = function () { call('log', lvl === 'log' ? 'info' : lvl, fmt(arguments)); };
  });
  globalThis.console = con;

  function payload(e) {
    if (e instanceof PluginError) return { code: e.code, message: e.message };
    return { code: 'PLUGIN_ERROR', message: e && e.message ? String(e.message) : String(e) };
  }

  var sources = Object.create(null);
  function sourceFor(key) {
    var src = sources[key];
    if (!src) {
      if (!globalThis.plugin || typeof globalThis.plugin.createSource !== 'function') throw new PluginError('PLUGIN_ERROR', 'plugin.createSource is missing');
      src = globalThis.plugin.createSource(key);
      if (!src || typeof src !== 'object') throw new PluginError('PLUGIN_ERROR', 'createSource returned no source');
      sources[key] = src;
    }
    return src;
  }

  globalThis.__rnyomi = {
    meta: function () {
      if (!globalThis.plugin || typeof globalThis.plugin.meta !== 'function') throw new PluginError('PLUGIN_ERROR', 'plugin.meta is missing');
      return JSON.stringify(globalThis.plugin.meta());
    },
    call: async function (key, method, argsJson) {
      currentKey = key;
      try {
        var src = sourceFor(key);
        if (method === '__has') return JSON.stringify({ ok: true, value: typeof src[JSON.parse(argsJson)[0]] === 'function' });
        var fn = src[method];
        if (typeof fn !== 'function') return JSON.stringify({ ok: false, error: { code: 'UNSUPPORTED', message: method } });
        var r = await fn.apply(src, dec(JSON.parse(argsJson)));
        return JSON.stringify({ ok: true, value: enc(r === undefined ? null : r) });
      } catch (e) {
        return JSON.stringify({ ok: false, error: payload(e) });
      }
    },
    reset: function (key) { delete sources[key]; },
  };
})();
`;
