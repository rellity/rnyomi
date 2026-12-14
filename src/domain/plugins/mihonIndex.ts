/**
 * Mihon extension repos (docs/spec/04b-mihon-extensions.md §1, MHN-01).
 *
 * A repo URL may point at:
 * - `repo.json`: `{ meta: { name, signingKeyFingerprint }, index_v2? }`. With `index_v2` the
 *   store index lives there; without it the legacy `index.min.json` next to it is used.
 * - the store index itself (`index.pb`): protobuf, often gzipped, or the same message as JSON.
 * - a legacy `index.min.json` (a JSON array), whose `repo.json` sibling carries the signing key.
 *
 * Field numbers follow Mihon's NetworkExtensionStore (Apache-2.0).
 */
import { gunzipSync } from 'fflate';

import { RepoValidationError, type MihonListing, type PluginListing, type RepoIndex } from './types';

export const MIHON_PLUGIN_PREFIX = 'mihon:';
export const MIHON_SUPPORTED_LIBS = ['1.6'];

export const mihonPluginId = (pkg: string) => `${MIHON_PLUGIN_PREFIX}${pkg}`;
export const isMihonPluginId = (id: string | null | undefined): boolean => !!id && id.startsWith(MIHON_PLUGIN_PREFIX);
export const isMihonLibSupported = (lib: string) => MIHON_SUPPORTED_LIBS.includes(lib);

/** What the first fetch of a repo URL turned out to be. */
export type MihonDocument =
  | { type: 'store'; index: RepoIndex; signingKey: string }
  | { type: 'repoJson'; name: string | null; signingKey: string | null; indexV2: string | null }
  | { type: 'legacyList'; entries: unknown[] }
  | { type: 'notMihon' };

// ---- protobuf --------------------------------------------------------------------

type Field = { no: number; wire: number; int?: bigint; bytes?: Uint8Array };

class ProtoReader {
  private pos = 0;
  constructor(private readonly buf: Uint8Array) {}

  private varint(): bigint {
    let result = 0n;
    let shift = 0n;
    for (;;) {
      if (this.pos >= this.buf.length) throw new RepoValidationError(['bad_protobuf']);
      const b = this.buf[this.pos++]!;
      result |= BigInt(b & 0x7f) << shift;
      if (!(b & 0x80)) return result;
      shift += 7n;
      if (shift > 70n) throw new RepoValidationError(['bad_protobuf']);
    }
  }

  *fields(): Generator<Field> {
    while (this.pos < this.buf.length) {
      const key = Number(this.varint());
      const no = key >>> 3;
      const wire = key & 7;
      if (wire === 0) yield { no, wire, int: this.varint() };
      else if (wire === 2) {
        const len = Number(this.varint());
        if (this.pos + len > this.buf.length) throw new RepoValidationError(['bad_protobuf']);
        yield { no, wire, bytes: this.buf.subarray(this.pos, this.pos + len) };
        this.pos += len;
      } else if (wire === 1) this.pos += 8;
      else if (wire === 5) this.pos += 4;
      else throw new RepoValidationError(['bad_protobuf']);
    }
  }
}

const utf8 = new TextDecoder();
const str = (f: Field) => (f.bytes ? utf8.decode(f.bytes) : '');
const sub = (f: Field) => new ProtoReader(f.bytes ?? new Uint8Array());

interface RawSource {
  id: string;
  name: string;
  lang: string;
  baseUrl: string;
}

interface RawExtension {
  name: string;
  pkg: string;
  apkUrl: string;
  iconUrl: string | null;
  lib: string;
  versionCode: number;
  versionName: string;
  contentWarning: MihonListing['contentWarning'];
  sources: RawSource[];
}

const WARNINGS = ['safe', 'safe', 'mixed', 'nsfw'] as const; // UNSPECIFIED counts as safe

function decodeSource(r: ProtoReader): RawSource {
  const s: RawSource = { id: '0', name: '', lang: '', baseUrl: '' };
  for (const f of r.fields()) {
    if (f.no === 1 && f.int !== undefined) s.id = BigInt.asIntN(64, f.int).toString();
    else if (f.no === 2) s.name = str(f);
    else if (f.no === 3) s.lang = str(f);
    else if (f.no === 4) s.baseUrl = str(f);
  }
  return s;
}

