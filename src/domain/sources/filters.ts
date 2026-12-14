/** Filter defaults and values (PLG-12): search always receives every keyed filter. */
import type { Filter, FilterValue, SortValue, TriStateValue } from './types';

export type FilterState = Record<string, FilterValue['value']>;

function defaultOf(f: Filter): FilterValue['value'] | undefined {
  switch (f.type) {
    case 'text':
      return '';
    case 'checkbox':
      return f.default ?? false;
    case 'tristate':
      return f.default ?? 'ignore';
    case 'select':
      return f.default ?? f.options[0]?.value ?? '';
    case 'sort':
      return f.default ?? ({ value: f.options[0]?.value ?? '', ascending: true } satisfies SortValue);
    case 'group':
      return f.children.map((c) => ({ key: c.key, value: (c.type === 'checkbox' ? (c.default ?? false) : (c.default ?? 'ignore')) as boolean | TriStateValue }));
    default:
      return undefined;
  }
}

export function defaultFilterState(filters: readonly Filter[]): FilterState {
  const out: FilterState = {};
  for (const f of filters) {
    const d = defaultOf(f);
    if (d !== undefined && 'key' in f) out[f.key] = d;
  }
  return out;
}

/** Every keyed filter, in declaration order, with the current or default value. */
export function filterValues(filters: readonly Filter[], state: FilterState): FilterValue[] {
  const defaults = defaultFilterState(filters);
  return filters.flatMap((f) => ('key' in f && f.key in defaults ? [{ key: f.key, value: state[f.key] ?? defaults[f.key]! }] : []));
}

export const isDefaultFilterState = (filters: readonly Filter[], state: FilterState) =>
  JSON.stringify(filterValues(filters, state)) === JSON.stringify(filterValues(filters, {}));
