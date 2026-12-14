import { UpdateCheckError } from '../../../domain/updates/updates';
import { githubLatestRelease, parseRelease } from '../githubReleases';

const body = {
  tag_name: 'v0.2.0',
  name: 'rnyomi 0.2.0',
  body: '## Changes\n- icons',
  html_url: 'https://github.com/rellity/rnyomi/releases/tag/v0.2.0',
  assets: [
    { name: 'checksums.txt', browser_download_url: 'https://x/checksums.txt' },
    { name: 'rnyomi-0.2.0.apk', browser_download_url: 'https://x/rnyomi-0.2.0.apk' },
  ],
};

function fetchReturning(status: number, json: unknown = body) {
  const calls: { url: string; headers?: Record<string, string> }[] = [];
  const fetch = async (url: string, init?: { headers?: Record<string, string> }) => {
    calls.push({ url, headers: init?.headers });
    return { ok: status >= 200 && status < 300, status, json: async () => json };
  };
  return { fetch, calls };
}

describe('@req SET-05 GitHub latest release', () => {
  it('reads the version, notes and APK asset of the latest release', async () => {
    const { fetch, calls } = fetchReturning(200);
    expect(await githubLatestRelease(fetch)()).toEqual({
      version: '0.2.0',
      name: 'rnyomi 0.2.0',
      notes: '## Changes\n- icons',
      url: 'https://github.com/rellity/rnyomi/releases/tag/v0.2.0',
      apkUrl: 'https://x/rnyomi-0.2.0.apk',
    });
    expect(calls[0]!.url).toBe('https://api.github.com/repos/rellity/rnyomi/releases/latest');
    expect(calls[0]!.headers?.Accept).toBe('application/vnd.github+json');
  });

  it('treats a repository without releases as nothing to offer', async () => {
    expect(await githubLatestRelease(fetchReturning(404).fetch)()).toBeNull();
  });

  it('maps failures to typed errors', async () => {
    await expect(githubLatestRelease(fetchReturning(500).fetch)()).rejects.toMatchObject({ reason: 'http', message: 'HTTP 500' });
    await expect(githubLatestRelease(fetchReturning(200, { name: 'no tag' }).fetch)()).rejects.toMatchObject({ reason: 'parse' });
    const offline = async () => {
      throw new TypeError('Network request failed');
    };
    await expect(githubLatestRelease(offline)()).rejects.toBeInstanceOf(UpdateCheckError);
    await expect(githubLatestRelease(offline)()).rejects.toMatchObject({ reason: 'network' });
  });

  it('falls back to the release page when there is no APK', () => {
    expect(parseRelease({ tag_name: '0.3.0' })).toMatchObject({ version: '0.3.0', name: '0.3.0', apkUrl: null, url: 'https://github.com/rellity/rnyomi/releases/tag/0.3.0' });
  });
});