function decodeExtension(r: ProtoReader): RawExtension {
  const e: RawExtension = { name: '', pkg: '', apkUrl: '', iconUrl: null, lib: '', versionCode: 0, versionName: '', contentWarning: 'safe', sources: [] };
  for (const f of r.fields()) {
    switch (f.no) {
      case 1:
        e.name = str(f);
        break;
      case 2:
        e.pkg = str(f);
        break;
      case 3:
        for (const g of sub(f).fields()) {
          if (g.no === 1) e.apkUrl = str(g);
          else if (g.no === 2) e.iconUrl = str(g) || null;
        }
        break;
      case 4:
        e.lib = str(f);
        break;
      case 5:
        e.versionCode = Number(f.int ?? 0n);
        break;
      case 6:
        e.versionName = str(f);
        break;
      case 7:
        e.contentWarning = WARNINGS[Number(f.int ?? 0n)] ?? 'safe';
        break;
      case 8:
        e.sources.push(decodeSource(sub(f)));
        break;
    }
  }
  return e;
}

function decodeStore(bytes: Uint8Array): { name: string; signingKey: string; extensions: RawExtension[]; listUrl: string | null } {
  let name = '';
  let signingKey = '';
  let listUrl: string | null = null;
  const extensions: RawExtension[] = [];
  for (const f of new ProtoReader(bytes).fields()) {
    if (f.no === 1) name = str(f);
    else if (f.no === 3) signingKey = str(f);
    else if (f.no === 101) {
      for (const g of sub(f).fields()) if (g.no === 1) extensions.push(decodeExtension(sub(g)));
    } else if (f.no === 102) listUrl = str(f);
  }
  return { name, signingKey, extensions, listUrl };
}

// ---- JSON forms -------------------------------------------------------------------

const asRecord = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const asString = (v: unknown) => (typeof v === 'string' ? v : '');
const jsonWarning = (v: unknown): MihonListing['contentWarning'] => {
  const s = asString(v).toUpperCase();
  return s.endsWith('NSFW') ? 'nsfw' : s.endsWith('MIXED') ? 'mixed' : 'safe';
};

function storeFromJson(d: Record<string, unknown>): ReturnType<typeof decodeStore> {
  const list = asRecord(d.extensionList).extensions;
  return {
    name: asString(d.name),
    signingKey: asString(d.signingKey),
    listUrl: asString(d.extensionListUrl) || null,
    extensions: (Array.isArray(list) ? list : []).map((x) => {
      const e = asRecord(x);
      const res = asRecord(e.resources);
      return {
        name: asString(e.name),
        pkg: asString(e.packageName),
        apkUrl: asString(res.apkUrl),
        iconUrl: asString(res.iconUrl) || null,
        lib: asString(e.extensionLib),
        versionCode: Number(e.versionCode ?? 0),
        versionName: asString(e.versionName),
        contentWarning: jsonWarning(e.contentWarning),
        sources: (Array.isArray(e.sources) ? e.sources : []).map((y) => {
          const s = asRecord(y);
          return { id: String(s.id ?? '0'), name: asString(s.name), lang: asString(s.language), baseUrl: asString(s.homeUrl) };
        }),
      };
    }),
  };
}

/** Legacy `index.min.json` entries: `{ name, pkg, apk, lang, code, version, nsfw, sources }`. */
export function legacyEntriesToIndex(entries: unknown[], baseUrl: string, name: string, signingKey: string): RepoIndex {
  const exts: RawExtension[] = entries.map((x) => {
    const e = asRecord(x);
    const version = asString(e.version);
    const pkg = asString(e.pkg);
    const sources = Array.isArray(e.sources) ? e.sources : [];
    return {
      name: asString(e.name).replace(/^Tachiyomi: /, ''),
      pkg,
      apkUrl: `${baseUrl}/apk/${asString(e.apk)}`,
      iconUrl: `${baseUrl}/icon/${pkg}.png`,
      lib: version.slice(0, version.lastIndexOf('.')),
      versionCode: Number(e.code ?? 0),
      versionName: version,
      contentWarning: e.nsfw === 1 ? 'nsfw' : 'safe',
      sources: sources.map((y) => {
        const s = asRecord(y);
        return { id: String(s.id ?? '0'), name: asString(s.name), lang: asString(s.lang), baseUrl: asString(s.baseUrl) };
      }),
    };
  });
  return toIndex(name, signingKey, exts);
}

