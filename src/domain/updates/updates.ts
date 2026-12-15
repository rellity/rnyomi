/**
 * App updates from the project's GitHub releases (SET-05, NFR-20). Pure domain
 * logic: the release lookup is injected, so nothing here touches the network.
 */

export interface Release {
  /** Version without a leading "v", e.g. "0.2.0". */
  version: string;
  name: string;
  /** Release notes (markdown as written on GitHub). */
  notes: string;
  /** The release page. */
  url: string;
  /** Direct download of the APK asset, when the release has one. */
  apkUrl: string | null;
}

export type UpdateCheck = { kind: 'update'; current: string; release: Release } | { kind: 'current'; current: string; latest: string | null };

export class UpdateCheckError extends Error {
  constructor(
    readonly reason: 'network' | 'http' | 'parse',
    message: string,
  ) {
    super(message);
    this.name = 'UpdateCheckError';
  }
}

export interface Updates {
  /** The installed version. */
  readonly current: string;
  /** Looks up the latest release. Throws UpdateCheckError. */
  check(): Promise<UpdateCheck>;
}

function parts(v: string): { nums: number[]; pre: string | null } | null {
  const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/.exec(v.trim());
  if (!m) return null;
  return { nums: [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)], pre: m[4] ?? null };
}

/** Compares two versions ("1.2.3", "v1.2", "1.2.3-beta.1"); negative when a < b. Unparsable versions sort lowest. */
export function compareVersions(a: string, b: string): number {
  const x = parts(a);
  const y = parts(b);
  if (!x || !y) return x ? 1 : y ? -1 : 0;
  for (let i = 0; i < 3; i++) if (x.nums[i] !== y.nums[i]) return x.nums[i]! - y.nums[i]!;
  // A pre-release comes before its release: 1.0.0-beta < 1.0.0.
  if (x.pre === y.pre) return 0;
  if (x.pre === null) return 1;
  if (y.pre === null) return -1;
  return x.pre.localeCompare(y.pre, undefined, { numeric: true });
}

export class UpdateService implements Updates {
  constructor(
    readonly current: string,
    private readonly latestRelease: () => Promise<Release | null>,
  ) {}

  async check(): Promise<UpdateCheck> {
    const release = await this.latestRelease();
    if (release && compareVersions(release.version, this.current) > 0) return { kind: 'update', current: this.current, release };
    return { kind: 'current', current: this.current, latest: release?.version ?? null };
  }
}

// ---- installing a release in the app (SET-06) ---------------------------------

/** Downloads APKs and hands them to the platform's package installer. */
export interface ApkInstaller {
  /** Downloads `url` to a local file, reporting progress from 0 to 1, and returns the file. */
  download(url: string, version: string, onProgress: (fraction: number) => void): Promise<string>;
  /** Opens the system package installer on the file. Resolves once the installer screen is closed. */
  install(file: string): Promise<void>;
  /** Removes downloaded APKs. */
  cleanup(): Promise<void>;
}

export type UpdaterState =
  | { kind: 'idle' }
  | { kind: 'downloading'; version: string; progress: number }
  /** Downloaded; the installer was opened (or can be opened again). */
  | { kind: 'ready'; version: string }
  | { kind: 'failed'; version: string; error: unknown };

/**
 * SET-06: downloads a release's APK inside the app and opens Android's package
 * installer on it. Without an installer (tests, other platforms) or an APK
 * asset, it opens the download in the browser as before.
 */
export class AppUpdater {
  private state: UpdaterState = { kind: 'idle' };
  private file: { version: string; path: string } | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly installer: ApkInstaller | null,
    private readonly openUrl: (url: string) => void,
  ) {}

  getState = (): UpdaterState => this.state;

  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  /** Downloads (once) and installs the release. Never throws: failures end in the 'failed' state. */
  async install(release: Release): Promise<void> {
    if (!this.installer || !release.apkUrl) {
      this.openUrl(release.apkUrl ?? release.url);
      return;
    }
    if (this.state.kind === 'downloading') return;
    try {
      let path = this.file?.version === release.version ? this.file.path : null;
      if (!path) {
        this.set({ kind: 'downloading', version: release.version, progress: 0 });
        let last = 0;
        path = await this.installer.download(release.apkUrl, release.version, (p) => {
          // Re-render at most every whole percent.
          const pct = Math.floor(Math.min(1, Math.max(0, p)) * 100) / 100;
          if (pct === last) return;
          last = pct;
          this.set({ kind: 'downloading', version: release.version, progress: pct });
        });
        this.file = { version: release.version, path };
      }
      this.set({ kind: 'ready', version: release.version });
      await this.installer.install(path);
    } catch (error) {
      this.set({ kind: 'failed', version: release.version, error });
    }
  }

  /** Clears APKs left from earlier updates (call at startup, when they are installed or abandoned). */
  cleanup(): Promise<void> {
    return this.installer?.cleanup().catch(() => undefined) ?? Promise.resolve();
  }

  private set(s: UpdaterState): void {
    this.state = s;
    this.listeners.forEach((l) => l());
  }
}
