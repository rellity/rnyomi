/**
 * @jest-environment node
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { settingKeys, settingsRegistry } from '../registry';

const settingsSpec = readFileSync(join(__dirname, '../../../../docs/spec/05-features/settings.md'), 'utf8');
const specKeys = new Set(
  [...settingsSpec.matchAll(/`((?:app|library|browse|details|reader|downloads|local|translate|advanced)\.[A-Za-z.]+)`/g)].map(
    (m) => m[1]!,
  ),
);

describe('@req SET-01 settings registry', () => {
  it.each(settingKeys)('%s: default passes its own validator', (key) => {
    const def = settingsRegistry[key];
    expect(def.validate(def.default)).toBe(true);
  });

  it('registers every key listed in the settings spec', () => {
    const missing = [...specKeys].filter((k) => !(k in settingsRegistry));
    expect(missing).toEqual([]);
  });

  it('registers no key that the settings spec does not list', () => {
    expect(settingKeys.filter((k) => !specKeys.has(k))).toEqual([]);
  });

  it('choice defaults are among their options', () => {
    for (const key of settingKeys) {
      const { control, default: def } = settingsRegistry[key];
      if (control.type === 'choice') expect(control.options).toContain(def);
      if (control.type === 'stepper') {
        expect(def).toBeGreaterThanOrEqual(control.min);
        expect(def).toBeLessThanOrEqual(control.max);
      }
    }
  });
});