// ---- mapping ------------------------------------------------------------------------

/** Mihon's multi-language codes (`mul`, `all`) map to rnyomi's `multi`; unknown ones to `other`. */
export const legacyLang = (lang: string) => (lang === 'mul' || lang === 'all' ? 'multi' : lang === 'und' || lang === '' ? 'other' : lang);

function toIndex(name: string, signingKey: string, exts: RawExtension[]): RepoIndex {
  const plugins: PluginListing[] = exts
    .filter((e) => e.pkg && e.apkUrl)
    .map((e) => {
      const langs = [...new Set(e.sources.map((s) => legacyLang(s.lang)))];
      return {
        id: mihonPluginId(e.pkg),
        name: e.name || e.pkg,
        version: e.versionName,
        apiVersion: e.lib,
        lang: langs.length === 1 ? langs[0]! : 'multi',
        nsfw: e.contentWarning === 'nsfw',
        bundleUrl: e.apkUrl,
        iconUrl: e.iconUrl,
        sha256: signingKey.toLowerCase(),
        sources: e.sources.map((s) => ({ key: s.id, name: s.name, lang: legacyLang(s.lang) })),
        minHostVersion: null,
        mihon: { pkg: e.pkg, versionCode: e.versionCode, signingKey: signingKey.toLowerCase(), contentWarning: e.contentWarning },
      };
    });
  return { name: name || 'Mihon repo', plugins };
}

const isGzip = (b: Uint8Array) => b.length > 2 && b[0] === 0x1f && b[1] === 0x8b;

/** Classifies and decodes a fetched document. JS plugin indexes come back as `notMihon`. */
export function parseMihonDocument(raw: Uint8Array): MihonDocument {
  let bytes = raw;
  if (isGzip(bytes)) {
    try {
      bytes = gunzipSync(bytes);
    } catch {
      throw new RepoValidationError(['bad_gzip']);
    }
  }
  const first = bytes.find((b) => b !== 0x20 && b !== 0x0a && b !== 0x0d && b !== 0x09 && b !== 0xef && b !== 0xbb && b !== 0xbf);
  if (first === 0x5b /* [ */) {
    const doc = JSON.parse(utf8.decode(bytes)) as unknown;
    return Array.isArray(doc) ? { type: 'legacyList', entries: doc } : { type: 'notMihon' };
  }
  if (first === 0x7b /* { */) {
    let doc: Record<string, unknown>;
    try {
      doc = asRecord(JSON.parse(utf8.decode(bytes)));
    } catch {
      return { type: 'notMihon' };
    }
    if ('formatVersion' in doc || 'plugins' in doc) return { type: 'notMihon' };
    if ('meta' in doc || 'index_v2' in doc) {
      const meta = asRecord(doc.meta);
      return {
        type: 'repoJson',
        name: asString(meta.name) || null,
        signingKey: asString(meta.signingKeyFingerprint).toLowerCase() || null,
        indexV2: asString(doc.index_v2) || null,
      };
    }
    if ('extensionList' in doc || 'signingKey' in doc) {
      const s = storeFromJson(doc);
      return { type: 'store', index: toIndex(s.name, s.signingKey, s.extensions), signingKey: s.signingKey.toLowerCase() };
    }
    return { type: 'notMihon' };
  }
  const s = decodeStore(bytes);
  if (!s.signingKey) throw new RepoValidationError(['bad_protobuf']);
  if (s.listUrl && s.extensions.length === 0) throw new RepoValidationError(['unsupported_store: separate extension list']);
  return { type: 'store', index: toIndex(s.name, s.signingKey, s.extensions), signingKey: s.signingKey.toLowerCase() };
}
