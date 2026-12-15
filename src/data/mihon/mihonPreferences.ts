import type { PreferenceDef } from '../../domain/sources/types';
import type { NativePreference } from './MihonNative';

/**
 * MHN-07: turns an extension's described preference screen into rnyomi's
 * preference definitions plus their current values. Unknown kinds are left out.
 */
export function mihonPreferences(raw: NativePreference[]): { defs: PreferenceDef[]; values: Record<string, unknown> } {
  const defs: PreferenceDef[] = [];
  const values: Record<string, unknown> = {};
  for (const p of raw) {
    if (!p || typeof p.key !== 'string' || !p.key) continue;
    const base = { key: p.key, title: p.title || p.key, ...(p.summary ? { summary: p.summary } : {}) };
    const options = (p.options ?? []).filter((o) => typeof o?.value === 'string').map((o) => ({ value: o.value, label: o.label || o.value }));
    switch (p.type) {
      case 'switch':
        defs.push({ type: 'switch', ...base, default: p.value === true });
        values[p.key] = p.value === true;
        break;
      case 'list':
        defs.push({ type: 'list', ...base, options, default: String(p.value ?? '') });
        values[p.key] = String(p.value ?? '');
        break;
      case 'multi': {
        const v = Array.isArray(p.value) ? p.value.map(String) : [];
        defs.push({ type: 'multi', ...base, options, default: v });
        values[p.key] = v;
        break;
      }
      case 'text':
        defs.push({ type: 'text', ...base, default: String(p.value ?? '') });
        values[p.key] = String(p.value ?? '');
        break;
      default:
        break;
    }
  }
  return { defs, values };
}
