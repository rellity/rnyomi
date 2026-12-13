/**
 * One isolated QuickJS runtime per plugin (PLG-14), using the asm.js build of
 * QuickJS so it runs on Hermes without WebAssembly or native code.
 *
 *  - Limits (PLG-15): heap, stack, CPU time per call (interrupt handler) and
 *    wall time per call.
 *  - Calls are serialised per sandbox and cancellable (PLG-16).
 *
 * The sandbox knows nothing about plugins beyond the prelude protocol; host
 * functions are supplied by the caller.
 */
import variant from '@jitl/quickjs-asmjs-mjs-release-sync';
import {
  newQuickJSWASMModuleFromVariant,
  type QuickJSContext,
  type QuickJSHandle,
  type QuickJSRuntime,
  type QuickJSWASMModule,
} from 'quickjs-emscripten-core';

import { SourceError, isPluginErrorCode } from '../../../domain/sources/errors';
import { decodeBridge, encodeBridge } from '../host/encoding';
import { PRELUDE } from './prelude';

export interface SandboxLimits {
  memoryBytes: number;
  stackBytes: number;
  cpuMsPerCall: number;
  wallMsPerCall: number;
}

export const DEFAULT_LIMITS: SandboxLimits = {
  memoryBytes: 64 * 1024 * 1024,
  // The asm.js engine recurses on the host JS stack, so QuickJS's own stack
  // check must trip well before Hermes/V8 overflow (see 'deep recursion' test).
  stackBytes: 192 * 1024,
  cpuMsPerCall: 10_000,
  wallMsPerCall: 60_000,
};

/** Host functions. Async ones receive the AbortSignal of the call in progress. */
export interface HostBindings {
  sync: Record<string, (...args: unknown[]) => unknown>;
  async: Record<string, (signal: AbortSignal, ...args: unknown[]) => Promise<unknown>>;
}

let modulePromise: Promise<QuickJSWASMModule> | null = null;
export function loadQuickJs(): Promise<QuickJSWASMModule> {
  modulePromise ??= newQuickJSWASMModuleFromVariant(variant);
  return modulePromise;
}

function hostErrorPayload(e: unknown): string {
  if (e instanceof SourceError) return JSON.stringify({ code: e.code, message: e.detail ?? e.code });
  return JSON.stringify({ code: 'PLUGIN_ERROR', message: e instanceof Error ? e.message : String(e) });
}

/** Maps an engine-level failure (not a plugin-thrown error) to a SourceError. */
function engineError(dumped: unknown): SourceError {
  const msg =
    dumped && typeof dumped === 'object' && 'message' in dumped ? String((dumped as { message: unknown }).message) : String(dumped);
  return classify('PLUGIN_ERROR', msg);
}

/** Engine conditions can surface as caught errors inside the plugin; recognise them by message. */
function classify(code: string, msg: string | undefined): SourceError {
  if (/^interrupted$/i.test(msg ?? '')) return new SourceError('TIMEOUT', 'CPU time limit exceeded');
  if (/out of memory/i.test(msg ?? '')) return new SourceError('OUT_OF_MEMORY');
  if (/stack overflow/i.test(msg ?? '')) return new SourceError('PLUGIN_ERROR', 'stack overflow');
  return new SourceError(isPluginErrorCode(code) ? code : 'PLUGIN_ERROR', msg);
}

interface ActiveCall {
  controller: AbortController;
  cpuUsed: number;
}

export class QuickJsSandbox {
  private ctx: QuickJSContext;
  private api: QuickJSHandle | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private active: ActiveCall | null = null;
  private sliceStart = 0;
  private disposed = false;
  private onPump: (() => void) | null = null;
  /** Handles that must be freed before the runtime is disposed. */
  private readonly live = new Set<{ alive: boolean; dispose(): void }>();
  /** Set when the host JS engine threw inside QuickJS; the sandbox must not be reused. */
  private broken = false;

  private constructor(
    private readonly rt: QuickJSRuntime,
    private readonly bindings: HostBindings,
    readonly limits: SandboxLimits,
  ) {
    rt.setMemoryLimit(limits.memoryBytes);
    rt.setMaxStackSize(limits.stackBytes);
    // Code may only run inside an accounted call. Continuations of abandoned
    // (timed-out or cancelled) calls that wake up later are stopped at once.
    rt.setInterruptHandler(() => {
      const a = this.active;
      return !a || a.cpuUsed + (Date.now() - this.sliceStart) > this.limits.cpuMsPerCall;
    });
    this.ctx = rt.newContext();
    this.installBridges();
  }

  static async create(bindings: HostBindings, limits: Partial<SandboxLimits> = {}): Promise<QuickJsSandbox> {
    const qjs = await loadQuickJs();
    return new QuickJsSandbox(qjs.newRuntime(), bindings, { ...DEFAULT_LIMITS, ...limits });
  }

