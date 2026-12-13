/** Minimal semver (MAJOR.MINOR.PATCH, optional -prerelease ignored for ordering ties). */
export interface SemVer {
  major: number;
  minor: number;
  patch: number;
}

const RE = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

export function parseSemver(v: string): SemVer | null {
  const m = RE.exec(v.trim());
  return m ? { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) } : null;
}

export function compareSemver(a: string, b: string): number {
  const x = parseSemver(a);
  const y = parseSemver(b);
  if (!x || !y) throw new Error(`Invalid semver: ${x ? b : a}`);
  return x.major - y.major || x.minor - y.minor || x.patch - y.patch;
}

/** Host plugin API version and supported range (PLG-26). */
export const HOST_API_VERSION = '1.0.0';
export const SUPPORTED_API_MAJORS: readonly number[] = [1];

export function isApiSupported(apiVersion: string): boolean {
  const v = parseSemver(apiVersion);
  return !!v && SUPPORTED_API_MAJORS.includes(v.major) && compareSemver(apiVersion, HOST_API_VERSION) <= 0;
}
