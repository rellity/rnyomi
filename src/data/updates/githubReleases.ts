import { UpdateCheckError, type Release } from '../../domain/updates/updates';

/** The repository whose releases carry the app's APKs (built by .github/workflows/release.yml). */
export const RELEASES_REPO = 'rellity/rnyomi';

type Fetch = (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

/**
 * Reads the latest published (non-draft, non-pre-release) release through the
 * GitHub REST API. Resolves null when the repository has no release yet.
 */
export function githubLatestRelease(fetch: Fetch, repo = RELEASES_REPO, timeoutMs = 15_000): () => Promise<Release | null> {
  return async () => {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
    let res;
    try {
      res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
        signal: ctl?.signal,
      });
    } catch (e) {
      throw new UpdateCheckError('network', e instanceof Error ? e.message : String(e));
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (res.status === 404) return null;
    if (!res.ok) throw new UpdateCheckError('http', `HTTP ${res.status}`);
    let body: unknown;
    try {
      body = await res.json();
    } catch (e) {
      throw new UpdateCheckError('parse', e instanceof Error ? e.message : String(e));
    }
    return parseRelease(body);
  };
}

export function parseRelease(body: unknown): Release {
  const r = (body ?? {}) as Record<string, unknown>;
  const tag = typeof r.tag_name === 'string' ? r.tag_name.trim() : '';
  if (!tag) throw new UpdateCheckError('parse', 'release has no tag');
  const assets = Array.isArray(r.assets) ? (r.assets as Record<string, unknown>[]) : [];
  const apk = assets.find((a) => typeof a.name === 'string' && a.name.toLowerCase().endsWith('.apk') && typeof a.browser_download_url === 'string');
  const version = tag.replace(/^v/i, '');
  return {
    version,
    name: typeof r.name === 'string' && r.name.trim() ? r.name.trim() : tag,
    notes: typeof r.body === 'string' ? r.body : '',
    url: typeof r.html_url === 'string' ? r.html_url : `https://github.com/${RELEASES_REPO}/releases/tag/${tag}`,
    apkUrl: apk ? (apk.browser_download_url as string) : null,
  };
}