  private installBridges(): void {
    const { ctx } = this;
    const sync = ctx.newFunction('__native', (nameH, argsH) => {
      const name = ctx.getString(nameH);
      const fn = this.bindings.sync[name];
      try {
        if (!fn) throw new SourceError('PLUGIN_ERROR', `unknown host function ${name}`);
        const args = decodeBridge(JSON.parse(ctx.getString(argsH))) as unknown[];
        const result = fn(...args);
        return ctx.newString(JSON.stringify(encodeBridge(result === undefined ? null : result)));
      } catch (e) {
        return { error: ctx.newError(hostErrorPayload(e)) };
      }
    });
    ctx.setProp(ctx.global, '__native', sync);
    sync.dispose();

    const asyncFn = ctx.newFunction('__nativeAsync', (nameH, argsH) => {
      const name = ctx.getString(nameH);
      const argsJson = ctx.getString(argsH);
      const deferred = ctx.newPromise();
      this.live.add(deferred);
      const signal = this.active?.controller.signal ?? AbortSignal.abort();
      const settle = (ok: boolean, payload: string) => {
        if (this.disposed || !deferred.alive) return;
        const h = ok ? ctx.newString(payload) : ctx.newError(payload);
        if (ok) deferred.resolve(h);
        else deferred.reject(h);
        h.dispose();
        deferred.dispose();
        this.live.delete(deferred);
        this.pump();
      };
      const fn = this.bindings.async[name];
      Promise.resolve()
        .then(() => {
          if (!fn) throw new SourceError('PLUGIN_ERROR', `unknown host function ${name}`);
          return fn(signal, ...(decodeBridge(JSON.parse(argsJson)) as unknown[]));
        })
        .then(
          (r) => settle(true, JSON.stringify(encodeBridge(r === undefined ? null : r))),
          (e) => settle(false, hostErrorPayload(e)),
        );
      return deferred.handle;
    });
    ctx.setProp(ctx.global, '__nativeAsync', asyncFn);
    asyncFn.dispose();
  }

