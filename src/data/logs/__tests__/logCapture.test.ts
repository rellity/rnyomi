import { formatLogArgs, installLogCapture, resetLogCaptureForTests } from '../logCapture';

describe('@req SET-04 log capture', () => {
  beforeEach(() => resetLogCaptureForTests());

  it('writes console errors and warnings to the device log and still prints them', () => {
    const lines: [string, string][] = [];
    const printed: unknown[][] = [];
    const target = { console: { error: (...a: unknown[]) => printed.push(a), warn: (...a: unknown[]) => printed.push(a) } };
    installLogCapture({ appendLog: (l, m) => lines.push([l, m]) }, target as never);
    target.console.error('boom', { a: 1 });
    target.console.warn(new Error('careful'));
    expect(lines[0]).toEqual(['ERROR', 'boom {"a":1}']);
    expect(lines[1]![0]).toBe('WARN');
    expect(lines[1]![1]).toMatch(/^Error: careful\n/);
    expect(printed).toHaveLength(2);
  });

  it('records fatal JS errors before the previous handler runs', () => {
    const order: string[] = [];
    let handler: (e: unknown, fatal?: boolean) => void = () => order.push('previous');
    const ErrorUtils = { getGlobalHandler: () => handler, setGlobalHandler: (h: typeof handler) => (handler = h) };
    installLogCapture({ appendLog: (l) => order.push(l) }, { console: { error: () => undefined, warn: () => undefined }, ErrorUtils } as never);
    handler(new TypeError('x is undefined'), true);
    expect(order).toEqual(['FATAL', 'previous']);
  });

  it('never throws when the sink fails, and does nothing without one', () => {
    const target = { console: { error: jest.fn(), warn: jest.fn() } };
    installLogCapture(null, target as never);
    installLogCapture({ appendLog: () => { throw new Error('disk full'); } }, target as never);
    expect(() => target.console.error('still fine')).not.toThrow();
  });

  it('caps very long messages', () => {
    expect(formatLogArgs(['x'.repeat(20_000)]).length).toBeLessThan(8_100);
  });
});
