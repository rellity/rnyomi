/**
 * Sends JS errors and warnings to the on-device log (SET-04), so they can be read in
 * Settings → Logs after the fact. Fatal JS errors are written before the app goes down.
 */
export interface LogSink {
  appendLog(level: string, message: string): void;
}

interface ErrorUtilsLike {
  getGlobalHandler(): (error: unknown, isFatal?: boolean) => void;
  setGlobalHandler(handler: (error: unknown, isFatal?: boolean) => void): void;
}

const MAX_MESSAGE = 8000;

export function formatLogArgs(args: unknown[]): string {
  const text = args
    .map((a) => {
      if (a instanceof Error) return `${a.name}: ${a.message}${a.stack ? `\n${a.stack}` : ''}`;
      if (typeof a === 'string') return a;
      try {
        return JSON.stringify(a);
      } catch {
        return String(a);
      }
    })
    .join(' ');
  return text.length > MAX_MESSAGE ? `${text.slice(0, MAX_MESSAGE)}…` : text;
}

let installed = false;

export function installLogCapture(
  sink: LogSink | null,
  target: { console: Pick<Console, 'error' | 'warn'>; ErrorUtils?: ErrorUtilsLike } = globalThis as never,
): void {
  if (!sink || installed) return;
  installed = true;
  const write = (level: string, args: unknown[]) => {
    try {
      sink.appendLog(level, formatLogArgs(args));
    } catch {
      // Logging must never break the app.
    }
  };
  for (const level of ['error', 'warn'] as const) {
    const original = target.console[level].bind(target.console);
    target.console[level] = (...args: unknown[]) => {
      write(level.toUpperCase(), args);
      original(...args);
    };
  }
  const eu = target.ErrorUtils;
  if (eu) {
    const previous = eu.getGlobalHandler();
    eu.setGlobalHandler((error, isFatal) => {
      write(isFatal ? 'FATAL' : 'ERROR', ['Uncaught JS error:', error]);
      previous(error, isFatal);
    });
  }
}

/** Tests only. */
export function resetLogCaptureForTests(): void {
  installed = false;
}
