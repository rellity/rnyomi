/**
 * @jest-environment node
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const repoRoot = join(__dirname, '..', '..');
const script = join(repoRoot, 'tools', 'check-provenance.mjs');
const run = (root: string) => spawnSync(process.execPath, [script, root], { encoding: 'utf8' });
const vendored = 'modules/rnyomi-mihon/android/src/main/java/eu/x';

describe('@req NFR-24 vendored-code provenance check', () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'rnyomi-prov-'));
    mkdirSync(join(root, vendored), { recursive: true });
    writeFileSync(join(root, 'NOTICE'), 'Includes code from mihonapp/mihon (Apache-2.0).\n');
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('passes when every vendored file has a header naming a NOTICE upstream', () => {
    writeFileSync(join(root, vendored, 'A.kt'), '// Vendored from mihonapp/mihon (Apache-2.0)\npackage x\n');
    const r = run(root);
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
  });

  it('fails on a vendored file without a header', () => {
    writeFileSync(join(root, vendored, 'B.kt'), 'package x\n');
    const r = run(root);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('B.kt: missing');
  });

  it('fails when the upstream is not in NOTICE', () => {
    writeFileSync(join(root, vendored, 'C.kt'), '// Vendored from someone/else (MIT)\n');
    const r = run(root);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('not listed in NOTICE');
  });

  it('the real repository passes', () => {
    const r = run(repoRoot);
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
  });
});
