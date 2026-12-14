/** Groups the plugin catalogue into the Plugins tab sections (browse.md). Pure. */
import type { InstalledPlugin, PluginCatalog, PluginListing, PluginRowState } from '../../domain/plugins/types';

export interface PluginFilter {
  /** Values of `browse.languages`: language codes plus `system` and `multi`. */
  languages: readonly string[];
  showNsfw: boolean;
  deviceLanguage: string;
  /** Name filter (BRW-13); empty shows everything. */
  query?: string;
}

export interface PluginSections {
  updates: Extract<PluginRowState, { kind: 'installed' }>[];
  installed: Extract<PluginRowState, { kind: 'installed' }>[];
  /** Available plugins grouped by language, groups in display order. */
  available: { lang: string; rows: Extract<PluginRowState, { kind: 'available' }>[] }[];
  /** Incompatible listings plus installed plugins that cannot run. */
  problems: PluginRowState[];
}

const base = (lang: string) => lang.toLowerCase().split(/[-_]/)[0] ?? lang;

export function languageAllowed(lang: string, f: PluginFilter): boolean {
  if (f.languages.length === 0) return true;
  const wanted = new Set(f.languages.map((l) => (l === 'system' ? base(f.deviceLanguage) : base(l))));
  return wanted.has(base(lang));
}

/** PLG-08: NSFW plugins are hidden unless enabled; installed ones stay visible so they can be removed. */
const visible = (p: PluginListing | InstalledPlugin, f: PluginFilter) => f.showNsfw || !p.nsfw;

export function buildPluginSections(catalog: PluginCatalog, f: PluginFilter): PluginSections {
  const out: PluginSections = { updates: [], installed: [], available: [], problems: [] };
  const groups = new Map<string, Extract<PluginRowState, { kind: 'available' }>[]>();
  const q = f.query?.trim().toLowerCase() ?? '';
  for (const row of catalog.rows) {
    if (q && !(row.kind === 'installed' ? row.plugin.name : row.listing.name).toLowerCase().includes(q)) continue;
    if (row.kind === 'installed') {
      if (row.plugin.status !== 'ok') out.problems.push(row);
      else if (row.update) out.updates.push(row);
      else out.installed.push(row);
    } else if (row.kind === 'available') {
      if (!visible(row.listing, f) || !languageAllowed(row.listing.lang, f)) continue;
      const lang = row.listing.lang;
      groups.set(lang, [...(groups.get(lang) ?? []), row]);
    } else if (visible(row.listing, f)) {
      out.problems.push(row);
    }
  }
  const device = base(f.deviceLanguage);
  const rank = (l: string) => (base(l) === device ? 0 : l === 'multi' ? 1 : 2);
  out.available = [...groups.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([lang, rows]) => ({ lang, rows: rows.sort((x, y) => x.listing.name.localeCompare(y.listing.name)) }));
  return out;
}

/** BRW-02: number shown on the Browse tab badge. */
export const updateCount = (catalog: PluginCatalog) =>
  catalog.rows.filter((r) => r.kind === 'installed' && r.plugin.status === 'ok' && r.update).length;
