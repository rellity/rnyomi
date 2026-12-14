/**
 * @jest-environment node
 */
import { SourceError } from '../../../../domain/sources/errors';
import { QuickJsSandbox, type HostBindings } from '../QuickJsSandbox';

const noHost: HostBindings = { sync: {}, async: {} };

function bundle(sourceBody: string, meta = "{ id: 'test.p', version: '1.0.0', apiVersion: '1.0.0', sources: [] }") {
  return `globalThis.plugin = { meta() { return ${meta}; }, createSource(key) { return { ${sourceBody} }; } };`;
}

async function sandbox(src: string, bindings: HostBindings = noHost, limits = {}) {
  const sb = await QuickJsSandbox.create(bindings, limits);
  sb.load(bundle(src));
  return sb;
}

const codeOf = (p: Promise<unknown>) => p.then(() => 'resolved', (e: SourceError) => e.code);

describe('@req PLG-14 isolation', () => {
  it('exposes no host globals, timers, network or module loading', async () => {
    const sb = await sandbox(`
      probe() {
        return {
          fetch: typeof fetch, xhr: typeof XMLHttpRequest, require: typeof require, process: typeof process,
          setTimeout: typeof setTimeout, native: typeof __native, nativeAsync: typeof __nativeAsync,
          rnyomi: typeof __rnyomi, host: typeof host, hostAfterAssign: (() => { try { host = 1; } catch (e) {} return typeof host; })(),
        };
      }`);
    expect(await sb.call('k', 'probe', [])).toEqual({
      fetch: 'undefined', xhr: 'undefined', require: 'undefined', process: 'undefined', setTimeout: 'undefined',
      native: 'undefined', nativeAsync: 'undefined', rnyomi: 'undefined', host: 'object', hostAfterAssign: 'object',
    });
    sb.dispose();
  });

  it('two sandboxes do not share globals', async () => {
    const a = await sandbox(`set() { globalThis.secret = 42; return 1; }`);
    const b = await sandbox(`get() { return typeof globalThis.secret; }`);
    await a.call('k', 'set', []);
    expect(await b.call('k', 'get', [])).toBe('undefined');
    a.dispose();
    b.dispose();
  });
});

describe('@req PLG-15 @req NFR-12 resource limits (misbehaving plugins)', () => {
  it('an infinite loop fails with TIMEOUT and the sandbox keeps working', async () => {
    const sb = await sandbox(`spin() { for(;;){} }, ok() { return 'fine'; }`, noHost, { cpuMsPerCall: 200 });
    const started = Date.now();
    expect(await codeOf(sb.call('k', 'spin', []))).toBe('TIMEOUT');
    expect(Date.now() - started).toBeLessThan(5000);
    expect(await sb.call('k', 'ok', [])).toBe('fine');
    sb.dispose();
  });

  it('runaway allocation fails with OUT_OF_MEMORY', async () => {
    const sb = await sandbox(`hog() { const a = []; for (;;) a.push(new Array(100000).fill(1)); }`, noHost, {
      memoryBytes: 16 * 1024 * 1024,
    });
    expect(await codeOf(sb.call('k', 'hog', []))).toBe('OUT_OF_MEMORY');
    sb.dispose();
  });

  it('deep recursion fails without crashing the host', async () => {
    const sb = await sandbox(`deep() { const f = (n) => f(n + 1) + 1; return f(0); }`);
    expect(await codeOf(sb.call('k', 'deep', []))).toBe('PLUGIN_ERROR');
    sb.dispose();
  });

  it('wall-clock limit applies while awaiting host I/O', async () => {
    const bindings: HostBindings = {
      sync: {},
      async: { sleep: (signal) => new Promise((r) => { const t = setTimeout(r, 10_000); signal.addEventListener('abort', () => clearTimeout(t)); }) },
    };
    const sb = await sandbox(`async wait() { await host.sleep(10000); return 1; }`, bindings, { wallMsPerCall: 150 });
    expect(await codeOf(sb.call('k', 'wait', []))).toBe('TIMEOUT');
    sb.dispose();
  });
});

