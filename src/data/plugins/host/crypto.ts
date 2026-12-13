/** Crypto for plugins (PLG-23), backed by the audited pure-JS @noble libraries. */
import { cbc, ctr, gcm } from '@noble/ciphers/aes.js';
import { hmac } from '@noble/hashes/hmac.js';
import { md5, sha1 } from '@noble/hashes/legacy.js';
import { sha256 } from '@noble/hashes/sha2.js';

import { SourceError } from '../../../domain/sources/errors';
import { bytesToHex, utf8Encode } from './encoding';

export type BytesLike = string | Uint8Array;
const bytes = (v: BytesLike): Uint8Array => (typeof v === 'string' ? utf8Encode(v) : v);

export const hashes = {
  md5: (v: BytesLike) => bytesToHex(md5(bytes(v))),
  sha1: (v: BytesLike) => bytesToHex(sha1(bytes(v))),
  sha256: (v: BytesLike) => bytesToHex(sha256(bytes(v))),
  hmacSha256: (key: BytesLike, data: BytesLike) => bytesToHex(hmac(sha256, bytes(key), bytes(data))),
};

export function sha256Bytes(b: Uint8Array): string {
  return bytesToHex(sha256(b));
}

export interface AesParams {
  mode: 'cbc' | 'ctr' | 'gcm';
  key: BytesLike;
  iv: BytesLike;
  data: BytesLike;
  tag?: BytesLike;
}

export function aesDecrypt(p: AesParams): Uint8Array {
  const key = bytes(p.key);
  const iv = bytes(p.iv);
  const data = bytes(p.data);
  try {
    switch (p.mode) {
      case 'cbc':
        return cbc(key, iv).decrypt(data);
      case 'ctr':
        return ctr(key, iv).decrypt(data);
      case 'gcm': {
        const sealed = p.tag ? concat(data, bytes(p.tag)) : data;
        return gcm(key, iv).decrypt(sealed);
      }
      default:
        throw new Error(`unknown mode ${String((p as { mode: unknown }).mode)}`);
    }
  } catch (e) {
    throw new SourceError('PLUGIN_ERROR', `aesDecrypt failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}

export function randomBytes(n: number): Uint8Array {
  if (!Number.isInteger(n) || n < 0 || n > 65536) throw new SourceError('PLUGIN_ERROR', 'randomBytes: 0..65536');
  const out = new Uint8Array(n);
  crypto.getRandomValues(out);
  return out;
}
