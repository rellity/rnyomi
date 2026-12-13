/**
 * @jest-environment node
 */
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const repoRoot = join(__dirname, '..', '..');
const eslintBin = join(repoRoot, 'node_modules', '.bin', 'eslint');

/** Lints `code` as if it lived at `file` (relative to the repo root). */
function lint(file: string, code: string) {
  const r = spawnSync(eslintBin, ['--stdin', '--stdin-filename', file, '--format', 'json'], {
    cwd: repoRoot,
    input: code,
    encoding: 'utf8',
  });
  const [result] = JSON.parse(r.stdout) as { messages: { ruleId: string | null; message: string }[] }[];
  return result!.messages.filter((m) => m.ruleId === 'import/no-restricted-paths' || m.ruleId === 'no-restricted-imports');
}

describe('@req ARC-01 layer boundaries are enforced by lint', () => {
  jest.setTimeout(60_000);

  it.each([
    ['src/domain/x.ts', "import { View } from 'react-native';\nexport const v = View;\n"],
    ['src/domain/x.ts', "import { useState } from 'react';\nexport const u = useState;\n"],
    ['src/domain/x.ts', "import { SettingsStore } from '../data/settings/SettingsStore';\nexport const s = SettingsStore;\n"],
    ['src/features/x.ts', "import { SettingsStore } from '../data/settings/SettingsStore';\nexport const s = SettingsStore;\n"],
    ['src/features/x.ts', "import { boot } from '../app/bootstrap';\nexport const b = boot;\n"],
    ['src/data/x.ts', "import { Button } from '../ui/components';\nexport const b = Button;\n"],
    ['src/ui/x.ts', "import { settingsRegistry } from '../domain/settings/registry';\nexport const r = settingsRegistry;\n"],
    ['src/data/x.ts', "import { openNodeDriver } from './db/testing/nodeDriver';\nexport const o = openNodeDriver;\n"],
  ])('%s: rejects %j', (file, code) => {
    expect(lint(file, code).length).toBeGreaterThan(0);
  });

  it.each([
    ['src/features/x.ts', "import { settingsRegistry } from '../domain/settings/registry';\nexport const r = settingsRegistry;\n"],
    ['src/data/x.ts', "import { settingsRegistry } from '../domain/settings/registry';\nexport const r = settingsRegistry;\n"],
    ['src/app/x.ts', "import { SettingsStore } from '../data/settings/SettingsStore';\nexport const s = SettingsStore;\n"],
  ])('%s: allows %j', (file, code) => {
    expect(lint(file, code)).toEqual([]);
  });
});