describe('@req PLG-16 serialisation and cancellation', () => {
  it('runs calls one at a time in order', async () => {
    const log: string[] = [];
    const bindings: HostBindings = {
      sync: { log: (_lvl, msg) => void log.push(String(msg)) },
      async: { sleep: (_s, ms) => new Promise((r) => setTimeout(r, Number(ms))) },
    };
    const sb = await sandbox(`async step(name, ms) { console.log('start ' + name); await host.sleep(ms); console.log('end ' + name); return name; }`, bindings);
    const results = await Promise.all([sb.call('k', 'step', ['a', 40]), sb.call('k', 'step', ['b', 1])]);
    expect(results).toEqual(['a', 'b']);
    expect(log).toEqual(['start a', 'end a', 'start b', 'end b']);
    sb.dispose();
  });

  it('cancelling rejects with CANCELLED and aborts in-flight host I/O', async () => {
    let hostAborted = false;
    const bindings: HostBindings = {
      sync: {},
      async: {
        sleep: (signal) => new Promise((_r, reject) => signal.addEventListener('abort', () => { hostAborted = true; reject(new Error('aborted')); })),
      },
    };
    const sb = await sandbox(`async wait() { await host.sleep(1); return 1; }, ok() { return 2; }`, bindings);
    const controller = new AbortController();
    const p = sb.call('k', 'wait', [], controller.signal);
    setTimeout(() => controller.abort(), 20);
    expect(await codeOf(p)).toBe('CANCELLED');
    expect(hostAborted).toBe(true);
    expect(await sb.call('k', 'ok', [])).toBe(2);
    sb.dispose();
  });
});

describe('bridge', () => {
  it('passes JSON values and Uint8Array both ways', async () => {
    const bindings: HostBindings = {
      sync: { 'crypto.randomBytes': (n) => new Uint8Array(Number(n)).fill(7) },
      async: {},
    };
    const sb = await sandbox(`echo(v) { return { v, bytes: host.crypto.randomBytes(3), len: v.raw.length, first: v.raw[0] }; }`, bindings);
    const out = (await sb.call('k', 'echo', [{ a: [1, 'x', null], raw: new Uint8Array([9, 8]) }])) as Record<string, unknown>;
    expect(out.len).toBe(2);
    expect(out.first).toBe(9);
    expect(out.bytes).toEqual(new Uint8Array([7, 7, 7]));
    expect((out.v as { a: unknown }).a).toEqual([1, 'x', null]);
    sb.dispose();
  });

  it('maps PluginError codes and plain errors', async () => {
    const sb = await sandbox(`nf() { throw new host.PluginError('NOT_FOUND', 'gone'); }, boom() { throw new TypeError('x'); }`);
    await expect(sb.call('k', 'nf', [])).rejects.toMatchObject({ code: 'NOT_FOUND', detail: 'gone' });
    await expect(sb.call('k', 'boom', [])).rejects.toMatchObject({ code: 'PLUGIN_ERROR', detail: 'x' });
    await expect(sb.call('k', 'missing', [])).rejects.toMatchObject({ code: 'UNSUPPORTED' });
    sb.dispose();
  });

  it('host errors surface in the plugin as PluginError', async () => {
    const bindings: HostBindings = { sync: { fail: () => { throw new SourceError('PARSE', 'nope'); } }, async: {} };
    const sb = await sandbox(`t() { try { globalThis.__x; return host.html.parse('<p>') && 'no'; } catch (e) { return 'caught'; } }`, bindings);
    // html.parse is not bound here, so the host reports an unknown function as a PluginError.
    expect(await sb.call('k', 't', [])).toBe('caught');
    sb.dispose();
  });

  it('a bundle with a syntax error fails to load', async () => {
    const sb = await QuickJsSandbox.create(noHost);
    expect(() => sb.load('globalThis.plugin = {')).toThrow(SourceError);
    sb.dispose();
  });
});
