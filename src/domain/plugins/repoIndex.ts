/** Repo index parsing and validation (docs/spec/04-plugin-system.md §1.1, PLG-01/02). */
import { parseSemver } from './semver';
import { RepoValidationError, type PluginListing, type RepoIndex } from './types';

export const MAX_INDEX_BYTES = 2 * 1024 * 1024;
const ID_RE = /^[a-z0-9]+(?:[._-][a-z0-9]+)+$/;
const SHA_RE = /^[0-9a-f]{64}$/;

/**
 * Normalises a repo URL: lower-case host, no trailing slash, no fragment.
 * Only https is accepted, except http for local hosts when `allowLocalHttp`.
 */
export function normalizeRepoUrl(input: string, allowLocalHttp = false): string {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    throw new RepoValidationError(['invalid_url']);
  }
  const local = ['localhost', '127.0.0.1', '10.0.2.2'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(allowLocalHttp && u.protocol === 'http:' && local)) {
    throw new RepoValidationError(['https_required']);
  }
  u.hash = '';
  const s = `${u.protocol}//${u.host.toLowerCase()}${u.pathname}${u.search}`;
  return s.endsWith('/') ? s.slice(0, -1) : s;
}

function resolve(rel: string, base: string): string | null {
  try {
    const u = new URL(rel, base.endsWith('/') ? base : `${base}/../`);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Parses an index document. Throws RepoValidationError listing every problem found. */
export function parseRepoIndex(text: string, indexUrl: string): RepoIndex {
  if (text.length > MAX_INDEX_BYTES) throw new RepoValidationError(['too_large']);
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    throw new RepoValidationError(['not_json']);
  }
  const problems: string[] = [];
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new RepoValidationError(['not_object']);
  const d = doc as Record<string, unknown>;
  if (d.formatVersion !== 1) problems.push('formatVersion must be 1');
  if (!Array.isArray(d.plugins)) problems.push('plugins must be an array');
  const name = typeof d.name === 'string' && d.name.trim() ? d.name.trim() : new URL(indexUrl).host;

  const plugins: PluginListing[] = [];
  const ids = new Set<string>();
  (Array.isArray(d.plugins) ? d.plugins : []).forEach((raw, i) => {
    const where = `plugins[${i}]`;
    if (!raw || typeof raw !== 'object') {
      problems.push(`${where}: not an object`);
      return;
    }
    const p = raw as Record<string, unknown>;
    const errs: string[] = [];
    const str = (k: string) => (typeof p[k] === 'string' && (p[k] as string).trim() ? (p[k] as string).trim() : null);
    const id = str('id');
    if (!id || !ID_RE.test(id)) errs.push('id must be reverse-DNS [a-z0-9._-]');
    else if (ids.has(id)) errs.push(`duplicate id ${id}`);
    const pname = str('name');
    if (!pname) errs.push('name');
    const version = str('version');
    if (!version || !parseSemver(version)) errs.push('version must be semver');
    const apiVersion = str('apiVersion');
    if (!apiVersion || !parseSemver(apiVersion)) errs.push('apiVersion must be semver');
    const lang = str('lang');
    if (!lang) errs.push('lang');
    if (typeof p.nsfw !== 'boolean') errs.push('nsfw must be boolean');
    const bundle = str('bundleUrl');
    const bundleUrl = bundle ? resolve(bundle, indexUrl) : null;
    if (!bundleUrl) errs.push('bundleUrl');
    const icon = str('iconUrl');
    const sha = str('sha256')?.toLowerCase() ?? null;
    if (!sha || !SHA_RE.test(sha)) errs.push('sha256 must be 64 hex chars');
    const min = str('minHostVersion');
    if (min && !parseSemver(min)) errs.push('minHostVersion must be semver');
    const sources = Array.isArray(p.sources)
      ? p.sources.filter(
          (s): s is { key: string; name: string; lang: string } =>
            !!s && typeof s === 'object' && typeof (s as Record<string, unknown>).key === 'string' && typeof (s as Record<string, unknown>).name === 'string' && typeof (s as Record<string, unknown>).lang === 'string',
        )
      : [];
    if (errs.length) {
      problems.push(`${where} (${id ?? '?'}): ${errs.join(', ')}`);
      return;
    }
    ids.add(id!);
    plugins.push({
      id: id!,
      name: pname!,
      version: version!,
      apiVersion: apiVersion!,
      lang: lang!,
      nsfw: p.nsfw as boolean,
      bundleUrl: bundleUrl!,
      iconUrl: icon ? resolve(icon, indexUrl) : null,
      sha256: sha!,
      sources: sources.map((s) => ({ key: s.key, name: s.name, lang: s.lang })),
      minHostVersion: min,
    });
  });
  if (problems.length) throw new RepoValidationError(problems);
  return { name, plugins };
}
