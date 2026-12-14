/**
 * @jest-environment node
 *
 * NFR-16 (unit-level): seeded fuzzing of the sandbox bridge. Every call must
 * settle with a value or a typed SourceError, and the sandbox must keep
 * answering afterwards. A longer run can be done with FUZZ_ITERATIONS.
 */
import { SourceError } from '../../../../domain/sources/errors';
import { QuickJsSandbox, type HostBindings } from '../QuickJsSandbox';

jest.setTimeout(120_000);

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FRAGMENTS = [
  'return 1',
  'return null',
  'return undefined',
  'return "\\u0000\\ud800 odd \\uffff"',
  'return { a: [1, { b: "x" }], c: -0, d: 1e308 * 10 }',
  'const o = {}; o.self = o; return o',
  'return new Uint8Array([1, 2, 3, 255])',
  'return Symbol("s")',
  'return () => 1',
  'throw new Error("boom")',
  'throw "plain string"',
  'throw { code: "NETWORK" }',
  'throw new PluginError("PARSE", "bad")',
  'throw new PluginError("NOT_A_CODE", "bad")',
  'return Promise.reject(new Error("async boom"))',
  'return new Promise(() => {})',
  'let a = []; for (let i = 0; i < 1e5; i++) a.push(i); return a.length',
  'return JSON.parse("{")',
  'return host.native("does.not.exist")',
  'return BigInt(1)',
  'return [undefined, NaN, Infinity]',
  'return "x".repeat(1 << 20).length',
  'return arguments[0]',
  'return arguments.length',
  // deep recursion and malformed DTOs (NFR-16)
  'function f(n) { return f(n + 1) + 1; } return f(0)',
  'let o = {}; for (let i = 0; i < 5000; i++) o = { o }; return o',
  'return { items: "not an array", hasNextPage: "yes" }',
  'return { title: 42, url: null, chapters: [{}, null, 3] }',
  'return new Proxy({}, { get() { throw new Error("trap"); }, ownKeys() { throw new Error("trap"); } })',
];

const bindings: HostBindings = {
  sync: { echo: (v: unknown) => v, fail: () => { throw new SourceError('HTTP', 'nope'); } },
  async: { later: async (_s, v: unknown) => v },
};

function randomArg(r: () => number, depth = 0): unknown {
  const k = Math.floor(r() * (depth > 2 ? 5 : 8));
  switch (k) {
    case 0: return null;
    case 1: return Math.floor(r() * 1e9) - 5e8;
    case 2: return r() < 0.5;
    case 3: return String.fromCharCode(...Array.from({ length: Math.floor(r() * 20) }, () => Math.floor(r() * 0xffff)));
    case 4: return new Uint8Array(Array.from({ length: Math.floor(r() * 16) }, () => Math.floor(r() * 256)));
    case 5: return Array.from({ length: Math.floor(r() * 4) }, () => randomArg(r, depth + 1));
    default: return Object.fromEntries(Array.from({ length: Math.floor(r() * 4) }, (_, i) => [`k${i}`, randomArg(r, depth + 1)]));
  }
}

describe('@req NFR-16 sandbox fuzzing', () => {
  it('random method bodies and arguments never escape as untyped errors', async () => {
    const iterations = Number(process.env.FUZZ_ITERATIONS ?? 60);
    const r = rng(Number(process.env.FUZZ_SEED ?? 20261214));
    const methods = FRAGMENTS.map((f, i) => `m${i}() { ${f}; }`).join(',\n');
    const sb = await QuickJsSandbox.create(bindings, { cpuMsPerCall: 300, wallMsPerCall: 300 });
    sb.load(`globalThis.plugin = { meta() { return { id: 'fuzz', version: '1.0.0', apiVersion: '1.0.0', sources: [] }; }, createSource() { return { ${methods}, ok() { return 'ok'; } }; } };`);
    const outcomes = new Map<string, number>();
    for (let i = 0; i < iterations; i++) {
      const m = Math.floor(r() * FRAGMENTS.length);
      const args = Array.from({ length: Math.floor(r() * 3) }, () => randomArg(r));
      let outcome: string;
      try {
        await sb.call('k', `m${m}`, args);
        outcome = 'ok';
      } catch (e) {
        expect(e).toBeInstanceOf(SourceError);
        outcome = (e as SourceError).code;
      }
      outcomes.set(outcome, (outcomes.get(outcome) ?? 0) + 1);
      expect(await sb.call('k', 'ok', [])).toBe('ok');
    }
    expect(outcomes.get('ok')).toBeGreaterThan(0);
    expect([...outcomes.keys()].filter((k) => k !== 'ok').length).toBeGreaterThan(0);
    sb.dispose();
  });
});
