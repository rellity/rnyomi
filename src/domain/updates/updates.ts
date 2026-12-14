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