  /** Runs `fn` as a CPU-accounted slice of the active call. */
  private slice<T>(fn: () => T): T {
    if (this.broken) throw new SourceError('PLUGIN_ERROR', 'sandbox is broken');
    this.sliceStart = Date.now();
    try {
      return fn();
    } catch (e) {
      // A host-level exception (e.g. RangeError from host stack exhaustion)
      // escaped the engine. Its internal state can no longer be trusted.
      this.broken = true;
      throw new SourceError('PLUGIN_ERROR', `engine failure: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      if (this.active) this.active.cpuUsed += Date.now() - this.sliceStart;
    }
  }

  private pump(): void {
    if (this.disposed || this.broken) return;
    let res: ReturnType<QuickJSRuntime['executePendingJobs']>;
    try {
      res = this.slice(() => this.rt.executePendingJobs());
    } catch (e) {
      this.failActive(e as SourceError);
      return;
    }
    if (res.error) {
      const dumped = this.ctx.dump(res.error);
      res.error.dispose();
      this.onPump?.();
      this.failActive(engineError(dumped));
      return;
    }
    this.onPump?.();
  }

  private failActive: (e: SourceError) => void = () => {};

  /** Evaluates the prelude and the plugin bundle. Throws SourceError on failure. */
  load(bundle: string, filename = 'bundle.js'): void {
    this.active = { controller: new AbortController(), cpuUsed: 0 };
    try {
      for (const [code, name] of [
        [PRELUDE, 'prelude.js'],
        [bundle, filename],
      ] as const) {
        const r = this.slice(() => this.ctx.evalCode(code, name));
        if (r.error) {
          const dumped = this.ctx.dump(r.error);
          r.error.dispose();
          throw engineError(dumped);
        }
        r.value.dispose();
      }
      this.api = this.ctx.getProp(this.ctx.global, '__rnyomi');
      this.ctx.setProp(this.ctx.global, '__rnyomi', this.ctx.undefined);
    } finally {
      this.active = null;
    }
  }

  /** Calls plugin.meta() synchronously. */
  meta(): unknown {
    const api = this.requireApi();
    this.active = { controller: new AbortController(), cpuUsed: 0 };
    try {
      const fn = this.ctx.getProp(api, 'meta');
      const r = this.slice(() => this.ctx.callFunction(fn, api));
      fn.dispose();
      if (r.error) {
        const dumped = this.ctx.dump(r.error);
        r.error.dispose();
        throw engineError(dumped);
      }
      const json = this.ctx.getString(r.value);
      r.value.dispose();
      return JSON.parse(json);
    } finally {
      this.active = null;
    }
  }

  private requireApi(): QuickJSHandle {
    if (this.disposed) throw new SourceError('PLUGIN_ERROR', 'sandbox disposed');
    if (!this.api) throw new SourceError('PLUGIN_ERROR', 'plugin not loaded');
    return this.api;
  }

  /** Drops the cached source instance for `key` so the next call recreates it (PLG-13). */
  resetSource(key: string): void {
    this.queue = this.queue.then(() => {
      if (this.disposed || !this.api) return;
      this.active = { controller: new AbortController(), cpuUsed: 0 };
      try {
        const fn = this.ctx.getProp(this.api, 'reset');
        const k = this.ctx.newString(key);
        const r = this.slice(() => this.ctx.callFunction(fn, this.api!, k));
        k.dispose();
        fn.dispose();
        if (r.error) r.error.dispose();
        else r.value.dispose();
      } finally {
        this.active = null;
      }
    });
  }

  /**
   * Calls `method` on the source `key` with JSON-serialisable args. Calls run
   * one at a time; each gets its own CPU budget, wall-clock limit and abort
   * signal. Rejects with SourceError.
   */
  call(key: string, method: string, args: unknown[], signal?: AbortSignal): Promise<unknown> {
    const run = () => this.runCall(key, method, args, signal);
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  private runCall(key: string, method: string, args: unknown[], signal?: AbortSignal): Promise<unknown> {
    const api = this.requireApi();
    if (signal?.aborted) return Promise.reject(new SourceError('CANCELLED'));

    return new Promise<unknown>((resolve, reject) => {
      const active: ActiveCall = { controller: new AbortController(), cpuUsed: 0 };
      this.active = active;
      let done = false;
      const finish = (fn: () => void) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        if (this.active === active) this.active = null;
        this.onPump = null;
        this.failActive = () => {};
        fn();
      };
      const fail = (e: SourceError) =>
        finish(() => {
          active.controller.abort();
          reject(e);
        });
      const onAbort = () => fail(new SourceError('CANCELLED'));
      signal?.addEventListener('abort', onAbort, { once: true });
      const timer = setTimeout(() => fail(new SourceError('TIMEOUT', 'wall-clock limit exceeded')), this.limits.wallMsPerCall);
      this.failActive = fail;

      const { ctx } = this;
      const fn = ctx.getProp(api, 'call');
      const hKey = ctx.newString(key);
      const hMethod = ctx.newString(method);
      const hArgs = ctx.newString(JSON.stringify(encodeBridge(args)));
      let r: ReturnType<QuickJSContext['callFunction']>;
      try {
        r = this.slice(() => ctx.callFunction(fn, api, hKey, hMethod, hArgs));
      } catch (e) {
        [fn, hKey, hMethod, hArgs].forEach((h) => h.alive && h.dispose());
        fail(e as SourceError);
        return;
      }
      [fn, hKey, hMethod, hArgs].forEach((h) => h.dispose());
      if (r.error) {
        const dumped = ctx.dump(r.error);
        r.error.dispose();
        fail(engineError(dumped));
        return;
      }
      const promiseHandle = r.value;
      this.live.add(promiseHandle);
      let settled: { ok: boolean; value: string } | null = null;
      const check = () => {
        if (done || !promiseHandle.alive) return;
        const state = ctx.getPromiseState(promiseHandle);
        if (state.type === 'pending') return;
        if (state.type === 'fulfilled') {
          settled = { ok: true, value: ctx.getString(state.value) };
          state.value.dispose();
        } else {
          settled = { ok: false, value: JSON.stringify(ctx.dump(state.error)) };
          state.error.dispose();
        }
        promiseHandle.dispose();
        this.live.delete(promiseHandle);
        const s = settled;
        if (!s.ok) {
          fail(engineError(JSON.parse(s.value)));
          return;
        }
        const env = JSON.parse(s.value) as { ok: boolean; value?: unknown; error?: { code: string; message?: string } };
        if (env.ok) finish(() => resolve(decodeBridge(env.value)));
        else fail(classify(env.error?.code ?? 'PLUGIN_ERROR', env.error?.message));
      };
      this.onPump = check;
      this.pump();
      check();
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.active?.controller.abort();
    this.failActive(new SourceError('CANCELLED', 'sandbox disposed'));
    if (this.broken) return; // engine state is unknown; leak rather than risk aborting the shared module
    for (const h of this.live) if (h.alive) h.dispose();
    this.live.clear();
    if (this.api?.alive) this.api.dispose();
    this.ctx.dispose();
    this.rt.dispose();
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  /** True once the sandbox can no longer be used and must be recreated. */
  get isBroken(): boolean {
    return this.broken;
  }
}
