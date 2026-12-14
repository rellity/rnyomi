/** Builds Mihon store (index_v2) protobuf fixtures for tests. */
// ---- a tiny protobuf writer for fixtures -----------------------------------------
const enc = new TextEncoder();
function varint(n: bigint): number[] {
  const out: number[] = [];
  let v = BigInt.asUintN(64, n);
  do {
    let b = Number(v & 0x7fn);
    v >>= 7n;
    if (v) b |= 0x80;
    out.push(b);
  } while (v);
  return out;
}
const key = (no: number, wire: number) => varint(BigInt((no << 3) | wire));
const int = (no: number, v: number | bigint) => [...key(no, 0), ...varint(BigInt(v))];
const bytes = (no: number, b: number[] | Uint8Array) => [...key(no, 2), ...varint(BigInt(b.length)), ...b];
const str = (no: number, s: string) => bytes(no, enc.encode(s));

export const KEY = '9add655a78e96c4ec7a53ef89dccb557cb5d767489fac5e785d671a5a75d4da2';
export const source = (id: bigint, name: string, lang: string, url: string) => [...int(1, id), ...str(2, name), ...str(3, lang), ...str(4, url)];
export const extension = (o: { name: string; pkg: string; lib?: string; cw?: number; sources: number[][] }) => [
  ...str(1, o.name),
  ...str(2, o.pkg),
  ...bytes(3, [...str(1, `https://example.test/apk/${o.pkg}.apk`), ...str(2, `https://example.test/icon/${o.pkg}.png`)]),
  ...str(4, o.lib ?? '1.6'),
  ...int(5, 106001),
  ...str(6, '1.6.1'),
  ...int(7, o.cw ?? 1),
  ...o.sources.flatMap((s) => bytes(8, s)),
];
export function store(exts: number[][]): Uint8Array {
  return new Uint8Array([
    ...str(1, 'Test Store'),
    ...str(2, 'TST'),
    ...str(3, KEY),
    ...bytes(4, str(1, 'https://example.test')),
    ...bytes(101, exts.flatMap((e) => bytes(1, e))),
  ]);
}

